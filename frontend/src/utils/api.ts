import {
  LeaderboardEntry,
  MatchHistoryEntry,
  UserProfile,
  UserStats,
} from 'shared';

export const AVATAR_OPTIONS = [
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

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {}

  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export function fetchMe(): Promise<{ user: UserProfile; stats: UserStats }> {
  return apiFetch('/api/auth/me');
}

export function loginAccount(
  username: string,
  password: string
): Promise<{ user: UserProfile; stats: UserStats }> {
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export function registerAccount(payload: {
  username: string;
  password: string;
  displayName?: string;
  avatarEmoji?: string;
}): Promise<{ user: UserProfile; stats: UserStats }> {
  return apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutAccount(): Promise<{ ok: boolean }> {
  return apiFetch('/api/auth/logout', { method: 'POST' });
}

export function updateProfile(payload: {
  displayName?: string;
  avatarEmoji?: string;
  currentPassword?: string;
  newPassword?: string;
}): Promise<{ user: UserProfile; passwordUpdated: boolean }> {
  return apiFetch('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function fetchMyStats(): Promise<{
  user: UserProfile;
  stats: UserStats;
  recentMatches: MatchHistoryEntry[];
}> {
  return apiFetch('/api/stats/me');
}

export function fetchMatchHistory(): Promise<{ matches: MatchHistoryEntry[] }> {
  return apiFetch('/api/matches/history');
}

export function fetchLeaderboard(): Promise<{
  entries: LeaderboardEntry[];
  myRank: LeaderboardEntry | null;
}> {
  return apiFetch('/api/stats/leaderboard');
}

export function fetchPlayerStats(userId: string): Promise<{
  user: UserProfile;
  stats: UserStats;
  rank: number | null;
  recentMatches: MatchHistoryEntry[];
}> {
  return apiFetch(`/api/stats/player/${encodeURIComponent(userId)}`);
}
