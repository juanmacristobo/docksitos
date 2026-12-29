import { kickViewers } from './kick.ts';
import { twitchViewers } from './twitch.ts';

/** Una plataforma caída no debe ocultar a la otra. */
const settle = (name: string, count: Promise<number | null>) => count.then((value) => value ?? 'offline', (error: Error) => {
  console.error(`No se pudieron contar los espectadores de ${name}:`, error.message);
  return 'error';
});

/** Número, 'offline' o 'error' por plataforma. Kick falta si no está conectado, y TikTok lo cuenta el dock. */
export async function viewers(env: Env, userId: string): Promise<Response> {
  const kick = await env.USERS.getByName(userId).kick();
  const counts = await Promise.all([
    settle('Twitch', twitchViewers(env, userId)),
    kick ? settle('Kick', kickViewers(env, kick)) : undefined,
  ]);
  return Response.json({ twitch: counts[0], kick: counts[1] }, { headers: { 'cache-control': 'no-store' } });
}
