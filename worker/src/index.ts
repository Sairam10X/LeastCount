import { RoomDO } from './RoomDO';
import { getAuthenticatedUser, handleApiRequest } from './auth';

export { RoomDO };

export interface Env {
  ROOM_DO: DurableObjectNamespace;
  DB?: D1Database;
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
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Upgrade',
        },
      });
    }

    // Health check
    if (url.pathname === '/health' || url.pathname === '/api/health') {
      return new Response(
        JSON.stringify({ status: 'ok', time: Date.now(), dbConfigured: Boolean(env.DB) }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    }

    // Account, Profile, Stats, Match History & Leaderboard API routes
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env.DB);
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
      // Strictly require an authenticated account session to connect to a room (no guest mode)
      if (!env.DB) {
        return new Response(
          JSON.stringify({ error: 'Database (D1) is not configured yet.' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const authUser = await getAuthenticatedUser(request, env.DB);
      if (!authUser) {
        return new Response(
          JSON.stringify({ error: 'Please sign in to join a game room.' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Strip any client-supplied identity headers and attach verified account info
      const headers = new Headers(request.headers);
      headers.delete('X-User-Id');
      headers.delete('X-Username');
      headers.delete('X-Display-Name');
      headers.delete('X-Avatar-Emoji');
      headers.set('X-User-Id', authUser.id);
      headers.set('X-Username', authUser.username);
      headers.set('X-Display-Name', encodeURIComponent(authUser.displayName));
      headers.set('X-Avatar-Emoji', encodeURIComponent(authUser.avatarEmoji));

      const authedRequest = new Request(request, { headers });
      const id = env.ROOM_DO.idFromName(roomCode);
      const obj = env.ROOM_DO.get(id);
      return obj.fetch(authedRequest);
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

