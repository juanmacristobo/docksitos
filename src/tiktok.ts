type EulerEnv = { EULER_API_KEY: string; EULER_ACCOUNT_ID: string };

/** Usuario sin @ y en minúsculas, o null si no puede ser de TikTok. */
export function parseTikTokUser(input: unknown): string | null {
  const user = typeof input === 'string' ? input.trim().replace(/^@/, '').toLowerCase() : '';
  return /^[a-z0-9_.]{2,24}$/.test(user) ? user : null;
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
