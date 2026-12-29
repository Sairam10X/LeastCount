-- Least Count D1 Schema: Accounts, Sessions, Stats, Match History, Leaderboard

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  avatar_emoji TEXT NOT NULL DEFAULT '🃏',
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS user_stats (
  user_id TEXT PRIMARY KEY,
  games_played INTEGER NOT NULL DEFAULT 0,
  games_won INTEGER NOT NULL DEFAULT 0,
  rounds_played INTEGER NOT NULL DEFAULT 0,
  rounds_won INTEGER NOT NULL DEFAULT 0,
  shows_called INTEGER NOT NULL DEFAULT 0,
  successful_shows INTEGER NOT NULL DEFAULT 0,
  wrong_shows INTEGER NOT NULL DEFAULT 0,
  total_points INTEGER NOT NULL DEFAULT 0,
  best_match_score INTEGER,
  current_win_streak INTEGER NOT NULL DEFAULT 0,
  best_win_streak INTEGER NOT NULL DEFAULT 0,
  last_played_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_stats_ranking
  ON user_stats(games_won DESC, games_played DESC, total_points ASC);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  winner_user_id TEXT,
  winner_name TEXT,
  rounds_played INTEGER NOT NULL,
  single_round_mode INTEGER NOT NULL DEFAULT 0,
  target_score INTEGER NOT NULL DEFAULT 200,
  player_count INTEGER NOT NULL,
  end_reason TEXT NOT NULL DEFAULT 'normal',
  ended_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_matches_ended_at ON matches(ended_at DESC);

CREATE TABLE IF NOT EXISTS match_players (
  match_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  avatar_emoji TEXT NOT NULL DEFAULT '🃏',
  final_score INTEGER NOT NULL,
  is_winner INTEGER NOT NULL DEFAULT 0,
  is_eliminated INTEGER NOT NULL DEFAULT 0,
  rounds_won INTEGER NOT NULL DEFAULT 0,
  shows_called INTEGER NOT NULL DEFAULT 0,
  successful_shows INTEGER NOT NULL DEFAULT 0,
  wrong_shows INTEGER NOT NULL DEFAULT 0,
  lowest_round_score INTEGER,
  placement INTEGER NOT NULL,
  PRIMARY KEY (match_id, user_id),
  FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_match_players_user_id ON match_players(user_id);
