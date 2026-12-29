import { DurableObject } from 'cloudflare:workers';
import { decrypt, encrypt, isAllowed, isTokenValid, renewTokens, sha256, type Profile, type Tokens } from './oauth.ts';
import { renewKickTokens, type KickAccount } from './kick.ts';
import { closeDocks, openSubscriptions } from './twitch.ts';

export const SESSION_SECONDS = 30 * 24 * 60 * 60;
const RENEW_MARGIN_MS = 5 * 60 * 1000;
// Twitch exige validar cada hora: https://dev.twitch.tv/docs/authentication/validate-tokens/
const VALIDATE_EVERY_MS = 60 * 60 * 1000;

/** Un objeto por usuario, nombrado por su id de Twitch. Sin 'tokens' guardados, hay que reconectar. */
export class User extends DurableObject<Env> {
  #pending: Promise<string | null> | undefined;
  #pendingKick: Promise<string | null> | undefined;

  /** Guarda la cuenta y devuelve el secreto de una sesión nueva. */
  async login(profile: Profile, tokens: Tokens): Promise<string> {
    const { kv } = this.ctx.storage;
    const secret = crypto.randomUUID();
    const hash = await sha256(secret);
    const sealed = await encrypt(this.env.TOKEN_KEY, JSON.stringify(tokens));
    // Una renovación en curso con los tokens viejos no debe pisar los nuevos.
    while (this.#pending) await this.#pending.catch(() => {});

    kv.put('profile', profile);
    kv.put('tokens', sealed);
    kv.put('validatedAt', Date.now());
    for (const [key, expiresAt] of [...kv.list<number>({ prefix: 'session:' })]) {
      if (expiresAt <= Date.now()) kv.delete(key);
    }
    kv.put(`session:${hash}`, Date.now() + SESSION_SECONDS * 1000);
    return secret;
  }

  async me(secret: string): Promise<
    (Profile & { reconnect: boolean; tiktok: string | null; kick: string | null; kickReconnect: boolean }) | null
  > {
    const { kv } = this.ctx.storage;
    const expiresAt = kv.get<number>(`session:${await sha256(secret)}`);
    const profile = kv.get<Profile>('profile');
    if (!profile || !expiresAt || expiresAt <= Date.now()) return null;
    const kick = (await this.kick())?.name ?? null;
    return {
      ...profile, reconnect: !kv.get('tokens'), tiktok: await this.tiktokUser(), kick, kickReconnect: !!kick && !kv.get('kickTokens'),
    };
  }

  async logout(secret: string): Promise<void> {
    this.ctx.storage.kv.delete(`session:${await sha256(secret)}`);
  }

  async tiktokUser(): Promise<string | null> {
    return this.ctx.storage.kv.get<string>('tiktok') ?? null;
  }

  async setTikTokUser(user: string | null): Promise<void> {
    const { kv } = this.ctx.storage;
    if (user) kv.put('tiktok', user);
    else kv.delete('tiktok');
  }

  async kick(): Promise<KickAccount | null> {
    return this.ctx.storage.kv.get<KickAccount>('kick') ?? null;
  }

  async setKick(account: KickAccount, tokens: Tokens): Promise<void> {
    const sealed = await encrypt(this.env.TOKEN_KEY, JSON.stringify(tokens));
    // Una renovación en curso con los tokens viejos no debe pisar los nuevos.
    while (this.#pendingKick) await this.#pendingKick.catch(() => {});
    this.ctx.storage.kv.put('kick', account);
    this.ctx.storage.kv.put('kickTokens', sealed);
  }

  /** Como `accessToken`, para Kick: null si hay que volver a conectarlo. */
  async kickToken(rejected?: string): Promise<string | null> {
    while (rejected && this.#pendingKick) await this.#pendingKick.catch(() => {});
    return (this.#pendingKick ??= this.#freshKickToken(rejected).finally(() => { this.#pendingKick = undefined; }));
  }

  async #freshKickToken(rejected?: string): Promise<string | null> {
    const { kv } = this.ctx.storage;
    const sealed = kv.get<Uint8Array>('kickTokens');
    if (!sealed) return null;
    const tokens: Tokens = JSON.parse(await decrypt(this.env.TOKEN_KEY, sealed));
    if (tokens.access !== rejected && tokens.expiresAt - Date.now() > RENEW_MARGIN_MS) return tokens.access;
    const renewed = await renewKickTokens(this.env, tokens.refresh);
    if (!renewed) {
      kv.delete('kickTokens');
      return null;
    }
    kv.put('kickTokens', await encrypt(this.env.TOKEN_KEY, JSON.stringify(renewed)));
    return renewed.access;
  }

  /** Corta los docks abiertos, de Kick y de Twitch. */
  async closeDocks(): Promise<void> {
    const kick = await this.kick();
    if (kick) await this.env.KICK.getByName(kick.id).close();
    await closeDocks(this.env, this);
  }

  /** Secreto de las URLs de los docks. Se guarda cifrado, no como hash, para poder volver a mostrarlo. */
  async dockSecret(): Promise<string> {
    const { kv } = this.ctx.storage;
    if (!kv.get('dock')) {
      const sealed = await encrypt(this.env.TOKEN_KEY, crypto.randomUUID());
      // Si dos pestañas lo piden a la vez, vale el primero.
      if (!kv.get('dock')) kv.put('dock', sealed);
    }
    return decrypt(this.env.TOKEN_KEY, kv.get<Uint8Array>('dock')!);
  }

  async renewDockSecret(): Promise<string> {
    this.ctx.storage.kv.put('dock', await encrypt(this.env.TOKEN_KEY, crypto.randomUUID()));
    return this.dockSecret();
  }

  async dockOwner(secret: string): Promise<Profile | null> {
    const { kv } = this.ctx.storage;
    const sealed = kv.get<Uint8Array>('dock');
    if (!sealed) return null;
    const matches = (await sha256(secret)) === (await sha256(await decrypt(this.env.TOKEN_KEY, sealed)));
    return matches ? kv.get<Profile>('profile') ?? null : null;
  }

  /** Mientras haya un dock abierto, `alarm` valida el token cada hora aunque nadie lo pida. */
  async keepValidated(): Promise<void> {
    const { storage } = this.ctx;
    if ((await storage.getAlarm()) === null) await storage.setAlarm(Date.now() + VALIDATE_EVERY_MS);
  }

  async alarm(): Promise<void> {
    const profile = this.ctx.storage.kv.get<Profile>('profile');
    try {
      if (!isAllowed(this.env.ALLOWED_TWITCH_LOGINS, profile?.login ?? '')) return await this.closeDocks();
      if (!(await openSubscriptions(this.env, this)).length) return;
    } catch (error) {
      console.error('Falló la revisión de cada hora:', (error as Error).message);
    }
    await this.keepValidated();
  }

  /**
   * Token vigente, o null si hay que reconectar. Las llamadas simultáneas comparten una sola renovación.
   * `rejected` es un token al que Twitch respondió 401: si sigue siendo el guardado, se renueva.
   */
  async accessToken(rejected?: string): Promise<string | null> {
    // Una comprobación en curso no sabe de ese rechazo y podría devolver el mismo token.
    while (rejected && this.#pending) await this.#pending.catch(() => {});
    return (this.#pending ??= this.#freshToken(rejected).finally(() => { this.#pending = undefined; }));
  }

  async #freshToken(rejected?: string): Promise<string | null> {
    const { kv } = this.ctx.storage;
    const sealed = kv.get<Uint8Array>('tokens');
    if (!sealed) return null;
    const tokens: Tokens = JSON.parse(await decrypt(this.env.TOKEN_KEY, sealed));
    const usable = tokens.access !== rejected && tokens.expiresAt - Date.now() > RENEW_MARGIN_MS;
    if (usable && (await this.#isStillValid(tokens.access))) return tokens.access;

    const renewed = await renewTokens(this.env, tokens.refresh);
    if (!renewed) {
      kv.delete('tokens');
      return null;
    }
    kv.put('tokens', await encrypt(this.env.TOKEN_KEY, JSON.stringify(renewed)));
    kv.put('validatedAt', Date.now());
    return renewed.access;
  }

  async #isStillValid(access: string): Promise<boolean> {
    const { kv } = this.ctx.storage;
    if (Date.now() - (kv.get<number>('validatedAt') ?? 0) < VALIDATE_EVERY_MS) return true;
    try {
      const valid = await isTokenValid(access);
      if (valid) kv.put('validatedAt', Date.now());
      return valid;
    } catch (error) {
      // Un fallo pasajero no desconecta: se vuelve a validar en la próxima llamada.
      console.error('No se pudo validar el token:', (error as Error).message);
      return true;
    }
  }
}
