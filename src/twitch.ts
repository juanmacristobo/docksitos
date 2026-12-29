type BadgeSet = { set_id: string; versions: { id: string; title: string; image_url_2x: string }[] };

// Tipo, versión y, si la pide, la condición que acompaña a broadcaster_user_id: https://dev.twitch.tv/docs/eventsub/reference/
const SUBSCRIPTIONS: Record<string, [type: string, version: string, reader?: string][]> = {
  chat: [
    ['channel.chat.message', '1', 'user_id'],
    ['channel.chat.notification', '1', 'user_id'],
    ['channel.chat.message_delete', '1', 'user_id'],
    ['channel.chat.clear_user_messages', '1', 'user_id'],
    ['channel.chat.clear', '1', 'user_id'],
  ],
  activity: [
    ['channel.chat.notification', '1', 'user_id'],
    ['channel.bits.use', '1'],
    ['channel.follow', '2', 'moderator_user_id'],
    ['channel.channel_points_custom_reward_redemption.add', '1'],
    ['channel.channel_points_automatic_reward_redemption.add', '2'],
  ],
};

const headers = { 'cache-control': 'no-store' };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers });
const askReconnect = () =>
  Response.json({ error: 'Vuelve a conectar tu cuenta de Twitch', reconnect: true }, { status: 409, headers });

/** El objeto `User`, desde afuera o desde él mismo. */
type Account = { accessToken(rejected?: string): Promise<string | null> };

/** Llama a la API de Twitch en nombre del usuario. Devuelve null si hay que reconectar la cuenta. */
export async function twitchAsOwner(env: Env, account: Account, path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<Response | null> {
  const send = (access: string) => fetch(`https://api.twitch.tv/helix/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${access}`,
      'client-id': env.TWITCH_CLIENT_ID,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const access = await account.accessToken();
  if (!access) return null;
  const response = await send(access);
  if (response.status !== 401) return response;

  const renewed = await account.accessToken(access);
  const retry = renewed && (await send(renewed));
  return retry && retry.status !== 401 ? retry : null;
}

export async function subscribe(env: Env, userId: string, request: Request): Promise<Response> {
  const { sessionId, dock } = ((await request.json().catch(() => null)) ?? {}) as { sessionId?: unknown; dock?: unknown };
  if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 256
    || typeof dock !== 'string' || !Object.hasOwn(SUBSCRIPTIONS, dock)) {
    return fail(400, 'Datos de suscripción no válidos');
  }

  const account = env.USERS.getByName(userId);
  const types = SUBSCRIPTIONS[dock];
  const results = await Promise.all(types.map(async ([type, version, reader]) => {
    try {
      const response = await twitchAsOwner(env, account, 'eventsub/subscriptions', {
        type,
        version,
        condition: { broadcaster_user_id: userId, ...(reader && { [reader]: userId }) },
        transport: { method: 'websocket', session_id: sessionId },
      });
      if (!response) return 'reconnect';
      // 409: esta sesión ya tenía esa suscripción.
      if (response.ok || response.status === 409) return 'ok';
      throw new Error(`${response.status} ${await response.text()}`);
    } catch (error) {
      console.error(`Twitch no aceptó ${type}:`, (error as Error).message);
      return 'failed';
    }
  }));

  if (results.includes('reconnect')) return askReconnect();
  if (!results.includes('ok')) return fail(502, 'Twitch no aceptó ninguna suscripción');
  await account.keepValidated();
  return Response.json({ failed: types.map(([type]) => type).filter((_, index) => results[index] === 'failed') }, { headers });
}

/** Suscripciones de los docks conectados ahora. Sin permiso de Twitch no puede haber ninguna. */
export async function openSubscriptions(env: Env, account: Account): Promise<string[]> {
  const response = await twitchAsOwner(env, account, 'eventsub/subscriptions?status=enabled');
  if (!response) return [];
  if (!response.ok) throw new Error(`Twitch no listó las suscripciones (${response.status})`);
  const { data } = (await response.json()) as { data: { id: string; transport: { method: string } }[] };
  return data.filter(({ transport }) => transport.method === 'websocket').map(({ id }) => id);
}

/** Los docks abiertos dejan de recibir eventos. */
export async function closeDocks(env: Env, account: Account): Promise<void> {
  await Promise.all((await openSubscriptions(env, account)).map(async (id) => {
    const response = await twitchAsOwner(env, account, `eventsub/subscriptions?id=${encodeURIComponent(id)}`, undefined, 'DELETE');
    // 404: el dock se cerró mientras tanto.
    if (response && !response.ok && response.status !== 404) throw new Error(`Twitch no quitó una suscripción (${response.status})`);
  }));
}

/** null: fuera de línea. */
export async function twitchViewers(env: Env, userId: string): Promise<number | null> {
  const response = await twitchAsOwner(env, env.USERS.getByName(userId), `streams?user_id=${userId}`);
  if (!response?.ok) throw new Error(response ? `Twitch respondió ${response.status}` : 'hay que reconectar Twitch');
  const { data } = (await response.json()) as { data: { viewer_count: number }[] };
  return data[0]?.viewer_count ?? null;
}

/** Insignias por "set_id/id". Las del canal van al final para que ganen a las globales. */
export async function badges(env: Env, userId: string): Promise<Response> {
  const account = env.USERS.getByName(userId);
  try {
    const paths = ['chat/badges/global', `chat/badges?broadcaster_id=${userId}`];
    const entries = [];
    for (const response of await Promise.all(paths.map((path) => twitchAsOwner(env, account, path)))) {
      if (!response) return askReconnect();
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
      const { data } = (await response.json()) as { data: BadgeSet[] };
      for (const { set_id, versions } of data) {
        for (const { id, title, image_url_2x } of versions) entries.push([`${set_id}/${id}`, { label: title, image: image_url_2x }]);
      }
    }
    return Response.json(Object.fromEntries(entries), { headers });
  } catch (error) {
    console.error('Twitch no devolvió las insignias:', (error as Error).message);
    return fail(502, 'No se pudieron cargar las insignias de Twitch');
  }
}
