import {
  FriendProfile,
  FriendRequestEntry,
  GameInviteEntry,
  LeaderboardEntry,
  RelationshipStatus,
  UserProfile,
  UserSearchResult,
} from 'shared';

const ONLINE_THRESHOLD_MS = 70_000; // 70s window (client heartbeats every 25s)
const INVITE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const DEFAULT_AVATAR = '🃏';

function orderPair(id1: string, id2: string): [string, string] {
  return id1 < id2 ? [id1, id2] : [id2, id1];
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

export async function getRelationshipStatus(
  db: D1Database,
  myUserId: string,
  targetUserId: string
): Promise<RelationshipStatus> {
  if (myUserId === targetUserId) return 'self';
  const [userA, userB] = orderPair(myUserId, targetUserId);
  const row = await db
    .prepare('SELECT status, requested_by FROM friendships WHERE user_a = ? AND user_b = ?')
    .bind(userA, userB)
    .first<{ status: string; requested_by: string }>();

  if (!row) return 'none';
  if (row.status === 'accepted') return 'friends';
  return row.requested_by === myUserId ? 'outgoing_pending' : 'incoming_pending';
}

export async function getFriendsLeaderboard(
  db: D1Database,
  myUserId: string
): Promise<{ entries: LeaderboardEntry[]; myRank: LeaderboardEntry | null }> {
  const rowsResult = await db
    .prepare(
      `WITH friend_ids AS (
         SELECT ? AS uid
         UNION
         SELECT CASE WHEN user_a = ? THEN user_b ELSE user_a END AS uid
         FROM friendships
         WHERE (user_a = ? OR user_b = ?) AND status = 'accepted'
       )
       SELECT
         u.id AS user_id, u.username, u.display_name, u.avatar_emoji,
         COALESCE(s.games_played, 0) AS games_played,
         COALESCE(s.games_won, 0) AS games_won,
         COALESCE(s.rounds_played, 0) AS rounds_played,
         COALESCE(s.rounds_won, 0) AS rounds_won,
         COALESCE(s.successful_shows, 0) AS successful_shows,
         COALESCE(s.shows_called, 0) AS shows_called,
         COALESCE(s.total_points, 0) AS total_points,
         s.best_match_score,
         (SELECT MIN(mp.lowest_round_score) FROM match_players mp WHERE mp.user_id = u.id) AS best_round_score,
         COALESCE(s.current_win_streak, 0) AS current_win_streak,
         COALESCE(s.best_win_streak, 0) AS best_win_streak
       FROM friend_ids f
       JOIN users u ON u.id = f.uid
       LEFT JOIN user_stats s ON s.user_id = u.id
       ORDER BY
         COALESCE(s.games_won, 0) DESC,
         (CAST(COALESCE(s.games_won, 0) AS REAL) / MAX(1, COALESCE(s.games_played, 0))) DESC,
         (CAST(COALESCE(s.total_points, 0) AS REAL) / MAX(1, COALESCE(s.rounds_played, 0))) ASC,
         COALESCE(s.games_played, 0) DESC`
    )
    .bind(myUserId, myUserId, myUserId, myUserId)
    .all<Record<string, unknown>>();

  const entries: LeaderboardEntry[] = (rowsResult.results || []).map((r, idx) => {
    const gamesPlayed = Number(r.games_played || 0);
    const gamesWon = Number(r.games_won || 0);
    const roundsPlayed = Number(r.rounds_played || 0);
    const roundsWon = Number(r.rounds_won || 0);
    const totalPoints = Number(r.total_points || 0);
    return {
      rank: idx + 1,
      userId: String(r.user_id),
      username: String(r.username),
      displayName: String(r.display_name),
      avatarEmoji: String(r.avatar_emoji || DEFAULT_AVATAR),
      gamesPlayed,
      gamesWon,
      winRate: gamesPlayed > 0 ? Math.round((gamesWon / gamesPlayed) * 100) : 0,
      roundWinRate: roundsPlayed > 0 ? Math.round((roundsWon / roundsPlayed) * 100) : 0,
      roundsPlayed,
      roundsWon,
      successfulShows: Number(r.successful_shows || 0),
      showsCalled: Number(r.shows_called || 0),
      avgMatchScore: gamesPlayed > 0 ? Math.round((totalPoints / gamesPlayed) * 10) / 10 : 0,
      avgRoundScore: roundsPlayed > 0 ? Math.round((totalPoints / roundsPlayed) * 10) / 10 : 0,
      bestMatchScore:
        r.best_match_score === null || r.best_match_score === undefined
          ? null
          : Number(r.best_match_score),
      bestRoundScore:
        r.best_round_score === null || r.best_round_score === undefined
          ? null
          : Number(r.best_round_score),
      currentWinStreak: Number(r.current_win_streak || 0),
      bestWinStreak: Number(r.best_win_streak || 0),
    };
  });

  const myRank = entries.find((e) => e.userId === myUserId) || null;
  return { entries, myRank };
}

export async function clearUserPresence(db: D1Database, userId: string): Promise<void> {
  try {
    await db.prepare('DELETE FROM user_presence WHERE user_id = ?').bind(userId).run();
  } catch {}
}

export async function handleFriendsRequest(
  request: Request,
  db: D1Database,
  user: UserProfile
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (!path.startsWith('/api/friends')) {
    return null;
  }

  const now = Date.now();

  // POST /api/friends/heartbeat — updates presence & returns pending badge counts + latest invite
  if (path === '/api/friends/heartbeat' && method === 'POST') {
    const body = await readJsonBody<{ roomCode?: string | null }>(request);
    const cleanRoom =
      body?.roomCode && /^[a-zA-Z0-9]{4,8}$/.test(body.roomCode.trim())
        ? body.roomCode.trim().toUpperCase()
        : null;

    await db
      .prepare(
        `INSERT INTO user_presence (user_id, last_seen_at, current_room_code)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET last_seen_at = excluded.last_seen_at, current_room_code = excluded.current_room_code`
      )
      .bind(user.id, now, cleanRoom)
      .run();

    // Opportunistically clean expired invites
    try {
      await db.prepare('DELETE FROM game_invites WHERE expires_at <= ?').bind(now).run();
    } catch {}

    const [reqCountRow, invitesResult, onlineFriendsRow] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM friendships
           WHERE (user_a = ? OR user_b = ?) AND status = 'pending' AND requested_by != ?`
        )
        .bind(user.id, user.id, user.id)
        .first<{ cnt: number }>(),
      db
        .prepare(
          `SELECT
             g.id, g.from_user_id, u.username AS from_username, u.display_name AS from_display_name,
             u.avatar_emoji AS from_avatar_emoji, g.room_code, g.created_at, g.expires_at
           FROM game_invites g
           JOIN users u ON u.id = g.from_user_id
           WHERE g.to_user_id = ? AND g.expires_at > ?
           ORDER BY g.created_at DESC
           LIMIT 5`
        )
        .bind(user.id, now)
        .all<Record<string, unknown>>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM friendships f
           JOIN user_presence p ON p.user_id = (CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END)
           WHERE (f.user_a = ? OR f.user_b = ?) AND f.status = 'accepted' AND p.last_seen_at >= ?`
        )
        .bind(user.id, user.id, user.id, now - ONLINE_THRESHOLD_MS)
        .first<{ cnt: number }>(),
    ]);

    const invites: GameInviteEntry[] = (invitesResult.results || []).map((r) => ({
      id: String(r.id),
      fromUserId: String(r.from_user_id),
      fromUsername: String(r.from_username),
      fromDisplayName: String(r.from_display_name),
      fromAvatarEmoji: String(r.from_avatar_emoji || DEFAULT_AVATAR),
      roomCode: String(r.room_code),
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
    }));

    return jsonResponse({
      incomingRequests: Number(reqCountRow?.cnt || 0),
      onlineFriends: Number(onlineFriendsRow?.cnt || 0),
      invites,
    });
  }

  // GET /api/friends — full friends list, pending requests, and active invites
  if (path === '/api/friends' && method === 'GET') {
    const [friendsRows, pendingRows, invitesRows] = await Promise.all([
      db
        .prepare(
          `SELECT
             u.id AS user_id, u.username, u.display_name, u.avatar_emoji,
             p.last_seen_at, p.current_room_code,
             COALESCE(s.games_played, 0) AS games_played,
             COALESCE(s.games_won, 0) AS games_won,
             COALESCE(s.rounds_played, 0) AS rounds_played,
             COALESCE(s.rounds_won, 0) AS rounds_won,
             COALESCE(s.total_points, 0) AS total_points,
             s.best_match_score,
             f.updated_at AS since
           FROM friendships f
           JOIN users u ON u.id = (CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END)
           LEFT JOIN user_presence p ON p.user_id = u.id
           LEFT JOIN user_stats s ON s.user_id = u.id
           WHERE (f.user_a = ? OR f.user_b = ?) AND f.status = 'accepted'
           ORDER BY COALESCE(p.last_seen_at, 0) DESC, u.display_name ASC`
        )
        .bind(user.id, user.id, user.id)
        .all<Record<string, unknown>>(),
      db
        .prepare(
          `SELECT
             u.id AS user_id, u.username, u.display_name, u.avatar_emoji,
             f.requested_by, f.created_at
           FROM friendships f
           JOIN users u ON u.id = (CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END)
           WHERE (f.user_a = ? OR f.user_b = ?) AND f.status = 'pending'
           ORDER BY f.created_at DESC`
        )
        .bind(user.id, user.id, user.id)
        .all<Record<string, unknown>>(),
      db
        .prepare(
          `SELECT
             g.id, g.from_user_id, u.username AS from_username, u.display_name AS from_display_name,
             u.avatar_emoji AS from_avatar_emoji, g.room_code, g.created_at, g.expires_at
           FROM game_invites g
           JOIN users u ON u.id = g.from_user_id
           WHERE g.to_user_id = ? AND g.expires_at > ?
           ORDER BY g.created_at DESC`
        )
        .bind(user.id, now)
        .all<Record<string, unknown>>(),
    ]);

    const friends: FriendProfile[] = (friendsRows.results || []).map((r) => {
      const lastSeenAt =
        r.last_seen_at === null || r.last_seen_at === undefined ? null : Number(r.last_seen_at);
      const online = lastSeenAt !== null && now - lastSeenAt <= ONLINE_THRESHOLD_MS;
      const gamesPlayed = Number(r.games_played || 0);
      const roundsPlayed = Number(r.rounds_played || 0);
      const roundsWon = Number(r.rounds_won || 0);
      const totalPoints = Number(r.total_points || 0);
      return {
        userId: String(r.user_id),
        username: String(r.username),
        displayName: String(r.display_name),
        avatarEmoji: String(r.avatar_emoji || DEFAULT_AVATAR),
        online,
        currentRoomCode: online && r.current_room_code ? String(r.current_room_code) : null,
        lastSeenAt,
        gamesPlayed,
        gamesWon: Number(r.games_won || 0),
        roundsWon,
        roundWinRate: roundsPlayed > 0 ? Math.round((roundsWon / roundsPlayed) * 100) : 0,
        avgRoundScore: roundsPlayed > 0 ? Math.round((totalPoints / roundsPlayed) * 10) / 10 : 0,
        bestMatchScore:
          r.best_match_score === null || r.best_match_score === undefined
            ? null
            : Number(r.best_match_score),
        since: Number(r.since || now),
      };
    });

    const incoming: FriendRequestEntry[] = [];
    const outgoing: FriendRequestEntry[] = [];
    for (const r of pendingRows.results || []) {
      const direction = String(r.requested_by) === user.id ? 'outgoing' : 'incoming';
      const item: FriendRequestEntry = {
        userId: String(r.user_id),
        username: String(r.username),
        displayName: String(r.display_name),
        avatarEmoji: String(r.avatar_emoji || DEFAULT_AVATAR),
        direction,
        createdAt: Number(r.created_at),
      };
      if (direction === 'incoming') incoming.push(item);
      else outgoing.push(item);
    }

    const invites: GameInviteEntry[] = (invitesRows.results || []).map((r) => ({
      id: String(r.id),
      fromUserId: String(r.from_user_id),
      fromUsername: String(r.from_username),
      fromDisplayName: String(r.from_display_name),
      fromAvatarEmoji: String(r.from_avatar_emoji || DEFAULT_AVATAR),
      roomCode: String(r.room_code),
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
    }));

    return jsonResponse({ friends, incoming, outgoing, invites });
  }

  // GET /api/friends/leaderboard
  if (path === '/api/friends/leaderboard' && method === 'GET') {
    const data = await getFriendsLeaderboard(db, user.id);
    return jsonResponse(data);
  }

  // GET /api/friends/search?q=... — search available user accounts (empty query lists top/online users)
  if (path === '/api/friends/search' && method === 'GET') {
    const rawQ = (url.searchParams.get('q') || '').trim().replace(/^@/, '').toLowerCase();
    const pattern = `%${rawQ}%`;

    const queryResult = rawQ
      ? await db
          .prepare(
            `SELECT
               u.id AS user_id, u.username, u.display_name, u.avatar_emoji,
               p.last_seen_at,
               COALESCE(s.games_played, 0) AS games_played,
               COALESCE(s.games_won, 0) AS games_won,
               f.status AS rel_status,
               f.requested_by AS rel_requested_by
             FROM users u
             LEFT JOIN user_presence p ON p.user_id = u.id
             LEFT JOIN user_stats s ON s.user_id = u.id
             LEFT JOIN friendships f
               ON f.user_a = (CASE WHEN u.id < ? THEN u.id ELSE ? END)
              AND f.user_b = (CASE WHEN u.id < ? THEN ? ELSE u.id END)
             WHERE u.id != ?
               AND (u.username_lower LIKE ? OR LOWER(u.display_name) LIKE ?)
             ORDER BY
               CASE WHEN p.last_seen_at >= ? THEN 0 ELSE 1 END ASC,
               COALESCE(s.games_played, 0) DESC,
               u.display_name ASC
             LIMIT 25`
          )
          .bind(
            user.id, user.id, user.id, user.id,
            user.id, pattern, pattern, now - ONLINE_THRESHOLD_MS
          )
          .all<Record<string, unknown>>()
      : await db
          .prepare(
            `SELECT
               u.id AS user_id, u.username, u.display_name, u.avatar_emoji,
               p.last_seen_at,
               COALESCE(s.games_played, 0) AS games_played,
               COALESCE(s.games_won, 0) AS games_won,
               f.status AS rel_status,
               f.requested_by AS rel_requested_by
             FROM users u
             LEFT JOIN user_presence p ON p.user_id = u.id
             LEFT JOIN user_stats s ON s.user_id = u.id
             LEFT JOIN friendships f
               ON f.user_a = (CASE WHEN u.id < ? THEN u.id ELSE ? END)
              AND f.user_b = (CASE WHEN u.id < ? THEN ? ELSE u.id END)
             WHERE u.id != ?
             ORDER BY
               CASE WHEN p.last_seen_at >= ? THEN 0 ELSE 1 END ASC,
               COALESCE(s.games_played, 0) DESC,
               u.display_name ASC
             LIMIT 25`
          )
          .bind(user.id, user.id, user.id, user.id, user.id, now - ONLINE_THRESHOLD_MS)
          .all<Record<string, unknown>>();

    const users: UserSearchResult[] = (queryResult.results || []).map((r) => {
      const lastSeenAt =
        r.last_seen_at === null || r.last_seen_at === undefined ? null : Number(r.last_seen_at);
      const online = lastSeenAt !== null && now - lastSeenAt <= ONLINE_THRESHOLD_MS;
      let relationship: RelationshipStatus = 'none';
      if (r.rel_status === 'accepted') {
        relationship = 'friends';
      } else if (r.rel_status === 'pending') {
        relationship =
          String(r.rel_requested_by) === user.id ? 'outgoing_pending' : 'incoming_pending';
      }
      return {
        userId: String(r.user_id),
        username: String(r.username),
        displayName: String(r.display_name),
        avatarEmoji: String(r.avatar_emoji || DEFAULT_AVATAR),
        online,
        gamesPlayed: Number(r.games_played || 0),
        gamesWon: Number(r.games_won || 0),
        relationship,
      };
    });

    return jsonResponse({ users });
  }

  // POST /api/friends/request — send friend request by username or userId
  if (path === '/api/friends/request' && method === 'POST') {
    const body = await readJsonBody<{ username?: string; userId?: string }>(request);
    if (!body?.username && !body?.userId) {
      return jsonResponse({ error: 'Enter a username to add.' }, 400);
    }

    let target: Record<string, unknown> | null = null;
    if (body.userId) {
      target = await db
        .prepare('SELECT id, username, display_name, avatar_emoji FROM users WHERE id = ?')
        .bind(body.userId)
        .first<Record<string, unknown>>();
    } else {
      const lower = (body.username || '').trim().replace(/^@/, '').toLowerCase();
      if (!lower) return jsonResponse({ error: 'Enter a username to add.' }, 400);
      target = await db
        .prepare('SELECT id, username, display_name, avatar_emoji FROM users WHERE username_lower = ?')
        .bind(lower)
        .first<Record<string, unknown>>();
    }

    if (!target) {
      return jsonResponse({ error: 'No player found with that username.' }, 404);
    }

    const targetId = String(target.id);
    if (targetId === user.id) {
      return jsonResponse({ error: 'You cannot add yourself as a friend.' }, 400);
    }

    const [userA, userB] = orderPair(user.id, targetId);
    const existing = await db
      .prepare('SELECT status, requested_by FROM friendships WHERE user_a = ? AND user_b = ?')
      .bind(userA, userB)
      .first<{ status: string; requested_by: string }>();

    if (existing) {
      if (existing.status === 'accepted') {
        return jsonResponse({
          status: 'friends' as RelationshipStatus,
          message: `You and ${String(target.display_name)} are already friends!`,
        });
      }
      if (existing.requested_by === user.id) {
        return jsonResponse({
          status: 'outgoing_pending' as RelationshipStatus,
          message: `Friend request already sent to ${String(target.display_name)}.`,
        });
      }
      // They already sent us a request — auto-accept!
      await db
        .prepare(
          `UPDATE friendships SET status = 'accepted', updated_at = ?
           WHERE user_a = ? AND user_b = ?`
        )
        .bind(now, userA, userB)
        .run();
      return jsonResponse({
        status: 'friends' as RelationshipStatus,
        message: `You are now friends with ${String(target.display_name)}!`,
      });
    }

    await db
      .prepare(
        `INSERT INTO friendships (user_a, user_b, requested_by, status, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?)`
      )
      .bind(userA, userB, user.id, now, now)
      .run();

    return jsonResponse(
      {
        status: 'outgoing_pending' as RelationshipStatus,
        message: `Friend request sent to ${String(target.display_name)}!`,
      },
      201
    );
  }

  // POST /api/friends/respond — accept or decline incoming friend request
  if (path === '/api/friends/respond' && method === 'POST') {
    const body = await readJsonBody<{ userId?: string; action?: 'accept' | 'decline' }>(request);
    if (!body?.userId || (body.action !== 'accept' && body.action !== 'decline')) {
      return jsonResponse({ error: 'Invalid request.' }, 400);
    }

    const [userA, userB] = orderPair(user.id, body.userId);
    const existing = await db
      .prepare('SELECT status, requested_by FROM friendships WHERE user_a = ? AND user_b = ?')
      .bind(userA, userB)
      .first<{ status: string; requested_by: string }>();

    if (!existing || existing.status !== 'pending' || existing.requested_by === user.id) {
      return jsonResponse({ error: 'No pending incoming request found.' }, 404);
    }

    if (body.action === 'accept') {
      await db
        .prepare(
          `UPDATE friendships SET status = 'accepted', updated_at = ?
           WHERE user_a = ? AND user_b = ?`
        )
        .bind(now, userA, userB)
        .run();
      return jsonResponse({ status: 'friends' as RelationshipStatus, message: 'Friend request accepted!' });
    }

    await db
      .prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?')
      .bind(userA, userB)
      .run();
    return jsonResponse({ status: 'none' as RelationshipStatus, message: 'Friend request declined.' });
  }

  // POST /api/friends/invite — send in-app room invite to an accepted friend
  if (path === '/api/friends/invite' && method === 'POST') {
    const body = await readJsonBody<{ toUserId?: string; roomCode?: string }>(request);
    const toUserId = body?.toUserId?.trim();
    const roomCode = body?.roomCode?.trim().toUpperCase();
    if (!toUserId || !roomCode || !/^[A-Z0-9]{4,8}$/.test(roomCode)) {
      return jsonResponse({ error: 'Valid friend and room code are required.' }, 400);
    }

    const rel = await getRelationshipStatus(db, user.id, toUserId);
    if (rel !== 'friends') {
      return jsonResponse({ error: 'You can only invite accepted friends.' }, 403);
    }

    // Replace any previous invite from this sender to this friend so there are no duplicates
    await db
      .prepare('DELETE FROM game_invites WHERE from_user_id = ? AND to_user_id = ?')
      .bind(user.id, toUserId)
      .run();

    const inviteId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO game_invites (id, from_user_id, to_user_id, room_code, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(inviteId, user.id, toUserId, roomCode, now, now + INVITE_TTL_MS)
      .run();

    return jsonResponse({ ok: true, id: inviteId, message: `Invited friend to room ${roomCode}!` }, 201);
  }

  // POST /api/friends/invites/:id/dismiss
  const dismissMatch = path.match(/^\/api\/friends\/invites\/([^/]+)\/dismiss$/);
  if (dismissMatch && method === 'POST') {
    const inviteId = decodeURIComponent(dismissMatch[1]);
    await db
      .prepare('DELETE FROM game_invites WHERE id = ? AND to_user_id = ?')
      .bind(inviteId, user.id)
      .run();
    return jsonResponse({ ok: true });
  }

  // DELETE /api/friends/:userId — remove friend or cancel outgoing request
  const deleteMatch = path.match(/^\/api\/friends\/([^/]+)$/);
  if (deleteMatch && method === 'DELETE') {
    const targetId = decodeURIComponent(deleteMatch[1]);
    const [userA, userB] = orderPair(user.id, targetId);
    await db
      .prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?')
      .bind(userA, userB)
      .run();
    return jsonResponse({ status: 'none' as RelationshipStatus, ok: true });
  }

  return jsonResponse({ error: 'Friends API route not found.' }, 404);
}
