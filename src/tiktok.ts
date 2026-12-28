type EulerEnv = { EULER_API_KEY: string; EULER_ACCOUNT_ID: string };

/** Usuario sin @ y en minúsculas, o null si no puede ser de TikTok. */
export function parseTikTokUser(input: unknown): string | null {
  const user = typeof input === 'string' ? input.trim().replace(/^@/, '').toLowerCase() : '';
  return /^[a-z0-9_.]{2,24}$/.test(user) ? user : null;
}

// Con un user-agent que no sea de navegador, TikTok responde vacío.
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

/**
 * La sala ya está creada pero el vivo no empezó: Euler la rechaza hasta entonces. Ante la duda, false.
 * shortcut: dirección pública sin documentar de tiktok.com; si deja de responder, hay que pulsar "Conectar" ya en vivo.
 */
export async function isWaitingToStart(user: string): Promise<boolean> {
  try {
    const query = new URLSearchParams({ aid: '1988', sourceType: '54', uniqueId: user });
    const response = await fetch(`https://www.tiktok.com/api-live/user/room/?${query}`, {
      headers: { 'user-agent': BROWSER },
      signal: AbortSignal.timeout(5000),
    });
    const { data } = (await response.json()) as { data?: { user?: { status?: number } } };
    return data?.user?.status === 1;
  } catch (error) {
    console.error('TikTok no informó el estado de la sala:', (error as Error).message);
    return false;
  }
}

export async function createTikTokToken(env: EulerEnv, user: string): Promise<Response> {
  const response = await fetch(`https://api.eulerstream.com/accounts/${env.EULER_ACCOUNT_ID}/jwt/create`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': env.EULER_API_KEY },
    body: JSON.stringify({
      metadata: { version: 'v2', expireAfter: 60 },
      api: { enabled: false },
      websockets: { enabled: true, config: { allowedChannels: { tiktok: [user] }, maxWebSockets: 1 } },
    }),
  });
  const data = (await response.json().catch(() => ({}))) as { token?: string; message?: string };
  if (!response.ok || !data.token) {
    console.error('Euler rechazó el token', response.status, data.message);
    return Response.json({ error: 'No se pudo conectar con TikTok' }, { status: 502 });
  }
  return Response.json({ user, token: data.token }, { headers: { 'cache-control': 'no-store' } });
}
