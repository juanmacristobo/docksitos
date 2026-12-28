import { createTikTokToken } from './tiktok.ts';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/api/tiktok/token') {
      return createTikTokToken(env, url.searchParams.get('user') ?? '');
    }
    return Response.json({ error: 'No encontrado' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
