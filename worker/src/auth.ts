import {
  LeaderboardEntry,
  MatchHistoryEntry,
  MatchPlayerSummary,
  UserProfile,
  UserStats,
} from 'shared';
import {
  clearUserPresence,
  getRelationshipStatus,
  handleFriendsRequest,
} from './friends';

const SESSION_COOKIE_NAME = 'lc_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const PBKDF2_ITERATIONS = 100_000;

export const ALLOWED_AVATARS = [
  '🃏',
  '👑',
  '🔥',
  '😎',
  '🦁',
  '🐺',
  '🦊',
  '🐼',
  '🎯',
  '⚡',
  '💎',
  '🍀',
];

const DEFAULT_AVATAR = '🃏';

// --- Base64 & Hex Helpers ---

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

// --- Password Hashing (PBKDF2-SHA256 via Web Crypto) ---

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const hashBytes = new Uint8Array(bits);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(hashBytes)}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 1000) return false;

  const salt = base64ToBytes(parts[2]);
  const expected = base64ToBytes(parts[3]);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    expected.length * 8
  );
  return timingSafeEqual(new Uint8Array(bits), expected);
}

// --- Session Tokens & Cookies ---

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export function getSessionTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('Cookie');
  if (!cookieHeader) return null;

  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function buildSessionCookie(rawToken: string, request: Request): string {
  const isHttps = new URL(request.url).protocol === 'https:';
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps ? '; Secure' : ''}`;
}

export function buildClearSessionCookie(request: Request): string {
  const isHttps = new URL(request.url).protocol === 'https:';
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps ? '; Secure' : ''}`;
}

export async function createSession(db: D1Database, userId: string): Promise<string> {
  const rawBytes = crypto.getRandomValues(new Uint8Array(32));
  const rawToken = bytesToHex(rawBytes);
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  await db
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
    )
    .bind(tokenHash, userId, now, expiresAt)
    .run();

  // Best-effort opportunistic cleanup of expired sessions
  try {
    await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now).run();
  } catch {}

  return rawToken;
}

export async function deleteSession(db: D1Database, rawToken: string): Promise<void> {
  const tokenHash = await sha256Hex(rawToken);
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
}

// --- Validation ---

function validateUsername(raw: string): { ok: true; username: string; lower: string } | { ok: false; error: string } {
  const username = (raw || '').trim();
  if (username.length < 3 || username.length > 20) {
    return { ok: false, error: 'Username must be between 3 and 20 characters.' };
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
    return { ok: false, error: 'Username can only use letters, numbers, underscores (_), and hyphens (-).' };
  }
  return { ok: true, username, lower: username.toLowerCase() };
}

function validatePasswordInput(raw: string): { ok: true; password: string } | { ok: false; error: string } {
  const password = raw || '';
  if (password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }
  if (password.length > 128) {
    return { ok: false, error: 'Password is too long.' };
  }
  return { ok: true, password };
}

function sanitizeDisplayName(raw: string | undefined, fallback: string): string {
  const clean = (raw || '').trim().replace(/\s+/g, ' ').slice(0, 20);
  return clean || fallback;
}

function sanitizeAvatar(raw: string | undefined): string {
  if (raw && ALLOWED_AVATARS.includes(raw)) return raw;
  return DEFAULT_AVATAR;
}

// --- Row Mappers ---

function mapUserRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    avatarEmoji: String(row.avatar_emoji || DEFAULT_AVATAR),
    createdAt: Number(row.created_at),
  };
}

function mapStatsRow(userId: string, row: Record<string, unknown> | null): UserStats {
  if (!row) {
    return {
      userId,
      gamesPlayed: 0,
      gamesWon: 0,
      roundsPlayed: 0,
      roundsWon: 0,
      showsCalled: 0,
      successfulShows: 0,
      wrongShows: 0,
      totalPoints: 0,
      bestMatchScore: null,
      currentWinStreak: 0,
      bestWinStreak: 0,
      lastPlayedAt: null,
    };
  }
  return {
    userId: String(row.user_id),
    gamesPlayed: Number(row.games_played || 0),
    gamesWon: Number(row.games_won || 0),
    roundsPlayed: Number(row.rounds_played || 0),
    roundsWon: Number(row.rounds_won || 0),
    showsCalled: Number(row.shows_called || 0),
    successfulShows: Number(row.successful_shows || 0),
    wrongShows: Number(row.wrong_shows || 0),
    totalPoints: Number(row.total_points || 0),
    bestMatchScore:
      row.best_match_score === null || row.best_match_score === undefined
        ? null
        : Number(row.best_match_score),
    currentWinStreak: Number(row.current_win_streak || 0),
    bestWinStreak: Number(row.best_win_streak || 0),
    lastPlayedAt:
      row.last_played_at === null || row.last_played_at === undefined
        ? null
        : Number(row.last_played_at),
  };
}

// --- Auth & Data Queries ---

export async function getAuthenticatedUser(
  request: Request,
  db: D1Database
): Promise<UserProfile | null> {
  const rawToken = getSessionTokenFromRequest(request);
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();

  const row = await db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.avatar_emoji, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .bind(tokenHash, now)
    .first<Record<string, unknown>>();

  if (!row) return null;
  return mapUserRow(row);
}

export async function getUserStats(db: D1Database, userId: string): Promise<UserStats> {
  const [row, bestRoundRow] = await Promise.all([
    db
      .prepare('SELECT * FROM user_stats WHERE user_id = ?')
      .bind(userId)
      .first<Record<string, unknown>>(),
    db
      .prepare(
        'SELECT MIN(lowest_round_score) AS best_round_score FROM match_players WHERE user_id = ?'
      )
      .bind(userId)
      .first<Record<string, unknown>>(),
  ]);
  const stats = mapStatsRow(userId, row);
  stats.bestRoundScore =
    bestRoundRow?.best_round_score === null || bestRoundRow?.best_round_score === undefined
      ? null
      : Number(bestRoundRow.best_round_score);
  return stats;
}

export async function getUserMatchHistory(
  db: D1Database,
  userId: string,
  limit = 25
): Promise<MatchHistoryEntry[]> {
  const safeLimit = Math.max(1, Math.min(50, limit));
  const matchRows = await db
    .prepare(
      `SELECT
         m.id, m.room_code, m.winner_user_id, m.winner_name, m.rounds_played,
         m.single_round_mode, m.target_score, m.player_count, m.end_reason, m.ended_at,
         mp.placement AS my_placement, mp.final_score AS my_score,
         mp.is_winner AS did_win, mp.is_eliminated AS did_eliminate
       FROM match_players mp
       JOIN matches m ON m.id = mp.match_id
       WHERE mp.user_id = ?
       ORDER BY m.ended_at DESC
       LIMIT ?`
    )
    .bind(userId, safeLimit)
    .all<Record<string, unknown>>();

  const rows = matchRows.results || [];
  if (rows.length === 0) return [];

  const matchIds = rows.map((r) => String(r.id));
  const placeholders = matchIds.map(() => '?').join(', ');

  const playersRows = await db
    .prepare(
      `SELECT
         match_id, user_id, display_name, avatar_emoji, final_score, is_winner,
         is_eliminated, rounds_won, shows_called, successful_shows, wrong_shows,
         lowest_round_score, placement
       FROM match_players
       WHERE match_id IN (${placeholders})
       ORDER BY placement ASC, final_score ASC`
    )
    .bind(...matchIds)
    .all<Record<string, unknown>>();

  const playersByMatch = new Map<string, MatchPlayerSummary[]>();
  for (const pr of playersRows.results || []) {
    const matchId = String(pr.match_id);
    const list = playersByMatch.get(matchId) || [];
    list.push({
      userId: String(pr.user_id),
      displayName: String(pr.display_name),
      avatarEmoji: String(pr.avatar_emoji || DEFAULT_AVATAR),
      finalScore: Number(pr.final_score),
      isWinner: Boolean(pr.is_winner),
      isEliminated: Boolean(pr.is_eliminated),
      roundsWon: Number(pr.rounds_won || 0),
      showsCalled: Number(pr.shows_called || 0),
      successfulShows: Number(pr.successful_shows || 0),
      wrongShows: Number(pr.wrong_shows || 0),
      lowestRoundScore:
        pr.lowest_round_score === null || pr.lowest_round_score === undefined
          ? null
          : Number(pr.lowest_round_score),
      placement: Number(pr.placement),
    });
    playersByMatch.set(matchId, list);
  }

  return rows.map((r) => {
    const id = String(r.id);
    return {
      id,
      roomCode: String(r.room_code),
      winnerUserId: r.winner_user_id ? String(r.winner_user_id) : null,
      winnerName: r.winner_name ? String(r.winner_name) : null,
      roundsPlayed: Number(r.rounds_played),
      singleRoundMode: Boolean(r.single_round_mode),
      targetScore: Number(r.target_score),
      playerCount: Number(r.player_count),
      endReason: r.end_reason === 'forfeit' ? 'forfeit' : 'normal',
      endedAt: Number(r.ended_at),
      myPlacement: Number(r.my_placement),
      myScore: Number(r.my_score),
      didWin: Boolean(r.did_win),
      didEliminate: Boolean(r.did_eliminate),
      players: playersByMatch.get(id) || [],
    };
  });
}

export async function getLeaderboard(
  db: D1Database,
  currentUserId: string
): Promise<{ entries: LeaderboardEntry[]; myRank: LeaderboardEntry | null }> {
  const rowsResult = await db
    .prepare(
      `SELECT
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
       FROM users u
       LEFT JOIN user_stats s ON s.user_id = u.id
       WHERE COALESCE(s.games_played, 0) > 0
       ORDER BY
         COALESCE(s.games_won, 0) DESC,
         (CAST(COALESCE(s.games_won, 0) AS REAL) / MAX(1, COALESCE(s.games_played, 0))) DESC,
         (CAST(COALESCE(s.total_points, 0) AS REAL) / MAX(1, COALESCE(s.rounds_played, 0))) ASC,
         COALESCE(s.games_played, 0) DESC
       LIMIT 100`
    )
    .all<Record<string, unknown>>();

  const entries: LeaderboardEntry[] = (rowsResult.results || []).map((r, index) => {
    const gamesPlayed = Number(r.games_played || 0);
    const gamesWon = Number(r.games_won || 0);
    const roundsPlayed = Number(r.rounds_played || 0);
    const totalPoints = Number(r.total_points || 0);
    return {
      rank: index + 1,
      userId: String(r.user_id),
      username: String(r.username),
      displayName: String(r.display_name),
      avatarEmoji: String(r.avatar_emoji || DEFAULT_AVATAR),
      gamesPlayed,
      gamesWon,
      winRate: gamesPlayed > 0 ? Math.round((gamesWon / gamesPlayed) * 100) : 0,
      roundWinRate: roundsPlayed > 0 ? Math.round((Number(r.rounds_won || 0) / roundsPlayed) * 100) : 0,
      roundsPlayed,
      roundsWon: Number(r.rounds_won || 0),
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

  const myRank = entries.find((e) => e.userId === currentUserId) || null;
  return { entries: entries.slice(0, 50), myRank };
}

// --- Match Recording (called by RoomDO on game_over) ---

export interface RecordMatchPlayerInput {
  userId: string;
  displayName: string;
  avatarEmoji: string;
  finalScore: number;
  isWinner: boolean;
  isEliminated: boolean;
  roundsWon: number;
  showsCalled: number;
  successfulShows: number;
  wrongShows: number;
  lowestRoundScore: number | null;
  placement: number;
}

export interface RecordMatchInput {
  matchId: string;
  roomCode: string;
  winnerUserId: string | null;
  winnerName: string | null;
  roundsPlayed: number;
  singleRoundMode: boolean;
  targetScore: number;
  endReason: 'normal' | 'forfeit';
  endedAt: number;
  players: RecordMatchPlayerInput[];
}

export async function recordCompletedMatch(
  db: D1Database,
  input: RecordMatchInput
): Promise<boolean> {
  if (input.players.length === 0) return false;

  // Idempotency guard: if this matchId was already recorded, skip updates.
  const existing = await db
    .prepare('SELECT id FROM matches WHERE id = ?')
    .bind(input.matchId)
    .first();
  if (existing) return true;

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT OR IGNORE INTO matches
         (id, room_code, winner_user_id, winner_name, rounds_played, single_round_mode, target_score, player_count, end_reason, ended_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.matchId,
        input.roomCode,
        input.winnerUserId,
        input.winnerName,
        input.roundsPlayed,
        input.singleRoundMode ? 1 : 0,
        input.targetScore,
        input.players.length,
        input.endReason,
        input.endedAt
      ),
  ];

  for (const p of input.players) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO match_players
           (match_id, user_id, display_name, avatar_emoji, final_score, is_winner, is_eliminated,
            rounds_won, shows_called, successful_shows, wrong_shows, lowest_round_score, placement)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          input.matchId,
          p.userId,
          p.displayName,
          p.avatarEmoji || DEFAULT_AVATAR,
          p.finalScore,
          p.isWinner ? 1 : 0,
          p.isEliminated ? 1 : 0,
          p.roundsWon,
          p.showsCalled,
          p.successfulShows,
          p.wrongShows,
          p.lowestRoundScore,
          p.placement
        )
    );

    // Ensure stats row exists
    statements.push(
      db
        .prepare('INSERT OR IGNORE INTO user_stats (user_id) VALUES (?)')
        .bind(p.userId)
    );

    // Update cumulative stats atomically
    statements.push(
      db
        .prepare(
          `UPDATE user_stats
           SET games_played = games_played + 1,
               games_won = games_won + ?,
               rounds_played = rounds_played + ?,
               rounds_won = rounds_won + ?,
               shows_called = shows_called + ?,
               successful_shows = successful_shows + ?,
               wrong_shows = wrong_shows + ?,
               total_points = total_points + ?,
               best_match_score = CASE
                 WHEN best_match_score IS NULL OR ? < best_match_score THEN ?
                 ELSE best_match_score
               END,
               current_win_streak = CASE WHEN ? = 1 THEN current_win_streak + 1 ELSE 0 END,
               best_win_streak = CASE
                 WHEN ? = 1 AND (current_win_streak + 1) > best_win_streak THEN current_win_streak + 1
                 ELSE best_win_streak
               END,
               last_played_at = ?
           WHERE user_id = ?`
        )
        .bind(
          p.isWinner ? 1 : 0,
          input.roundsPlayed,
          p.roundsWon,
          p.showsCalled,
          p.successfulShows,
          p.wrongShows,
          p.finalScore,
          p.finalScore,
          p.finalScore,
          p.isWinner ? 1 : 0,
          p.isWinner ? 1 : 0,
          input.endedAt,
          p.userId
        )
    );
  }

  await db.batch(statements);
  return true;
}

// --- HTTP Response Helpers ---

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extraHeaders,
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

// --- API Router for /api/* ---

export async function handleApiRequest(request: Request, db: D1Database | undefined): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (!db) {
    return jsonResponse(
      {
        error:
          'Database (D1) is not configured yet. Create a D1 database and bind DB in wrangler.toml.',
      },
      503
    );
  }

  // POST /api/auth/register
  if (path === '/api/auth/register' && method === 'POST') {
    const body = await readJsonBody<{
      username?: string;
      password?: string;
      displayName?: string;
      avatarEmoji?: string;
    }>(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const userVal = validateUsername(body.username || '');
    if (!userVal.ok) return jsonResponse({ error: userVal.error }, 400);

    const passVal = validatePasswordInput(body.password || '');
    if (!passVal.ok) return jsonResponse({ error: passVal.error }, 400);

    const displayName = sanitizeDisplayName(body.displayName, userVal.username);
    const avatarEmoji = sanitizeAvatar(body.avatarEmoji);

    const existing = await db
      .prepare('SELECT id FROM users WHERE username_lower = ?')
      .bind(userVal.lower)
      .first();
    if (existing) {
      return jsonResponse({ error: 'That username is already taken.' }, 409);
    }

    const userId = crypto.randomUUID();
    const now = Date.now();
    const passwordHash = await hashPassword(passVal.password);

    await db.batch([
      db
        .prepare(
          `INSERT INTO users (id, username, username_lower, display_name, avatar_emoji, password_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(userId, userVal.username, userVal.lower, displayName, avatarEmoji, passwordHash, now, now),
      db.prepare('INSERT INTO user_stats (user_id) VALUES (?)').bind(userId),
    ]);

    const rawToken = await createSession(db, userId);
    const user: UserProfile = {
      id: userId,
      username: userVal.username,
      displayName,
      avatarEmoji,
      createdAt: now,
    };
    const stats = mapStatsRow(userId, null);

    return jsonResponse(
      { user, stats },
      201,
      { 'Set-Cookie': buildSessionCookie(rawToken, request) }
    );
  }

  // POST /api/auth/login
  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody<{ username?: string; password?: string }>(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const lower = (body.username || '').trim().toLowerCase();
    const password = body.password || '';
    if (!lower || !password) {
      return jsonResponse({ error: 'Username and password are required.' }, 400);
    }

    const row = await db
      .prepare(
        `SELECT id, username, display_name, avatar_emoji, password_hash, created_at
         FROM users WHERE username_lower = ?`
      )
      .bind(lower)
      .first<Record<string, unknown>>();

    if (!row || !(await verifyPassword(password, String(row.password_hash)))) {
      return jsonResponse({ error: 'Invalid username or password.' }, 401);
    }

    const user = mapUserRow(row);
    const rawToken = await createSession(db, user.id);
    const stats = await getUserStats(db, user.id);

    return jsonResponse(
      { user, stats },
      200,
      { 'Set-Cookie': buildSessionCookie(rawToken, request) }
    );
  }

  // POST /api/auth/logout
  if (path === '/api/auth/logout' && method === 'POST') {
    const currentUser = await getAuthenticatedUser(request, db);
    if (currentUser) {
      await clearUserPresence(db, currentUser.id);
    }
    const rawToken = getSessionTokenFromRequest(request);
    if (rawToken) {
      await deleteSession(db, rawToken);
    }
    return jsonResponse(
      { ok: true },
      200,
      { 'Set-Cookie': buildClearSessionCookie(request) }
    );
  }

  // All remaining routes require an authenticated session
  const user = await getAuthenticatedUser(request, db);
  if (!user) {
    return jsonResponse({ error: 'Authentication required.' }, 401);
  }

  // GET /api/auth/me
  if (path === '/api/auth/me' && method === 'GET') {
    const stats = await getUserStats(db, user.id);
    return jsonResponse({ user, stats });
  }

  // PATCH /api/profile
  if (path === '/api/profile' && method === 'PATCH') {
    const body = await readJsonBody<{
      displayName?: string;
      avatarEmoji?: string;
      currentPassword?: string;
      newPassword?: string;
    }>(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const nextDisplayName =
      body.displayName !== undefined
        ? sanitizeDisplayName(body.displayName, user.username)
        : user.displayName;
    const nextAvatar =
      body.avatarEmoji !== undefined ? sanitizeAvatar(body.avatarEmoji) : user.avatarEmoji;

    const now = Date.now();
    let passwordUpdated = false;

    if (body.newPassword) {
      if (!body.currentPassword) {
        return jsonResponse({ error: 'Enter your current password to change it.' }, 400);
      }
      const passVal = validatePasswordInput(body.newPassword);
      if (!passVal.ok) return jsonResponse({ error: passVal.error }, 400);

      const passRow = await db
        .prepare('SELECT password_hash FROM users WHERE id = ?')
        .bind(user.id)
        .first<{ password_hash: string }>();

      if (!passRow || !(await verifyPassword(body.currentPassword, passRow.password_hash))) {
        return jsonResponse({ error: 'Current password is incorrect.' }, 401);
      }

      const newHash = await hashPassword(passVal.password);
      await db
        .prepare(
          `UPDATE users
           SET display_name = ?, avatar_emoji = ?, password_hash = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(nextDisplayName, nextAvatar, newHash, now, user.id)
        .run();

      // Revoke other sessions on password change, keep current user signed in
      const currentRawToken = getSessionTokenFromRequest(request);
      if (currentRawToken) {
        const currentHash = await sha256Hex(currentRawToken);
        await db
          .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
          .bind(user.id, currentHash)
          .run();
      }
      passwordUpdated = true;
    } else {
      await db
        .prepare('UPDATE users SET display_name = ?, avatar_emoji = ?, updated_at = ? WHERE id = ?')
        .bind(nextDisplayName, nextAvatar, now, user.id)
        .run();
    }

    const updatedUser: UserProfile = {
      ...user,
      displayName: nextDisplayName,
      avatarEmoji: nextAvatar,
    };
    return jsonResponse({ user: updatedUser, passwordUpdated });
  }

  // GET /api/stats/me
  if (path === '/api/stats/me' && method === 'GET') {
    const [stats, recentMatches] = await Promise.all([
      getUserStats(db, user.id),
      getUserMatchHistory(db, user.id, 15),
    ]);
    return jsonResponse({ user, stats, recentMatches });
  }

  // GET /api/matches/history
  if (path === '/api/matches/history' && method === 'GET') {
    const matches = await getUserMatchHistory(db, user.id, 30);
    return jsonResponse({ matches });
  }

  // Friends, Presence & In-App Game Invite routes
  const friendsRes = await handleFriendsRequest(request, db, user);
  if (friendsRes) return friendsRes;

  // GET /api/stats/leaderboard
  if (path === '/api/stats/leaderboard' && method === 'GET') {
    const data = await getLeaderboard(db, user.id);
    return jsonResponse(data);
  }

  // GET /api/stats/player/:userId (public stats for any account)
  const playerStatsMatch = path.match(/^\/api\/stats\/player\/([^/]+)$/);
  if (playerStatsMatch && method === 'GET') {
    const targetUserId = decodeURIComponent(playerStatsMatch[1]);
    const targetRow = await db
      .prepare('SELECT id, username, display_name, avatar_emoji, created_at FROM users WHERE id = ?')
      .bind(targetUserId)
      .first<Record<string, unknown>>();
    if (!targetRow) {
      return jsonResponse({ error: 'Player not found.' }, 404);
    }

    const [targetStats, recentMatches, lb, relationship] = await Promise.all([
      getUserStats(db, targetUserId),
      getUserMatchHistory(db, targetUserId, 10),
      getLeaderboard(db, targetUserId),
      getRelationshipStatus(db, user.id, targetUserId),
    ]);

    return jsonResponse({
      user: mapUserRow(targetRow),
      stats: targetStats,
      rank: lb.myRank?.rank ?? null,
      relationship,
      recentMatches,
    });
  }

  return jsonResponse({ error: 'API route not found.' }, 404);
}
