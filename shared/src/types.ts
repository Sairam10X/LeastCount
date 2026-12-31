export type Suit = 'S' | 'H' | 'D' | 'C' | 'JOKER';

export type Rank =
  | 'A'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K'
  | 'JOKER';

export interface Card {
  id: string; // e.g., 'S-A-1', 'JOKER-1'
  suit: Suit;
  rank: Rank;
  isJoker?: boolean;
}

export type DeckMode = 'single' | 'double';
export type FaceCardValue = 'ten' | 'actual'; // 'ten' = 10, 'actual' = J:11, Q:12, K:13
export type AceValue = 1 | 14;

export interface GameSettings {
  maxPlayers: number; // 2 to 8 (default: 4)
  deckMode: DeckMode; // single (52) or double (104), default: double
  printedJokers: boolean; // 2 printed jokers per deck, value = 0, default: true
  externalJokers: boolean; // Cut/random joker card per round; all cards of matching rank = 0 pts & wild match, default: true
  faceCardValue: FaceCardValue; // K, Q, J = 10 or 13, 12, 11, default: ten
  aceValue: AceValue; // 1 or 14, default: 1
  showLimit: number; // max hand sum allowed to call show, default: 0 (no limit)
  wrongShowPenalty: number; // penalty points added on wrong show, default: 50
  gameTargetScore: number; // points to get eliminated, default: 200 (0 for single round mode)
  singleRoundMode: boolean; // if true, game finishes after one round, default: false
  quickMatch: boolean; // slap/quick match rule (out of turn matching rank), default: false
  allowRejoin: boolean; // allow eliminated player to rejoin once with highest running score, default: false
  turnTimerSeconds: number; // 0 = off, or 15, 30, 45, 60, default: 0
}

export const DEFAULT_SETTINGS: GameSettings = {
  maxPlayers: 4,
  deckMode: 'double',
  printedJokers: true,
  externalJokers: true,
  faceCardValue: 'ten',
  aceValue: 1,
  showLimit: 0,
  wrongShowPenalty: 50,
  gameTargetScore: 200,
  singleRoundMode: false,
  quickMatch: false,
  allowRejoin: false,
  turnTimerSeconds: 0,
};

export type GameStatus = 'lobby' | 'playing' | 'round_end' | 'game_over';

export type TurnPhase = 'action' | 'draw' | 'ended';

export interface PlayerPublic {
  id: string;
  userId?: string;
  name: string;
  avatarEmoji?: string;
  isBot?: boolean;
  isHost: boolean;
  connected: boolean;
  isSpectator: boolean;
  cardCount: number;
  score: number;
  roundScores: number[];
  isEliminated: boolean;
  hasRejoined?: boolean;
  allowSpectate?: boolean; // true by default; player can disable to block spectators from seeing their cards
}

export interface PlayerInternal extends PlayerPublic {
  sessionToken: string;
  spectatingPlayerId?: string | null;
}

export interface CardScoringDetail {
  card: Card;
  value: number;
}

export interface PlayerRoundResult {
  playerId: string;
  playerName: string;
  hand: Card[];
  cardValues: CardScoringDetail[];
  handTotal: number;
  penaltyAdded: number;
  roundScore: number; // added to running score this round
  totalScore: number; // new total
  isCaller: boolean;
  isWinner: boolean;
  isEliminated: boolean;
}

export interface RoundResult {
  roundNumber: number;
  callerId: string;
  cutJoker?: Card | null;
  isSuccessfulShow: boolean;
  lowestTotal: number;
  playerResults: PlayerRoundResult[];
  eliminatedPlayerIds: string[];
  gameWinnerId: string | null;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: number;
  text: string;
  type?: 'action' | 'show' | 'system' | 'timer' | 'chat';
}

export interface LastDiscard {
  playerId: string;
  playerName: string;
  cards: Card[];
}

export type LastActionType =
  | 'discard'
  | 'match_discard'
  | 'draw_stock'
  | 'draw_discard'
  | 'quick_match'
  | 'timeout'
  | 'round_start';

export interface LastAction {
  playerId: string;
  playerName: string;
  type: LastActionType;
  discardedCards?: Card[];
  drawSource?: 'stock' | 'discard';
  pickedCard?: Card; // Only set when drawSource === 'discard' (never leaks secret stock cards)
  timestamp: number;
}

/** Complete state stored authoritatively inside the Durable Object */
export interface AuthoritativeGameState {
  roomCode: string;
  status: GameStatus;
  roundNumber: number;
  settings: GameSettings;
  players: PlayerInternal[];
  currentTurnPlayerId: string | null;
  turnPhase: TurnPhase;
  turnStartTime: number | null;
  turnExpiresAt: number | null;
  botMoveAt?: number | null;
  dealerPlayerId: string | null;
  hands: Record<string, Card[]>; // Secret!
  stock: Card[]; // Secret!
  discardPile: Card[];
  cutJoker: Card | null; // Selected external wildcard cut card (revealed if externalJokers is enabled)
  lastDiscard: LastDiscard | null;
  lastAction: LastAction | null;
  availablePickupCards: Card[] | null;
  roundResults: RoundResult | null;
  activityLog: ActivityLogEntry[];
  actionSeq: number;
  gameWinnerId: string | null;
  matchId?: string;
  matchRecorded?: boolean;
  hadBotInMatch?: boolean;
  matchPlayerStats?: Record<string, MatchPlayerStatTracker>;
  lastActiveTimestamp: number;
}

export interface MatchPlayerStatTracker {
  roundsWon: number;
  showsCalled: number;
  successfulShows: number;
  wrongShows: number;
  lowestRoundScore: number | null;
}

// Account, Profile, Stats, Match History & Leaderboard types
export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  avatarEmoji: string;
  createdAt: number;
}

export interface UserStats {
  userId: string;
  gamesPlayed: number;
  gamesWon: number;
  roundsPlayed: number;
  roundsWon: number;
  showsCalled: number;
  successfulShows: number;
  wrongShows: number;
  totalPoints: number;
  bestMatchScore: number | null;
  bestRoundScore?: number | null;
  currentWinStreak: number;
  bestWinStreak: number;
  lastPlayedAt: number | null;
}

export interface MatchPlayerSummary {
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

export interface MatchHistoryEntry {
  id: string;
  roomCode: string;
  winnerUserId: string | null;
  winnerName: string | null;
  roundsPlayed: number;
  singleRoundMode: boolean;
  targetScore: number;
  playerCount: number;
  endReason: 'normal' | 'forfeit';
  endedAt: number;
  myPlacement: number;
  myScore: number;
  didWin: boolean;
  didEliminate: boolean;
  players: MatchPlayerSummary[];
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  displayName: string;
  avatarEmoji: string;
  gamesPlayed: number;
  gamesWon: number;
  winRate: number;
  roundWinRate?: number;
  roundsPlayed?: number;
  roundsWon: number;
  successfulShows: number;
  showsCalled: number;
  avgMatchScore: number;
  avgRoundScore?: number;
  bestMatchScore: number | null;
  bestRoundScore?: number | null;
  currentWinStreak: number;
  bestWinStreak: number;
}

// Friends, Presence & In-App Game Invites
export type RelationshipStatus =
  | 'none'
  | 'self'
  | 'friends'
  | 'outgoing_pending'
  | 'incoming_pending';

export interface FriendProfile {
  userId: string;
  username: string;
  displayName: string;
  avatarEmoji: string;
  online: boolean;
  currentRoomCode: string | null;
  lastSeenAt: number | null;
  gamesPlayed: number;
  gamesWon: number;
  roundsWon: number;
  roundWinRate: number;
  avgRoundScore: number;
  bestMatchScore: number | null;
  since: number;
}

export interface FriendRequestEntry {
  userId: string;
  username: string;
  displayName: string;
  avatarEmoji: string;
  direction: 'incoming' | 'outgoing';
  createdAt: number;
}

export interface GameInviteEntry {
  id: string;
  fromUserId: string;
  fromUsername: string;
  fromDisplayName: string;
  fromAvatarEmoji: string;
  roomCode: string;
  createdAt: number;
  expiresAt: number;
}

export interface UserSearchResult {
  userId: string;
  username: string;
  displayName: string;
  avatarEmoji: string;
  online: boolean;
  gamesPlayed: number;
  gamesWon: number;
  relationship: RelationshipStatus;
}

/** Sanitized state delivered to an individual client */
export interface PersonalizedGameState {
  roomCode: string;
  status: GameStatus;
  roundNumber: number;
  settings: GameSettings;
  players: PlayerPublic[];
  myId: string;
  isHost: boolean;
  isSpectator: boolean;
  isEliminated: boolean;
  allowSpectate: boolean;
  canRejoin: boolean;
  rejoinScore: number | null;
  myHand: Card[];
  myHandTotal: number;
  spectatingPlayerId: string | null;
  spectatedHand: Card[] | null;
  spectatedHandTotal: number | null;
  isMyTurn: boolean;
  currentTurnPlayerId: string | null;
  turnPhase: TurnPhase;
  turnTimeRemaining: number | null; // in seconds
  turnExpiresAt?: number | null; // epoch ms on server clock
  turnDurationSeconds?: number; // configured total seconds per turn
  serverNow?: number; // server epoch ms when state was serialized
  stockCount: number;
  cutJoker: Card | null;
  discardTop: Card | null;
  lastDiscard: LastDiscard | null;
  lastAction: LastAction | null;
  availablePickupCards: Card[] | null;
  canShow: boolean;
  canDiscard: boolean;
  canDraw: boolean;
  roundResults: RoundResult | null;
  activityLog: ActivityLogEntry[];
  actionSeq: number;
  gameWinnerId: string | null;
}

// Voice Chat (WebRTC signaling relayed via RoomDO)
export type VoiceSignal =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | { kind: 'ice'; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } };

export interface VoicePeerState {
  playerId: string;
  muted: boolean;
}

// Client -> Server Intent Messages
export type ClientMessage =
  | { type: 'join'; roomCode: string; playerName: string; sessionToken?: string; asSpectator?: boolean; joinMode?: 'takeover' | 'spectate' }
  | { type: 'update_settings'; settings: Partial<GameSettings> }
  | { type: 'start_game' }
  | { type: 'next_round' }
  | { type: 'restart_game' }
  | { type: 'rejoin_game' }
  | { type: 'add_bot' }
  | { type: 'kick_player'; playerId: string }
  | { type: 'discard'; cardIds: string[]; seq: number }
  | { type: 'draw'; source: 'stock' | 'discard'; discardCardId?: string; seq: number }
  | { type: 'show'; seq: number }
  | { type: 'claim_host' }
  | { type: 'quick_match_discard'; cardIds: string[]; seq: number }
  | { type: 'spectate_player'; targetPlayerId: string | null }
  | { type: 'toggle_allow_spectate'; allow: boolean }
  | { type: 'leave_room' }
  | { type: 'voice_join' }
  | { type: 'voice_leave' }
  | { type: 'voice_mute'; muted: boolean }
  | { type: 'voice_signal'; targetPlayerId: string; signal: VoiceSignal }
  | { type: 'chat'; message: string }
  | { type: 'ping' };

// Server -> Client Messages
export type ServerMessage =
  | { type: 'sync'; state: PersonalizedGameState }
  | { type: 'joined'; playerId: string; sessionToken: string; roomCode: string }
  | { type: 'error'; message: string; code?: string }
  | { type: 'toast'; message: string; variant?: 'info' | 'success' | 'warning' | 'error' }
  | { type: 'chat_bubble'; playerId: string; playerName: string; message: string; timestamp: number }
  | { type: 'voice_peers'; peers: VoicePeerState[] }
  | { type: 'voice_signal'; fromPlayerId: string; signal: VoiceSignal }
  | { type: 'name_conflict'; playerName: string; existingPlayerId: string; isExistingConnected: boolean }
  | { type: 'session_taken_over'; message: string }
  | { type: 'kicked'; message: string }
  | { type: 'pong' };

