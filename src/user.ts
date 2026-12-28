import { DurableObject } from 'cloudflare:workers';
import { decrypt, encrypt, renewTokens, sha256, type Profile, type Tokens } from './oauth.ts';

export const SESSION_SECONDS = 30 * 24 * 60 * 60;
const RENEW_MARGIN_MS = 5 * 60 * 1000;

/** Un objeto por usuario, nombrado por su id de Twitch. Sin 'tokens' guardados, hay que reconectar. */
export class User extends DurableObject<Env> {
  #pending: Promise<string | null> | undefined;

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
    for (const [key, expiresAt] of [...kv.list<number>({ prefix: 'session:' })]) {
      if (expiresAt <= Date.now()) kv.delete(key);
    }
    kv.put(`session:${hash}`, Date.now() + SESSION_SECONDS * 1000);
    return secret;
  }

  async me(secret: string): Promise<(Profile & { reconnect: boolean }) | null> {
    const { kv } = this.ctx.storage;
    const expiresAt = kv.get<number>(`session:${await sha256(secret)}`);
    const profile = kv.get<Profile>('profile');
    if (!profile || !expiresAt || expiresAt <= Date.now()) return null;
    return { ...profile, reconnect: !kv.get('tokens') };
  }

  async logout(secret: string): Promise<void> {
    this.ctx.storage.kv.delete(`session:${await sha256(secret)}`);
  }

  /** Token vigente, o null si hay que reconectar. Las llamadas simultáneas comparten una sola renovación. */
  accessToken(): Promise<string | null> {
    return (this.#pending ??= this.#freshToken().finally(() => { this.#pending = undefined; }));
  }

  async #freshToken(): Promise<string | null> {
    const { kv } = this.ctx.storage;
    const sealed = kv.get<Uint8Array>('tokens');
    if (!sealed) return null;
    const tokens: Tokens = JSON.parse(await decrypt(this.env.TOKEN_KEY, sealed));
    if (tokens.expiresAt - Date.now() > RENEW_MARGIN_MS) return tokens.access;

    const renewed = await renewTokens(this.env, tokens.refresh);
    if (!renewed) {
      kv.delete('tokens');
      return null;
    }
    kv.put('tokens', await encrypt(this.env.TOKEN_KEY, JSON.stringify(renewed)));
    return renewed.access;
  }
}
