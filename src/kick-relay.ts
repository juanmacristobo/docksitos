import { DurableObject } from 'cloudflare:workers';

/** Un objeto por canal de Kick, nombrado por su id: tiene los docks conectados y les pasa cada aviso. */
export class KickRelay extends DurableObject<Env> {
  /** Con hibernación, un dock abierto y sin eventos no gasta cuota. */
  async fetch(request: Request): Promise<Response> {
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [new URL(request.url).searchParams.get('dock')!]);
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': 'docksitos' } });
  }

  async deliver(event: string, docks: string[]): Promise<void> {
    for (const socket of docks.flatMap((dock) => this.ctx.getWebSockets(dock))) {
      try {
        socket.send(event);
      } catch {
        // Se estaba cerrando: ese dock vuelve a conectarse solo.
      }
    }
  }

  async close(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) socket.close(1000, 'Acceso retirado');
  }
}
