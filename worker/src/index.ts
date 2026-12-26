import { RoomDO } from './RoomDO';

export { RoomDO };

export interface Env {
  ROOM_DO: DurableObjectNamespace;
  ASSETS?: Fetcher;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Upgrade',
        },
      });
    }

    // Health check
    if (url.pathname === '/health' || url.pathname === '/api/health') {
      return new Response(JSON.stringify({ status: 'ok', time: Date.now() }), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    // WebSocket upgrade / room info: /ws/:roomCode or /ws?room=ABCDE
    const upgradeHeader = request.headers.get('Upgrade')?.toLowerCase();
    let roomCode = '';
    const match = url.pathname.match(/^\/ws\/([a-zA-Z0-9_-]+)/);
    if (match) {
      roomCode = match[1].toUpperCase();
    } else if (url.pathname === '/ws' || upgradeHeader === 'websocket') {
      roomCode = (url.searchParams.get('room') || '').toUpperCase();
    }

    if (roomCode) {
      const id = env.ROOM_DO.idFromName(roomCode);
      const obj = env.ROOM_DO.get(id);
      return obj.fetch(request);
    }

    // Serve frontend static assets if available (unified worker deployment)
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status === 404 && request.method === 'GET') {
        const accept = request.headers.get('Accept') || '';
        const isStaticFile = /\.[a-zA-Z0-9]+$/.test(url.pathname);
        if (!isStaticFile || accept.includes('text/html')) {
          const indexUrl = new URL('/index.html', url.origin);
          return env.ASSETS.fetch(new Request(indexUrl.toString(), request));
        }
      }
      return assetRes;
    }

    return new Response('Least Count Worker: connect to /ws/:roomCode', {
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  },
};

