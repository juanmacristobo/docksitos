import { registerHooks } from 'node:module';
import { mock } from 'node:test';

// Node no tiene 'cloudflare:workers': basta una clase base mínima para probar el objeto y las rutas reales.
const STUB = 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }';
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'cloudflare:workers' ? { url: STUB, shortCircuit: true } : next(specifier, context),
});
const { default: worker, KickRelay, User } = await import('../src/index.ts');

export const ORIGIN = 'http://localhost:8787';
export const KEY = Buffer.alloc(32, 7).toString('base64');
export const secrets = { TWITCH_CLIENT_ID: 'id-app', TWITCH_CLIENT_SECRET: 'secreto-app', TOKEN_KEY: KEY, KICK_CLIENT_ID: 'id-kick', KICK_CLIENT_SECRET: 'secreto-kick' };
export const profile = { id: '42', login: 'ana', name: 'Ana' };

export function createUser(env: object = secrets) {
  const data = new Map<string, any>();
  const alarm: { at: number | null } = { at: null };
  const kv = {
    get: (key: string) => data.get(key),
    put: (key: string, value: unknown) => data.set(key, value),
    delete: (key: string) => data.delete(key),
    list: ({ prefix }: { prefix: string }) => [...data].filter(([key]) => key.startsWith(prefix)),
  };
  const storage = { kv, getAlarm: async () => alarm.at, setAlarm: async (at: number) => { alarm.at = at; } };
  return { data, alarm, user: new User({ storage } as any, env as any) };
}

/** Un relay de Kick con docks de mentira: `sockets` tiene los conectados por tipo de dock. */
export function createRelay() {
  type Socket = { sent: any[]; closed: boolean; send(text: string): void; close(): void };
  const sockets: Record<string, Socket[]> = {};
  const open = (dock: string) => {
    const socket: Socket = { sent: [], closed: false, send(text) { this.sent.push(JSON.parse(text)); }, close() { this.closed = true; } };
    (sockets[dock] ??= []).push(socket);
    return socket;
  };
  const getWebSockets = (dock?: string) => (dock ? sockets[dock] ?? [] : Object.values(sockets).flat());
  return { open, relay: new KickRelay({ getWebSockets } as any, {} as any) };
}

export function createApp(allowed: string) {
  const objects = new Map<string, ReturnType<typeof createUser>>();
  const getByName = (id: string) => {
    if (!objects.has(id)) objects.set(id, createUser(env));
    return objects.get(id)!.user;
  };
  const relays = new Map<string, ReturnType<typeof createRelay>>();
  const relay = (id: string) => {
    if (!relays.has(id)) relays.set(id, createRelay());
    return relays.get(id)!;
  };
  const env = {
    ...secrets, ALLOWED_TWITCH_LOGINS: allowed, USERS: { getByName }, KICK: { getByName: (id: string) => relay(id).relay },
  } as any;
  const call = (path: string, init: RequestInit = {}, origin = ORIGIN): Promise<Response> =>
    (worker as any).fetch(new Request(origin + path, init), env);
  return { objects, relay, env, call };
}

/** Una app con Ana dentro: `cookie` es su sesión y `key` la clave de sus docks. */
export async function createSession() {
  const app = createApp('ana');
  const tokens = { access: 'viejo', refresh: 'r1', expiresAt: Date.now() + 1e7 };
  const cookie = `session=42.${await app.env.USERS.getByName('42').login(profile, tokens)}`;
  const { key } = (await (await app.call('/api/dock-key', { headers: { cookie } })).json()) as { key: string };
  return { ...app, cookie, key, data: app.objects.get('42')!.data };
}

/** Lo guardado por un usuario, como texto, para buscar secretos sin cifrar. */
export const dump = (data: Map<string, any>) =>
  [...data].map(([key, value]) => key + (ArrayBuffer.isView(value) ? Buffer.from(value as Uint8Array) : JSON.stringify(value))).join();

/** Reemplaza `fetch` por una función que recibe la URL y las opciones. */
export const mockFetch = (reply: (url: string, init: RequestInit) => Response | Promise<Response>) =>
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => reply(url, init));
