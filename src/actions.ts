import { kickAsOwner } from './kick.ts';
import { twitchAsOwner } from './twitch.ts';

/** Método, ruta y cuerpo de una llamada a la plataforma. */
type Call = [method: string, path: string, body?: unknown];
type Action = { action: 'send'; text: string };

const MAX_LENGTH = 500;

/** Lo que llega del dock, o null si algo no es exactamente lo esperado. */
function parse(input: Record<string, unknown>): Action | null {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (input.action === 'send') return text && [...text].length <= MAX_LENGTH ? { action: 'send', text } : null;
  return null;
}

/** El canal es siempre el del dueño del dock: el pedido no puede elegir otro. */
const calls: Record<string, (channel: string, action: Action) => Call> = {
  twitch: (id, { text }) => ['POST', 'chat/messages', { broadcaster_id: id, sender_id: id, message: text }],
  kick: (id, { text }) => ['POST', 'chat', { type: 'user', broadcaster_user_id: Number(id), content: text }],
};

const reply = (status: number, error?: string) =>
  Response.json(error ? { error } : {}, { status, headers: { 'cache-control': 'no-store' } });

/** Las plataformas responden 200 también a un mensaje que no publicaron. */
async function readDrop(response: Response): Promise<string | null> {
  const { data } = (await response.json()) as { data?: unknown };
  const result = (Array.isArray(data) ? data[0] : data) as { is_sent?: boolean; drop_reason?: { code: string; message: string } } | undefined;
  if (result?.is_sent !== false) return null;
  if (result.drop_reason?.code === 'msg_duplicate') return 'es igual al anterior';
  return result.drop_reason?.message ?? 'no dijo por qué';
}

/** Escribe en el canal propio de Twitch o de Kick. */
export async function act(env: Env, userId: string, request: Request): Promise<Response> {
  const input = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const action = parse(input);
  const platform = input.platform;
  if (!action || (platform !== 'twitch' && platform !== 'kick')) return reply(400, 'Pedido no válido');

  const name = platform === 'twitch' ? 'Twitch' : 'Kick';
  try {
    const account = env.USERS.getByName(userId);
    const channel = platform === 'twitch' ? userId : (await account.kick())?.id;
    if (!channel) return reply(409, 'Kick no está conectado.');
    const [method, path, body] = calls[platform](channel, action);
    const response = await (platform === 'twitch' ? twitchAsOwner : kickAsOwner)(env, account, path, body, method);
    if (!response) return reply(409, `Vuelve a conectar ${name} en la página de docksitos.`);
    if (!response.ok) {
      console.error(`${name} rechazó "${action.action}":`, response.status, await response.text());
      return reply(502, `${name} no lo aceptó (${response.status}).`);
    }
    const drop = action.action === 'send' ? await readDrop(response) : null;
    return drop ? reply(502, `${name} no publicó el mensaje: ${drop}.`) : reply(200);
  } catch (error) {
    console.error(`Falló "${action.action}" en ${name}:`, (error as Error).message);
    return reply(502, `${name} no respondió.`);
  }
}
