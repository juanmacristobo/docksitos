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

/** Llama a la API de Twitch en nombre del usuario. Devuelve null si hay que reconectar la cuenta. */
async function helix(env: Env, userId: string, path: string, body?: unknown): Promise<Response | null> {
  const account = env.USERS.getByName(userId);
  const send = (access: string) => fetch(`https://api.twitch.tv/helix/${path}`, {
    method: body ? 'POST' : 'GET',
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

  const types = SUBSCRIPTIONS[dock];
  const results = await Promise.all(types.map(async ([type, version, reader]) => {
    try {
      const response = await helix(env, userId, 'eventsub/subscriptions', {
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
  return Response.json({ failed: types.map(([type]) => type).filter((_, index) => results[index] === 'failed') }, { headers });
}

/** Insignias por "set_id/id". Las del canal van al final para que ganen a las globales. */
export async function badges(env: Env, userId: string): Promise<Response> {
  try {
    const paths = ['chat/badges/global', `chat/badges?broadcaster_id=${userId}`];
    const entries = [];
    for (const response of await Promise.all(paths.map((path) => helix(env, userId, path)))) {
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
