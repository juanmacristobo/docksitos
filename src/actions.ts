import { kickAsOwner } from './kick.ts';
import { twitchAsOwner } from './twitch.ts';

/** Método, ruta y cuerpo de una llamada a la plataforma. */
type Call = [method: string, path: string, body?: unknown];
type Action =
  | { action: 'send'; text: string }
  | { action: 'delete'; messageId: string }
  | { action: 'timeout'; userId: string; minutes: number }
  | { action: 'ban' | 'unban'; userId: string };

const MAX_LENGTH = 500;
const TIMEOUT_MINUTES = [1, 10, 60];

/** Lo que llega del dock, o null si algo no es exactamente lo esperado. */
function parse(input: Record<string, unknown>): Action | null {
  const read = (field: string, shape: RegExp) => {
    const value = input[field];
    return typeof value === 'string' && shape.test(value) ? value : null;
  };
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  const messageId = read('messageId', /^[\w-]{1,64}$/);
  const userId = read('userId', /^\d{1,20}$/);
  const { action, minutes } = input;
  switch (action) {
    case 'send': return text && [...text].length <= MAX_LENGTH ? { action, text } : null;
    case 'delete': return messageId ? { action, messageId } : null;
    // Sin una duración válida no se manda nada: las dos plataformas lo tomarían como un ban permanente.
    case 'timeout': return userId && TIMEOUT_MINUTES.includes(minutes as number) ? { action, userId, minutes: minutes as number } : null;
    case 'ban':
    case 'unban': return userId ? { action, userId } : null;
  }
  return null;
}

/** El canal es siempre el del dueño del dock: el pedido no puede elegir otro. */
const calls: Record<string, (channel: string, action: Action) => Call> = {
  twitch(id, input) {
    const channel = `broadcaster_id=${id}&moderator_id=${id}`;
    switch (input.action) {
      case 'send': return ['POST', 'chat/messages', { broadcaster_id: id, sender_id: id, message: input.text }];
      case 'delete': return ['DELETE', `moderation/chat?${channel}&message_id=${input.messageId}`];
      case 'timeout': return ['POST', `moderation/bans?${channel}`, { data: { user_id: input.userId, duration: input.minutes * 60 } }];
      case 'ban': return ['POST', `moderation/bans?${channel}`, { data: { user_id: input.userId } }];
      case 'unban': return ['DELETE', `moderation/bans?${channel}&user_id=${input.userId}`];
    }
  },
  kick(id, input) {
    const target = (userId: string) => ({ broadcaster_user_id: Number(id), user_id: Number(userId) });
    switch (input.action) {
      case 'send': return ['POST', 'chat', { type: 'user', broadcaster_user_id: Number(id), content: input.text }];
      case 'delete': return ['DELETE', `chat/${input.messageId}`];
      case 'timeout': return ['POST', 'moderation/bans', { ...target(input.userId), duration: input.minutes }];
      case 'ban': return ['POST', 'moderation/bans', target(input.userId)];
      case 'unban': return ['DELETE', 'moderation/bans', target(input.userId)];
    }
  },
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

/** Escribe o modera en el canal propio de Twitch o de Kick. */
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
