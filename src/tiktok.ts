type EulerEnv = { EULER_API_KEY: string; EULER_ACCOUNT_ID: string };

// shortcut: sin login, cualquiera que llegue a esta ruta gasta la cuota de Euler; T4 debe exigir sesión antes de desplegar.
export async function createTikTokToken(env: EulerEnv, input: string): Promise<Response> {
  const user = input.trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_.]{2,24}$/.test(user)) {
    return Response.json({ error: 'Usuario de TikTok no válido' }, { status: 400 });
  }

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
