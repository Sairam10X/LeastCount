import { DurableObject } from 'cloudflare:workers';
import {
  AuthoritativeGameState,
  Card,
  ClientMessage,
  DEFAULT_SETTINGS,
  GameSettings,
  PlayerInternal,
  ServerMessage,
  VoicePeerState,
  VoiceSignal,
  chooseAutoDiscard,
  calculateHandTotal,
  createDeck,
  dealCards,
  getCardValue,
  getNextTurnPlayerId,
  getPersonalizedState,
  isCardJoker,
  reshuffleStockIfNeeded,
  resolveShow,
  shuffleDeck,
  validateDiscard,
  validateDraw,
  validateQuickMatchDiscard,
  validateShow,
} from 'shared';
import { Env } from './index';
import { recordCompletedMatch, RecordMatchPlayerInput } from './auth';

interface WebSocketAttachment {
  playerId: string;
  sessionToken: string;
  userId?: string;
  username?: string;
  displayName?: string;
  avatarEmoji?: string;
  voiceJoined?: boolean;
  voiceMuted?: boolean;
}

const IDLE_TIMEOUT_MS = 4 * 60 * 60 * 1000; // 4 hours idle cleanup
const EMPTY_GAME_OVER_TIMEOUT_MS = 15 * 60 * 1000; // 15 min cleanup for finished rooms with nobody connected
const BOT_THINK_MS = 1100; // Natural pause before bot plays a turn
const BOT_NAMES = [
  'RoboAce',
  'ChipBot',
  'JokerBot',
  'CardShark AI',
  'LuckyByte',
  'BluffBot',
  'DeckBot',
];

export class RoomDO extends DurableObject<Env> {
  private state!: AuthoritativeGameState;
  private isLoaded = false;
  private messageQueue: Promise<void> = Promise.resolve();
  private lastMessageTimestampByPlayer = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private createFreshState(roomCode: string): AuthoritativeGameState {
    return {
      roomCode,
      status: 'lobby',
      roundNumber: 1,
      settings: { ...DEFAULT_SETTINGS },
      players: [],
      currentTurnPlayerId: null,
      turnPhase: 'action',
      turnStartTime: null,
      turnExpiresAt: null,
      dealerPlayerId: null,
      hands: {},
      stock: [],
      discardPile: [],
      cutJoker: null,
      lastDiscard: null,
      lastAction: null,
      availablePickupCards: null,
      roundResults: null,
      activityLog: [],
      actionSeq: 0,
      gameWinnerId: null,
      lastActiveTimestamp: Date.now(),
    };
  }

  private isStateExpired(s: AuthoritativeGameState, activeSocketCount: number): boolean {
    const idleFor = Date.now() - (s.lastActiveTimestamp || 0);
    if (idleFor >= IDLE_TIMEOUT_MS) return true;
    if (s.status === 'game_over' && activeSocketCount === 0 && idleFor >= EMPTY_GAME_OVER_TIMEOUT_MS) {
      return true;
    }
    return false;
  }

  private async ensureLoaded(roomCode: string): Promise<void> {
    const activeSocketCount = this.ctx.getWebSockets().length;

    // If already loaded in memory, still reset lazily if the room went stale while nobody was connected
    if (this.isLoaded) {
      if (activeSocketCount === 0 && this.isStateExpired(this.state, activeSocketCount)) {
        await this.ctx.storage.deleteAll();
        this.lastMessageTimestampByPlayer.clear();
        this.state = this.createFreshState(roomCode);
        await this.saveState();
      }
      return;
    }

    const saved = await this.ctx.storage.get<AuthoritativeGameState>('state');
    if (saved && !this.isStateExpired(saved, activeSocketCount)) {
      this.state = saved;
      if (!this.state.availablePickupCards) {
        this.state.availablePickupCards = null;
      }
      if (this.state.cutJoker === undefined) {
        this.state.cutJoker = null;
      }
      if (this.state.lastAction === undefined) {
        this.state.lastAction = null;
      }
      // Remove any stale disconnected spectators (and disconnected players in lobby)
      if (this.state.status === 'lobby') {
        this.state.players = this.state.players.filter((p) => p.connected && activeSocketCount > 0);
      } else {
        this.state.players = this.state.players.filter((p) => !p.isSpectator || p.connected);
      }
      this.ensureHostAssigned();
    } else {
      if (saved) {
        await this.ctx.storage.deleteAll();
        this.lastMessageTimestampByPlayer.clear();
      }
      this.state = this.createFreshState(roomCode);
      await this.saveState();
    }

    this.isLoaded = true;
  }

  private async saveState(): Promise<void> {
    const now = Date.now();
    this.state.lastActiveTimestamp = now;
    await this.ctx.storage.put('state', this.state);

    // Always schedule an alarm: bot move / turn timer if shorter & active, otherwise idle/game-over cleanup
    let nextAlarmAt: number;
    if (this.state.status === 'playing') {
      const candidates: number[] = [];
      if (this.state.turnExpiresAt && this.state.turnExpiresAt > now) {
        candidates.push(this.state.turnExpiresAt);
      }
      if (this.state.botMoveAt && this.state.botMoveAt > now && this.isCurrentTurnBot()) {
        candidates.push(this.state.botMoveAt);
      }
      nextAlarmAt = candidates.length > 0 ? Math.min(...candidates) : now + IDLE_TIMEOUT_MS;
    } else if (this.state.status === 'game_over') {
      nextAlarmAt = now + EMPTY_GAME_OVER_TIMEOUT_MS;
    } else {
      nextAlarmAt = now + IDLE_TIMEOUT_MS;
    }
    try {
      await this.ctx.storage.setAlarm(nextAlarmAt);
    } catch { }
  }

  private addLog(text: string, type: 'action' | 'show' | 'system' | 'timer' = 'action') {
    this.state.activityLog.push({
      id: `${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: Date.now(),
      text,
      type,
    });
    if (this.state.activityLog.length > 50) {
      this.state.activityLog = this.state.activityLog.slice(-50);
    }
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const res = this.messageQueue.then(operation);
    this.messageQueue = res.then(() => { }).catch(() => { });
    return res;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomCode = (
      url.pathname.match(/^\/ws\/([a-zA-Z0-9_-]+)/)?.[1] ||
      url.searchParams.get('room') ||
      'ROOM'
    ).toUpperCase();
    await this.ensureLoaded(roomCode);

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const userId = request.headers.get('X-User-Id') || '';
      const username = request.headers.get('X-Username') || '';
      const rawDisplayName = request.headers.get('X-Display-Name') || '';
      const rawAvatar = request.headers.get('X-Avatar-Emoji') || '';
      let displayName = username;
      let avatarEmoji = '🃏';
      try {
        if (rawDisplayName) displayName = decodeURIComponent(rawDisplayName);
      } catch { }
      try {
        if (rawAvatar) avatarEmoji = decodeURIComponent(rawAvatar);
      } catch { }

      if (!userId) {
        return new Response(JSON.stringify({ error: 'Authentication required.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      this.ctx.acceptWebSocket(server);
      this.setAttachment(server, {
        playerId: '',
        sessionToken: '',
        userId,
        username,
        displayName,
        avatarEmoji,
      });

      return new Response(null, {
        status: 101,
        webSocket: client,
      });
    }

    return new Response(
      JSON.stringify({
        roomCode: this.state.roomCode,
        status: this.state.status,
        playerCount: this.state.players.length,
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  // --- WebSocket Hibernation API Handlers ---

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    return this.enqueue(async () => {
      if (typeof message !== 'string') return;

      let parsed: ClientMessage;
      try {
        parsed = JSON.parse(message);
      } catch {
        this.sendError(ws, 'Invalid JSON');
        return;
      }

      await this.handleClientMessage(ws, parsed);
    });
  }

  async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    wasClean: boolean
  ): Promise<void> {
    return this.enqueue(async () => {
      const attachment = this.getAttachment(ws);
      if (!attachment) return;

      const playerIdx = this.state.players.findIndex((p) => p.id === attachment.playerId);
      if (playerIdx !== -1) {
        const player = this.state.players[playerIdx];
        let newHost: PlayerInternal | null = null;
        if (player.isSpectator || this.state.status === 'lobby') {
          // Spectators and lobby players hold no active game seat — remove immediately on leave/disconnect
          this.state.players.splice(playerIdx, 1);
          delete this.state.hands[player.id];
          this.addLog(
            `${player.name}${player.isSpectator ? ' (spectator)' : ''} left the room.`,
            'system'
          );
          if (player.isHost) {
            newHost = this.ensureHostAssigned();
          }
        } else {
          player.connected = false;
          this.addLog(`${player.name} disconnected.`, 'system');

          if (player.isHost) {
            player.isHost = false;
          }
          newHost = this.ensureHostAssigned();
        }

        await this.saveState();
        this.broadcastSync();
        this.broadcastVoicePeers();
        if (newHost) {
          this.broadcastMessage({
            type: 'toast',
            message: `👑 ${newHost.name} is now the Host!`,
            variant: 'info',
          });
        }
      }
    });
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    // Treat error like close
    await this.webSocketClose(ws, 1006, 'WebSocket error', false);
  }

  async alarm(): Promise<void> {
    return this.enqueue(async () => {
      const saved = await this.ctx.storage.get<AuthoritativeGameState>('state');
      if (!saved) {
        this.isLoaded = false;
        return;
      }

      const activeSocketCount = this.ctx.getWebSockets().length;

      // 1. Delete idle rooms (4h) and empty finished rooms (15m after game_over)
      if (this.isStateExpired(saved, activeSocketCount)) {
        for (const ws of this.ctx.getWebSockets()) {
          try {
            ws.close(1000, 'Room expired due to inactivity');
          } catch { }
        }
        await this.ctx.storage.deleteAll();
        this.lastMessageTimestampByPlayer.clear();
        this.isLoaded = false;
        return;
      }

      this.state = saved;
      this.isLoaded = true;

      // 2. Execute scheduled bot move if due (and at least 1 human is connected)
      if (
        this.state.status === 'playing' &&
        this.state.botMoveAt &&
        Date.now() >= this.state.botMoveAt &&
        this.isCurrentTurnBot()
      ) {
        await this.executeBotMove();
        return;
      }

      // 3. Check turn timer expiration
      if (
        this.state.status === 'playing' &&
        this.state.turnExpiresAt &&
        Date.now() >= this.state.turnExpiresAt
      ) {
        await this.handleTurnTimeout();
        return;
      }

      // 4. Otherwise reschedule the next cleanup alarm
      const nextAlarmAt =
        this.state.status === 'game_over'
          ? (this.state.lastActiveTimestamp || Date.now()) + EMPTY_GAME_OVER_TIMEOUT_MS
          : (this.state.lastActiveTimestamp || Date.now()) + IDLE_TIMEOUT_MS;
      try {
        await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, nextAlarmAt));
      } catch { }
    });
  }

  // --- Message Handling & Game Engine Invocation ---

  private async handleClientMessage(ws: WebSocket, msg: ClientMessage): Promise<void> {
    if (msg.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong' }));
      if (this.state.status === 'playing') {
        if (
          this.state.botMoveAt &&
          Date.now() >= this.state.botMoveAt &&
          this.isCurrentTurnBot()
        ) {
          await this.executeBotMove();
        } else if (this.state.turnExpiresAt && Date.now() >= this.state.turnExpiresAt) {
          await this.handleTurnTimeout();
        }
      }
      return;
    }

    if (msg.type === 'join') {
      await this.handleJoin(ws, msg);
      return;
    }

    const attachment = this.getAttachment(ws);
    if (!attachment || !attachment.playerId) {
      this.sendError(ws, 'You must join first before sending actions.');
      return;
    }

    const player = this.state.players.find((p) => p.id === attachment.playerId);
    if (!player) {
      this.sendError(ws, 'Player record not found. Please rejoin.');
      return;
    }

    // Voice signaling bypasses the 50ms game-action limiter because WebRTC sends ICE bursts
    if (msg.type === 'voice_signal') {
      await this.handleVoiceSignal(ws, player, msg.targetPlayerId, msg.signal);
      return;
    }

    // Rate limiting: allow at most 20 messages per second per player
    const now = Date.now();
    const lastMsgTime = this.lastMessageTimestampByPlayer.get(player.id) || 0;
    if (now - lastMsgTime < 50) {
      this.sendError(ws, 'Sending actions too fast.');
      return;
    }
    this.lastMessageTimestampByPlayer.set(player.id, now);

    switch (msg.type) {
      case 'update_settings':
        await this.handleUpdateSettings(ws, player, msg.settings);
        break;
      case 'start_game':
        await this.handleStartGame(ws, player);
        break;
      case 'next_round':
        await this.handleNextRound(ws, player);
        break;
      case 'restart_game':
        await this.handleRestartGame(ws, player);
        break;
      case 'rejoin_game':
        await this.handleRejoinGame(ws, player);
        break;
      case 'add_bot':
        await this.handleAddBot(ws, player);
        break;
      case 'kick_player':
        await this.handleKickPlayer(ws, player, msg.playerId);
        break;
      case 'discard':
        await this.handleDiscard(ws, player, msg.cardIds, msg.seq);
        break;
      case 'draw':
        await this.handleDraw(ws, player, msg.source, msg.discardCardId, msg.seq);
        break;
      case 'show':
        await this.handleShow(ws, player, msg.seq);
        break;
      case 'claim_host':
        if (this.state.status === 'lobby') {
          for (const p of this.state.players) {
            p.isHost = false;
          }
          player.isHost = true;
          this.addLog(`${player.name} claimed host permissions.`, 'system');
          await this.saveState();
          this.broadcastSync();
        }
        break;
      case 'quick_match_discard':
        await this.handleQuickMatch(ws, player, msg.cardIds, msg.seq);
        break;
      case 'spectate_player':
        await this.handleSpectatePlayer(ws, player, msg.targetPlayerId);
        break;
      case 'toggle_allow_spectate':
        await this.handleToggleAllowSpectate(ws, player, msg.allow);
        break;
      case 'leave_room':
        await this.handleLeaveRoom(ws, player);
        break;
      case 'voice_join':
        this.handleVoiceJoin(ws, player);
        break;
      case 'voice_leave':
        this.handleVoiceLeave(ws, player);
        break;
      case 'voice_mute':
        this.handleVoiceMute(ws, player, msg.muted);
        break;
      case 'chat':
        await this.handleChat(ws, player, msg.message);
        break;
      default:
        this.sendError(ws, 'Unknown command');
    }
  }

  private ensureHostAssigned(): PlayerInternal | null {
    const connectedHumans = this.state.players.filter(
      (p) => p.connected && !p.isSpectator && !p.isBot
    );
    const hasConnectedHost = connectedHumans.some((p) => p.isHost);
    if (hasConnectedHost || connectedHumans.length === 0) {
      return null;
    }

    // Prefer connected, active (non-eliminated) human players over eliminated players
    const activeHumans = connectedHumans.filter((p) => !p.isEliminated);
    const nextHost = activeHumans.length > 0 ? activeHumans[0] : connectedHumans[0];

    for (const p of this.state.players) {
      p.isHost = false;
    }
    nextHost.isHost = true;
    this.addLog(`👑 ${nextHost.name} is now the room host.`, 'system');
    return nextHost;
  }

  private async handleJoin(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'join' }>
  ): Promise<void> {
    const { sessionToken, asSpectator, joinMode } = msg;
    const baseAtt = this.getAttachment(ws);
    if (!baseAtt?.userId) {
      this.sendError(ws, 'Please sign in to join this room.');
      try {
        ws.close(4003, 'Authentication required');
      } catch { }
      return;
    }

    const authUserId = baseAtt.userId;
    const authUsername = baseAtt.username || 'player';
    const authAvatar = baseAtt.avatarEmoji || '🃏';
    // Always use verified account display name (fallback to username)
    const cleanName = (baseAtt.displayName || authUsername).trim().substring(0, 20);

    // Check reconnection with sessionToken (must match the authenticated account)
    if (sessionToken) {
      const existing = this.state.players.find(
        (p) => p.sessionToken === sessionToken && (!p.userId || p.userId === authUserId)
      );
      if (existing) {
        existing.connected = true;
        existing.userId = authUserId;
        existing.name = cleanName;
        existing.avatarEmoji = authAvatar;
        this.setAttachment(ws, {
          ...baseAtt,
          playerId: existing.id,
          sessionToken: existing.sessionToken,
        });

        this.ensureHostAssigned();

        ws.send(
          JSON.stringify({
            type: 'joined',
            playerId: existing.id,
            sessionToken: existing.sessionToken,
            roomCode: this.state.roomCode,
          })
        );

        this.addLog(`${existing.name} reconnected.`, 'system');
        await this.saveState();
        this.broadcastSync();
        ws.send(JSON.stringify({ type: 'voice_peers', peers: this.getVoicePeers() }));
        return;
      }
    }

    // Prune any stale disconnected spectators (and disconnected players while in lobby)
    if (this.state.status === 'lobby') {
      this.state.players = this.state.players.filter((p) => p.connected);
    } else {
      this.state.players = this.state.players.filter((p) => !p.isSpectator || p.connected);
    }

    // Check if this account (or legacy same-name seated player) already holds a seat
    const sameAccountPlayer = this.state.players.find(
      (p) =>
        !p.isSpectator &&
        ((p.userId && p.userId === authUserId) ||
          (!p.userId && p.name.trim().toLowerCase() === cleanName.toLowerCase()))
    );

    if (sameAccountPlayer) {
      if (joinMode === 'takeover') {
        // Rotate session token so the old device cannot reconnect to this seat
        const takenOverToken = `tok-${Math.random().toString(36).substring(2)}-${Date.now().toString(36)}`;
        sameAccountPlayer.sessionToken = takenOverToken;
        sameAccountPlayer.connected = true;
        sameAccountPlayer.userId = authUserId;
        sameAccountPlayer.name = cleanName;
        sameAccountPlayer.avatarEmoji = authAvatar;

        // Disconnect previous device(s) cleanly without removing/marking seat offline
        const notice: ServerMessage = {
          type: 'session_taken_over',
          message: `Your session as "${sameAccountPlayer.name}" was taken over on another device.`,
        };
        const rawNotice = JSON.stringify(notice);
        for (const sock of this.ctx.getWebSockets()) {
          if (sock === ws) continue;
          const att = this.getAttachment(sock);
          if (att?.playerId === sameAccountPlayer.id) {
            try {
              sock.send(rawNotice);
            } catch { }
            this.setAttachment(sock, {
              playerId: '',
              sessionToken: '',
              voiceJoined: false,
              voiceMuted: false,
            });
            try {
              sock.close(4001, 'Taken over from another device');
            } catch { }
          }
        }

        this.setAttachment(ws, {
          ...baseAtt,
          playerId: sameAccountPlayer.id,
          sessionToken: takenOverToken,
        });

        this.ensureHostAssigned();

        ws.send(
          JSON.stringify({
            type: 'joined',
            playerId: sameAccountPlayer.id,
            sessionToken: takenOverToken,
            roomCode: this.state.roomCode,
          })
        );

        this.addLog(`${sameAccountPlayer.name} took over their seat from another device.`, 'system');
        await this.saveState();
        this.broadcastSync();
        this.broadcastVoicePeers();
        return;
      }

      if (!asSpectator && joinMode !== 'spectate') {
        // Ask the joining user whether to take over the existing seat or spectate
        const conflictMsg: ServerMessage = {
          type: 'name_conflict',
          playerName: sameAccountPlayer.name,
          existingPlayerId: sameAccountPlayer.id,
          isExistingConnected: sameAccountPlayer.connected,
        };
        ws.send(JSON.stringify(conflictMsg));
        return;
      }
    }

    // New player or spectator joining
    const isGameInProgress = this.state.status !== 'lobby';
    const nonSpectatorCount = this.state.players.filter((p) => !p.isSpectator).length;
    const shouldBeSpectator =
      Boolean(asSpectator) ||
      joinMode === 'spectate' ||
      isGameInProgress ||
      nonSpectatorCount >= this.state.settings.maxPlayers;

    const newPlayerId = `p-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const newSessionToken = `tok-${Math.random().toString(36).substring(2)}-${Date.now().toString(36)}`;

    // Check if there is already any connected host in the room
    const hasConnectedHost = this.state.players.some((p) => p.isHost && p.connected);
    const shouldBeHost = !hasConnectedHost && !shouldBeSpectator;

    const newPlayer: PlayerInternal = {
      id: newPlayerId,
      userId: authUserId,
      name: cleanName,
      avatarEmoji: authAvatar,
      isHost: shouldBeHost,
      connected: true,
      isSpectator: shouldBeSpectator,
      cardCount: 0,
      score: 0,
      roundScores: [],
      isEliminated: false,
      sessionToken: newSessionToken,
    };

    if (shouldBeHost) {
      // Demote any offline hosts
      for (const p of this.state.players) {
        p.isHost = false;
      }
    }

    this.state.players.push(newPlayer);
    this.ensureHostAssigned();

    this.setAttachment(ws, {
      ...baseAtt,
      playerId: newPlayerId,
      sessionToken: newSessionToken,
    });

    ws.send(
      JSON.stringify({
        type: 'joined',
        playerId: newPlayerId,
        sessionToken: newSessionToken,
        roomCode: this.state.roomCode,
      })
    );

    const roleDesc = shouldBeSpectator ? 'as a spectator' : 'to the game';
    this.addLog(`${newPlayer.name} joined ${roleDesc}.`, 'system');

    // Auto suggest multi-deck if players > 5
    if (
      !shouldBeSpectator &&
      this.state.players.filter((p) => !p.isSpectator).length > 5 &&
      this.state.settings.deckMode === 'single'
    ) {
      this.state.settings.deckMode = 'double';
      this.addLog('Settings auto-updated to Multi-deck (104 cards) for >5 players.', 'system');
    }

    await this.saveState();
    this.broadcastSync();
    ws.send(JSON.stringify({ type: 'voice_peers', peers: this.getVoicePeers() }));
  }

  private async handleUpdateSettings(
    ws: WebSocket,
    player: PlayerInternal,
    newSettings: Partial<GameSettings>
  ): Promise<void> {
    // Allow any seated player to toggle/update Turn Timer mid-match without unlocking other rules
    if (this.state.status !== 'lobby') {
      const keys = Object.keys(newSettings);
      const isTimerOnly = keys.length === 1 && keys[0] === 'turnTimerSeconds';
      if (!isTimerOnly) {
        this.sendError(ws, 'Only the Turn Timer can be changed during a match.');
        return;
      }
      if (player.isSpectator) {
        this.sendError(ws, 'Spectators cannot change the turn timer.');
        return;
      }

      const raw = Number(newSettings.turnTimerSeconds);
      const allowedTimers = [0, 15, 30, 45, 60];
      if (!allowedTimers.includes(raw)) {
        this.sendError(ws, 'Invalid turn timer value.');
        return;
      }

      this.state.settings.turnTimerSeconds = raw;
      if (this.state.status === 'playing') {
        this.setTurnTimer();
        this.state.actionSeq++;
      }

      const msgText =
        raw > 0
          ? `⏱️ ${player.name} turned Turn Timer ON (${raw}s).`
          : `⏱️ ${player.name} turned Turn Timer OFF.`;
      this.addLog(msgText, 'system');
      await this.saveState();
      this.broadcastSync();
      this.broadcastMessage({
        type: 'toast',
        message:
          raw > 0
            ? `${player.name} set Turn Timer to ${raw}s`
            : `${player.name} turned Turn Timer OFF`,
        variant: 'info',
      });
      return;
    }

    // Auto-promote player to host if no active host exists
    if (!player.isHost) {
      const hasOtherConnectedHost = this.state.players.some(
        (p) => p.isHost && p.connected && p.id !== player.id
      );
      if (!hasOtherConnectedHost) {
        player.isHost = true;
      }
    }

    this.state.settings = {
      ...this.state.settings,
      ...newSettings,
    };

    this.addLog(`${player.name} updated game settings.`, 'system');
    await this.saveState();
    this.broadcastSync();
  }

  private async handleAddBot(ws: WebSocket, player: PlayerInternal): Promise<void> {
    if (!player.isHost) {
      this.sendError(ws, 'Only the host can add bot players.');
      return;
    }
    if (this.state.status !== 'lobby') {
      this.sendError(ws, 'Bots can only be added in the lobby.');
      return;
    }

    const seatedCount = this.state.players.filter((p) => !p.isSpectator).length;
    if (seatedCount >= this.state.settings.maxPlayers) {
      this.sendError(ws, `Room is full (${this.state.settings.maxPlayers} max players).`);
      return;
    }

    const usedNames = new Set(this.state.players.map((p) => p.name.toLowerCase()));
    let botName = BOT_NAMES.find((n) => !usedNames.has(n.toLowerCase()));
    if (!botName) {
      let num = 1;
      while (usedNames.has(`bot ${num}`)) num++;
      botName = `Bot ${num}`;
    }

    const botId = `bot-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const botPlayer: PlayerInternal = {
      id: botId,
      name: botName,
      avatarEmoji: '🤖',
      isBot: true,
      isHost: false,
      connected: true,
      isSpectator: false,
      cardCount: 0,
      score: 0,
      roundScores: [],
      isEliminated: false,
      allowSpectate: false, // Bots can never be spectated
      sessionToken: `bot-tok-${botId}`,
    };

    this.state.players.push(botPlayer);
    this.addLog(`🤖 ${botPlayer.name} (Bot) joined the lobby.`, 'system');

    if (
      this.state.players.filter((p) => !p.isSpectator).length > 5 &&
      this.state.settings.deckMode === 'single'
    ) {
      this.state.settings.deckMode = 'double';
      this.addLog('Settings auto-updated to Multi-deck (104 cards) for >5 players.', 'system');
    }

    await this.saveState();
    this.broadcastSync();
  }

  private async handleKickPlayer(
    ws: WebSocket,
    player: PlayerInternal,
    targetPlayerId: string
  ): Promise<void> {
    if (!player.isHost) {
      this.sendError(ws, 'Only the host can remove players.');
      return;
    }
    if (targetPlayerId === player.id) {
      this.sendError(ws, 'Host cannot remove themselves.');
      return;
    }

    const targetIdx = this.state.players.findIndex((p) => p.id === targetPlayerId);
    if (targetIdx === -1) {
      this.sendError(ws, 'Player not found in room.');
      return;
    }

    const kicked = this.state.players[targetIdx];
    const wasSeatedActive = !kicked.isSpectator && !kicked.isEliminated;
    const wasPlaying = this.state.status === 'playing';
    const wasTheirTurn = wasPlaying && this.state.currentTurnPlayerId === targetPlayerId;

    // Determine next turn / dealer BEFORE removing the player from the list
    let nextTurnId: string | null = this.state.currentTurnPlayerId;
    if (wasTheirTurn) {
      nextTurnId = getNextTurnPlayerId(this.state.players, targetPlayerId);
    }
    if (this.state.dealerPlayerId === targetPlayerId) {
      const nextDealer = getNextTurnPlayerId(this.state.players, targetPlayerId);
      this.state.dealerPlayerId = nextDealer !== targetPlayerId ? nextDealer : null;
    }

    // Clear anyone currently spectating the removed player
    const clearedWatchers = new Set<string>();
    for (const p of this.state.players) {
      if (p.spectatingPlayerId === targetPlayerId) {
        p.spectatingPlayerId = null;
        clearedWatchers.add(p.id);
      }
    }

    // Return removed player's hand cards back to stock during an active round
    const kickedHand = this.state.hands[targetPlayerId];
    if (wasPlaying && Array.isArray(kickedHand) && kickedHand.length > 0) {
      this.state.stock = shuffleDeck([...this.state.stock, ...kickedHand]);
    }

    // Remove the player and their hand
    this.state.players.splice(targetIdx, 1);
    delete this.state.hands[targetPlayerId];
    this.lastMessageTimestampByPlayer.delete(targetPlayerId);

    this.addLog(
      `${kicked.name}${kicked.isSpectator ? ' (spectator)' : ''} was removed by the host.`,
      'system'
    );

    // Check remaining active players when removing someone during an active game or round end
    const remainingActive = this.state.players.filter((p) => !p.isSpectator && !p.isEliminated);
    const someoneCanRejoin = Boolean(
      this.state.settings.allowRejoin &&
        !this.state.settings.singleRoundMode &&
        this.state.status === 'round_end' &&
        this.state.players.some((p) => p.isEliminated && !p.isSpectator && !p.hasRejoined)
    );

    if (
      wasSeatedActive &&
      (this.state.status === 'playing' || this.state.status === 'round_end') &&
      remainingActive.length < 2 &&
      !someoneCanRejoin
    ) {
      this.state.status = 'game_over';
      this.state.gameWinnerId = remainingActive[0]?.id || null;
      this.state.currentTurnPlayerId = null;
      this.state.turnPhase = 'action';
      this.state.turnStartTime = null;
      this.state.turnExpiresAt = null;
      this.state.availablePickupCards = null;
      if (remainingActive[0]) {
        this.addLog(
          `🏆 ${remainingActive[0].name} wins the game as the last remaining player!`,
          'system'
        );
      } else {
        this.addLog('Game ended — not enough players remaining.', 'system');
      }
    } else if (wasTheirTurn) {
      // Advance cleanly to the next active player's action phase
      const validNext =
        nextTurnId && remainingActive.some((p) => p.id === nextTurnId)
          ? nextTurnId
          : remainingActive[0]?.id || null;
      this.state.currentTurnPlayerId = validNext;
      this.state.turnPhase = 'action';
      this.state.availablePickupCards = null;
      this.state.actionSeq++;
      this.setTurnTimer();
      const nextPlayer = remainingActive.find((p) => p.id === validNext);
      if (nextPlayer) {
        this.addLog(`Turn passed to ${nextPlayer.name}.`, 'system');
      }
    }

    // Notify cleared spectators that they can pick another player
    if (clearedWatchers.size > 0) {
      const watchNotice: ServerMessage = {
        type: 'toast',
        message: `${kicked.name} was removed. You can choose another player to watch.`,
        variant: 'info',
      };
      const rawWatchNotice = JSON.stringify(watchNotice);
      for (const socket of this.ctx.getWebSockets()) {
        const att = this.getAttachment(socket);
        if (att && clearedWatchers.has(att.playerId)) {
          try {
            socket.send(rawWatchNotice);
          } catch { }
        }
      }
    }

    // Record match result in D1 if removing this player ended the match
    if (this.state.status === 'game_over') {
      await this.recordMatchToDb('forfeit');
    }

    // Clear the kicked player's socket attachment (prevents double-logging & drops them from voice),
    // send a dedicated `kicked` message (prevents auto-reconnect), and close the socket.
    const kickedNotice: ServerMessage = {
      type: 'kicked',
      message: 'You were removed from the room by the host.',
    };
    const rawKickedNotice = JSON.stringify(kickedNotice);
    for (const socket of this.ctx.getWebSockets()) {
      const att = this.getAttachment(socket);
      if (att?.playerId === targetPlayerId) {
        try {
          socket.send(rawKickedNotice);
        } catch { }
        this.setAttachment(socket, {
          playerId: '',
          sessionToken: '',
          voiceJoined: false,
          voiceMuted: false,
        });
        try {
          socket.close(4002, 'Kicked by host');
        } catch { }
      }
    }

    await this.saveState();
    this.broadcastSync();
    this.broadcastVoicePeers();
  }

  private async handleStartGame(ws: WebSocket, player: PlayerInternal): Promise<void> {
    if (!player.isHost) {
      this.sendError(ws, 'Only the host can start the game.');
      return;
    }

    // Drop any disconnected lobby players so ghosts are never dealt into the game
    this.state.players = this.state.players.filter((p) => p.connected);

    const activePlayers = this.state.players.filter((p) => !p.isSpectator);
    if (activePlayers.length < 2) {
      this.sendError(ws, 'At least 2 connected players are required to start the game.');
      await this.saveState();
      this.broadcastSync();
      return;
    }

    // Reset scores & status
    for (const p of this.state.players) {
      p.score = 0;
      p.roundScores = [];
      p.isEliminated = false;
      p.hasRejoined = false;
      p.spectatingPlayerId = null;
    }
    this.state.roundNumber = 1;
    this.state.gameWinnerId = null;
    this.state.matchId = crypto.randomUUID();
    this.state.matchRecorded = false;
    this.state.hadBotInMatch = activePlayers.some((p) => Boolean(p.isBot));
    this.state.matchPlayerStats = {};

    // First dealer is host or first active player
    this.state.dealerPlayerId = activePlayers[0].id;

    await this.startRound();
  }

  private async handleNextRound(ws: WebSocket, player: PlayerInternal): Promise<void> {
    if (!player.isHost) {
      this.sendError(ws, 'Only the host can start the next round.');
      return;
    }
    if (this.state.status !== 'round_end') {
      this.sendError(ws, 'Game is not waiting for next round.');
      return;
    }

    this.state.roundNumber++;

    // Rotate dealer clockwise
    const active = this.state.players.filter((p) => !p.isSpectator && !p.isEliminated);
    if (active.length > 0) {
      this.state.dealerPlayerId = getNextTurnPlayerId(active, this.state.dealerPlayerId || active[0].id);
    }

    await this.startRound();
  }

  private async handleRestartGame(ws: WebSocket, player: PlayerInternal): Promise<void> {
    if (!player.isHost) {
      this.sendError(ws, 'Only the host can restart the game.');
      return;
    }

    this.state.status = 'lobby';
    this.state.roundNumber = 1;
    this.state.gameWinnerId = null;
    this.state.matchId = undefined;
    this.state.matchRecorded = false;
    this.state.hadBotInMatch = false;
    this.state.matchPlayerStats = {};
    this.state.roundResults = null;
    this.state.hands = {};
    this.state.stock = [];
    this.state.discardPile = [];
    this.state.cutJoker = null;
    this.state.lastDiscard = null;
    this.state.lastAction = null;
    this.state.currentTurnPlayerId = null;
    this.state.turnPhase = 'action';
    this.state.turnExpiresAt = null;

    // Drop any players/spectators who disconnected before returning to lobby
    this.state.players = this.state.players.filter((p) => p.connected);
    for (const p of this.state.players) {
      p.score = 0;
      p.roundScores = [];
      p.isEliminated = false;
      p.hasRejoined = false;
      p.spectatingPlayerId = null;
    }
    this.ensureHostAssigned();

    this.addLog('Game restarted by host. Back in lobby.', 'system');
    await this.saveState();
    this.broadcastSync();
  }

  private async startRound(): Promise<void> {
    const activePlayers = this.state.players.filter(
      (p) => !p.isSpectator && !p.isEliminated
    );
    if (activePlayers.length < 2) {
      // Game over, crown winner
      this.state.status = 'game_over';
      this.state.gameWinnerId = activePlayers[0]?.id || null;
      await this.saveState();
      this.broadcastSync();
      return;
    }

    // Build and shuffle deck
    const deck = createDeck(this.state.settings.deckMode, this.state.settings.printedJokers);
    const shuffled = shuffleDeck(deck);

    // Deal 5 cards each
    const { hands, stock, discardPile } = dealCards(
      shuffled,
      activePlayers.map((p) => p.id),
      5
    );

    this.state.hands = hands;
    this.state.stock = stock;
    this.state.discardPile = discardPile;
    this.state.lastDiscard = discardPile.length > 0
      ? { playerId: 'system', playerName: 'Deck', cards: [discardPile[0]] }
      : null;

    // External cut joker: pick a random card from stock as the wildcard
    if (this.state.settings.externalJokers) {
      // Find a standard (non-printed joker) card if possible
      let cutIndex = this.state.stock.findIndex((c) => !c.isJoker && c.rank !== 'JOKER');
      if (cutIndex === -1 && this.state.stock.length > 0) {
        cutIndex = 0;
      }
      if (cutIndex !== -1) {
        const [cutCard] = this.state.stock.splice(cutIndex, 1);
        this.state.cutJoker = cutCard;
        const suitSymbol = cutCard.suit === 'H' ? '♥' : cutCard.suit === 'D' ? '♦' : cutCard.suit === 'C' ? '♣' : '♠';
        this.addLog(
          `🃏 EXTERNAL JOKER: [${cutCard.rank}${suitSymbol}] — All ${cutCard.rank}'s count as 0 PTS and match any discard level!`,
          'system'
        );
      } else {
        this.state.cutJoker = null;
      }
    } else {
      this.state.cutJoker = null;
    }

    this.state.roundResults = null;
    this.state.status = 'playing';
    this.state.lastAction = {
      playerId: 'system',
      playerName: 'Deck',
      type: 'round_start',
      timestamp: Date.now(),
    };

    // Reset spectating choice every new round (1 player per round limit)
    for (const p of this.state.players) {
      p.spectatingPlayerId = null;
    }

    // First turn goes to player immediately after the dealer
    const firstTurnId = getNextTurnPlayerId(
      activePlayers,
      this.state.dealerPlayerId || activePlayers[0].id
    );
    this.state.currentTurnPlayerId = firstTurnId;
    this.state.turnPhase = 'action';
    this.setTurnTimer();

    const turnPlayer = this.state.players.find((p) => p.id === firstTurnId);
    this.addLog(
      `Round ${this.state.roundNumber} started! ${turnPlayer?.name || 'Player'}'s turn.`,
      'system'
    );

    await this.saveState();
    this.broadcastSync();
  }

  private setTurnTimer(): void {
    if (this.state.settings.turnTimerSeconds > 0) {
      const expiresAt = Date.now() + this.state.settings.turnTimerSeconds * 1000;
      this.state.turnStartTime = Date.now();
      this.state.turnExpiresAt = expiresAt;
    } else {
      this.state.turnStartTime = null;
      this.state.turnExpiresAt = null;
    }
    this.scheduleBotTurnIfNeeded();
  }

  private isCurrentTurnBot(): boolean {
    if (this.state.status !== 'playing' || !this.state.currentTurnPlayerId) return false;
    const p = this.state.players.find((pl) => pl.id === this.state.currentTurnPlayerId);
    return Boolean(p && p.isBot && !p.isEliminated && !p.isSpectator);
  }

  private scheduleBotTurnIfNeeded(): void {
    const hasConnectedHuman = this.state.players.some(
      (p) => !p.isBot && !p.isSpectator && p.connected
    );
    if (this.isCurrentTurnBot() && hasConnectedHuman) {
      this.state.botMoveAt = Date.now() + BOT_THINK_MS;
    } else {
      this.state.botMoveAt = null;
    }
  }

  private async executeBotMove(): Promise<void> {
    if (this.state.status !== 'playing' || !this.state.currentTurnPlayerId) return;
    const bot = this.state.players.find((p) => p.id === this.state.currentTurnPlayerId);
    if (!bot || !bot.isBot || bot.isEliminated || bot.isSpectator) {
      this.state.botMoveAt = null;
      return;
    }

    const hasConnectedHuman = this.state.players.some(
      (p) => !p.isBot && !p.isSpectator && p.connected
    );
    if (!hasConnectedHuman) {
      this.state.botMoveAt = null;
      return;
    }

    this.state.botMoveAt = null;
    const hand = this.state.hands[bot.id] || [];
    const handTotal = calculateHandTotal(hand, this.state.settings, this.state.cutJoker);
    const showLimit = this.state.settings.showLimit;
    const canBotShow = showLimit <= 0 || handTotal <= showLimit;

    // 1. Smart SHOW check: call Show when hand is very low (avoid reckless wrong shows)
    const shouldCallShow =
      canBotShow &&
      (handTotal <= 4 || (handTotal <= 7 && this.state.roundNumber >= 2 && Math.random() < 0.7));

    if (shouldCallShow) {
      await this.resolveShowForPlayer(bot, handTotal);
      return;
    }

    if (hand.length === 0) {
      const nextPlayerId = getNextTurnPlayerId(this.state.players, bot.id);
      this.state.currentTurnPlayerId = nextPlayerId;
      this.state.turnPhase = 'action';
      this.state.actionSeq++;
      this.setTurnTimer();
      await this.saveState();
      this.broadcastSync();
      return;
    }

    // 2. Group hand cards by rank to leverage multi-card discards and level matches
    const topCardBefore =
      this.state.discardPile.length > 0
        ? this.state.discardPile[this.state.discardPile.length - 1]
        : null;
    const isTopJoker =
      topCardBefore !== null && isCardJoker(topCardBefore, this.state.settings, this.state.cutJoker);

    const groups = new Map<string, { cards: Card[]; totalVal: number; isJoker: boolean; isMatch: boolean }>();
    for (const card of hand) {
      const isJ = isCardJoker(card, this.state.settings, this.state.cutJoker);
      const val = getCardValue(card, this.state.settings, this.state.cutJoker);
      const existing = groups.get(card.rank) || {
        cards: [],
        totalVal: 0,
        isJoker: isJ,
        isMatch: topCardBefore !== null && (card.rank === topCardBefore.rank || isJ || isTopJoker),
      };
      existing.cards.push(card);
      existing.totalVal += val;
      groups.set(card.rank, existing);
    }

    // Prefer non-joker groups (unless entire hand is jokers)
    const nonJokerGroups = Array.from(groups.values()).filter((g) => !g.isJoker);
    const pool = nonJokerGroups.length > 0 ? nonJokerGroups : Array.from(groups.values());

    // Rank score: total points shed + bonus for matching top discard (free no-draw turn!)
    pool.sort((a, b) => {
      const scoreA = a.totalVal + (a.isMatch ? 4 : 0) + (a.cards.length > 1 ? 1.5 : 0);
      const scoreB = b.totalVal + (b.isMatch ? 4 : 0) + (b.cards.length > 1 ? 1.5 : 0);
      return scoreB - scoreA;
    });

    const chosenGroup = pool[0];
    const discarded = chosenGroup.cards;
    const discardedIds = new Set(discarded.map((c) => c.id));
    const cardNames = discarded.map((c) => `${c.rank}${c.suit === 'JOKER' ? '★' : c.suit}`).join(' ');

    // Remove discarded cards from hand & add to discard pile
    const remainingHand = hand.filter((c) => !discardedIds.has(c.id));
    this.state.hands[bot.id] = remainingHand;
    this.state.discardPile.push(...discarded);
    this.state.lastDiscard = {
      playerId: bot.id,
      playerName: bot.name,
      cards: discarded,
    };

    const isDiscardJoker = isCardJoker(discarded[0], this.state.settings, this.state.cutJoker);
    const isLevelMatch =
      topCardBefore !== null &&
      (discarded[0].rank === topCardBefore.rank || isDiscardJoker || isTopJoker);

    if (isLevelMatch) {
      this.state.availablePickupCards = null;
      this.state.lastAction = {
        playerId: bot.id,
        playerName: bot.name,
        type: 'match_discard',
        discardedCards: discarded,
        timestamp: Date.now(),
      };
      this.addLog(`🤖 ${bot.name} matched [${cardNames}] — no draw!`);
    } else {
      // Decide smart draw source: take topCardBefore if joker, <= 3 pts, or pairs with hand & <= 7 pts
      let takeDiscard = false;
      if (topCardBefore) {
        const topVal = getCardValue(topCardBefore, this.state.settings, this.state.cutJoker);
        const topIsJoker = isCardJoker(topCardBefore, this.state.settings, this.state.cutJoker);
        const pairsWithHand = remainingHand.some((c) => c.rank === topCardBefore.rank);
        if (topIsJoker || topVal <= 3 || (pairsWithHand && topVal <= 7)) {
          takeDiscard = true;
        }
      }

      if (takeDiscard && topCardBefore) {
        const idx = this.state.discardPile.findIndex((c) => c.id === topCardBefore.id);
        if (idx !== -1) {
          this.state.discardPile.splice(idx, 1);
        }
        this.state.hands[bot.id].push(topCardBefore);
        this.state.lastAction = {
          playerId: bot.id,
          playerName: bot.name,
          type: 'draw_discard',
          discardedCards: discarded,
          drawSource: 'discard',
          pickedCard: topCardBefore,
          timestamp: Date.now(),
        };
        const pName = `${topCardBefore.rank}${topCardBefore.suit === 'JOKER' ? '★' : topCardBefore.suit}`;
        this.addLog(`🤖 ${bot.name} discarded [${cardNames}] & picked ${pName}.`);
      } else {
        const reshuffleResult = reshuffleStockIfNeeded(this.state.stock, this.state.discardPile);
        if (reshuffleResult.reshuffled) {
          this.state.stock = reshuffleResult.stock;
          this.state.discardPile = reshuffleResult.discardPile;
          this.addLog('Stock exhausted! Reshuffled discard pile into new stock.', 'system');
        }
        const drawn = this.state.stock.pop();
        if (drawn) {
          this.state.hands[bot.id].push(drawn);
        }
        this.state.lastAction = {
          playerId: bot.id,
          playerName: bot.name,
          type: 'draw_stock',
          discardedCards: discarded,
          drawSource: 'stock',
          timestamp: Date.now(),
        };
        this.addLog(`🤖 ${bot.name} discarded [${cardNames}] & drew from stock.`);
      }
      this.state.availablePickupCards = null;
    }

    const nextPlayerId = getNextTurnPlayerId(this.state.players, bot.id);
    this.state.currentTurnPlayerId = nextPlayerId;
    this.state.turnPhase = 'action';
    this.state.actionSeq++;
    this.setTurnTimer();

    await this.saveState();
    this.broadcastSync();
  }

  private async handleDiscard(
    ws: WebSocket,
    player: PlayerInternal,
    cardIds: string[],
    seq: number
  ): Promise<void> {
    if (this.state.status !== 'playing') {
      this.sendError(ws, 'Game is not currently active.');
      return;
    }
    if (this.state.currentTurnPlayerId !== player.id) {
      this.sendError(ws, 'Not your turn.');
      return;
    }
    if (this.state.turnPhase !== 'action') {
      this.sendError(ws, 'You have already discarded. Pick a card to complete your turn.');
      return;
    }

    const hand = this.state.hands[player.id] || [];
    const validation = validateDiscard(hand, cardIds);
    if (!validation.valid || !validation.cards) {
      this.sendError(ws, validation.error || 'Invalid discard.');
      return;
    }

    const discarded = validation.cards;
    const discardedIds = new Set(discarded.map((c) => c.id));

    // Card on top of the discard pile BEFORE this discard is added
    const topCardBefore =
      this.state.discardPile.length > 0
        ? this.state.discardPile[this.state.discardPile.length - 1]
        : null;

    // Remove cards from player's hand
    this.state.hands[player.id] = hand.filter((c) => !discardedIds.has(c.id));

    // Add cards to discard pile
    this.state.discardPile.push(...discarded);
    this.state.lastDiscard = {
      playerId: player.id,
      playerName: player.name,
      cards: discarded,
    };

    // Check if the discarded card matches the same level of the discard pile
    // Supports external cut jokers & printed jokers matching any level
    const isDiscardJoker = isCardJoker(discarded[0], this.state.settings, this.state.cutJoker);
    const isTopJoker = topCardBefore !== null && isCardJoker(topCardBefore, this.state.settings, this.state.cutJoker);
    const isRankMatch = topCardBefore !== null && discarded[0].rank === topCardBefore.rank;
    const isLevelMatch = isRankMatch || isDiscardJoker || isTopJoker;
    const cardNames = discarded.map((c) => `${c.rank}${c.suit === 'JOKER' ? '★' : c.suit}`).join(' ');

    if (isLevelMatch) {
      // LEVEL MATCH: Player need NOT pick any card! Turn is complete!
      this.state.availablePickupCards = null;
      this.state.lastAction = {
        playerId: player.id,
        playerName: player.name,
        type: 'match_discard',
        discardedCards: discarded,
        timestamp: Date.now(),
      };
      const matchReason = isDiscardJoker
        ? 'with Joker (Wild Level Match)'
        : isTopJoker
          ? 'on Joker (Wild Level Match)'
          : `matching rank ${topCardBefore?.rank}`;

      this.addLog(
        `⚡ SAME LEVEL MATCH! ${player.name} discarded [${cardNames}] ${matchReason} — No card picked! Turn complete.`
      );

      // Turn is complete: advance to next player
      const nextPlayerId = getNextTurnPlayerId(this.state.players, player.id);
      this.state.currentTurnPlayerId = nextPlayerId;
      this.state.turnPhase = 'action';
      this.state.actionSeq++;
      this.setTurnTimer();
    } else {
      // DOES NOT MATCH: Player MUST pick 1 card!
      // They can pick from stock OR pick the card that was on top before their discard
      this.state.availablePickupCards = topCardBefore ? [topCardBefore] : null;
      this.state.lastAction = {
        playerId: player.id,
        playerName: player.name,
        type: 'discard',
        discardedCards: discarded,
        timestamp: Date.now(),
      };
      this.state.turnPhase = 'draw';
      this.state.actionSeq++;
      this.addLog(
        `${player.name} discarded [${cardNames}] (rank ${discarded[0].rank} != ${topCardBefore?.rank || 'deck'}). Must pick 1 card from Stock or Discard deck.`
      );
    }

    await this.saveState();
    this.broadcastSync();
  }

  private async handleDraw(
    ws: WebSocket,
    player: PlayerInternal,
    source: 'stock' | 'discard',
    discardCardId: string | undefined,
    seq: number
  ): Promise<void> {
    if (this.state.status !== 'playing') {
      this.sendError(ws, 'Game is not active.');
      return;
    }
    if (this.state.currentTurnPlayerId !== player.id) {
      this.sendError(ws, 'Not your turn.');
      return;
    }
    if (this.state.turnPhase !== 'draw') {
      this.sendError(ws, 'You must discard before picking a card.');
      return;
    }

    // Check stock reshuffling if stock is chosen
    if (source === 'stock') {
      const reshuffleResult = reshuffleStockIfNeeded(
        this.state.stock,
        this.state.discardPile
      );
      if (reshuffleResult.reshuffled) {
        this.state.stock = reshuffleResult.stock;
        this.state.discardPile = reshuffleResult.discardPile;
        this.addLog('Stock exhausted! Reshuffled discard pile into new stock.', 'system');
      }
    }

    const availableCards = this.state.availablePickupCards || [];
    const validation = validateDraw(
      source,
      discardCardId,
      this.state.stock.length,
      availableCards
    );

    if (!validation.valid) {
      this.sendError(ws, validation.error || 'Invalid draw.');
      return;
    }

    let drawnCard: Card | undefined;
    const turnDiscardedCards =
      this.state.lastDiscard?.playerId === player.id ? this.state.lastDiscard.cards : undefined;

    if (source === 'stock') {
      drawnCard = this.state.stock.pop();
      if (!drawnCard) {
        this.sendError(ws, 'No cards left in stock.');
        return;
      }
      this.state.lastAction = {
        playerId: player.id,
        playerName: player.name,
        type: 'draw_stock',
        discardedCards: turnDiscardedCards,
        drawSource: 'stock',
        timestamp: Date.now(),
      };
      this.addLog(`${player.name} drew a new card from stock.`);
    } else {
      // Drawn from available discard card
      const chosen =
        (discardCardId && availableCards.find((c) => c.id === discardCardId)) ||
        validation.chosenCard ||
        availableCards[0];

      if (!chosen) {
        this.sendError(ws, 'No card available to pick from discard deck.');
        return;
      }

      // Remove chosen card from this.state.discardPile
      const idx = this.state.discardPile.findIndex((c) => c.id === chosen.id);
      if (idx !== -1) {
        this.state.discardPile.splice(idx, 1);
      }
      drawnCard = chosen;
      this.state.lastAction = {
        playerId: player.id,
        playerName: player.name,
        type: 'draw_discard',
        discardedCards: turnDiscardedCards,
        drawSource: 'discard',
        pickedCard: chosen,
        timestamp: Date.now(),
      };
      this.addLog(
        `${player.name} picked ${chosen.rank}${chosen.suit === 'JOKER' ? '★' : chosen.suit} from the discard deck.`
      );
    }

    // Add drawn card to hand
    if (!this.state.hands[player.id]) {
      this.state.hands[player.id] = [];
    }
    this.state.hands[player.id].push(drawnCard);

    // Turn is complete: clear availablePickupCards and advance to next player
    this.state.availablePickupCards = null;
    const nextPlayerId = getNextTurnPlayerId(this.state.players, player.id);
    this.state.currentTurnPlayerId = nextPlayerId;
    this.state.turnPhase = 'action';
    this.state.actionSeq++;
    this.setTurnTimer();

    await this.saveState();
    this.broadcastSync();
  }

  private async handleShow(ws: WebSocket, player: PlayerInternal, seq: number): Promise<void> {
    if (this.state.status !== 'playing') {
      this.sendError(ws, 'Game is not active.');
      return;
    }
    if (this.state.currentTurnPlayerId !== player.id) {
      this.sendError(ws, 'Not your turn to call Show.');
      return;
    }

    const hand = this.state.hands[player.id] || [];
    const validation = validateShow(hand, this.state.settings, this.state.turnPhase, this.state.cutJoker);
    if (!validation.valid) {
      this.sendError(ws, validation.error || 'Cannot call Show.');
      return;
    }

    await this.resolveShowForPlayer(player, validation.handTotal ?? 0);
  }

  private async resolveShowForPlayer(player: PlayerInternal, handTotal: number): Promise<void> {
    // Resolve show
    const playersForScoring = this.state.players
      .filter((p) => !p.isSpectator)
      .map((p) => ({
        id: p.id,
        name: p.name,
        hand: this.state.hands[p.id] || [],
        currentScore: p.score,
        isEliminated: p.isEliminated,
      }));

    const result = resolveShow(
      player.id,
      playersForScoring,
      this.state.settings,
      this.state.roundNumber,
      this.state.cutJoker
    );

    // Update player scores & per-match stats tracker
    if (!this.state.matchPlayerStats) {
      this.state.matchPlayerStats = {};
    }
    for (const pr of result.playerResults) {
      const match = this.state.players.find((p) => p.id === pr.playerId);
      if (match) {
        match.score = pr.totalScore;
        match.roundScores.push(pr.roundScore);
        if (pr.isEliminated) {
          match.isEliminated = true;
        }
        const tracker = this.state.matchPlayerStats[match.id] || {
          roundsWon: 0,
          showsCalled: 0,
          successfulShows: 0,
          wrongShows: 0,
          lowestRoundScore: null,
        };
        if (pr.isWinner) tracker.roundsWon += 1;
        if (pr.isCaller) {
          tracker.showsCalled += 1;
          if (result.isSuccessfulShow) {
            tracker.successfulShows += 1;
          } else {
            tracker.wrongShows += 1;
          }
        }
        if (tracker.lowestRoundScore === null || pr.handTotal < tracker.lowestRoundScore) {
          tracker.lowestRoundScore = pr.handTotal;
        }
        this.state.matchPlayerStats[match.id] = tracker;
      }
    }

    this.state.roundResults = result;
    this.state.turnExpiresAt = null;
    this.state.botMoveAt = null;

    if (result.isSuccessfulShow) {
      this.addLog(
        `🏆 ${player.name} called SHOW with hand total ${result.lowestTotal} and WON the round (0 pts)!`,
        'show'
      );
    } else {
      this.addLog(
        `💥 WRONG SHOW! ${player.name} called with total ${handTotal} but was beaten or tied! Added +${this.state.settings.wrongShowPenalty} penalty.`,
        'show'
      );
    }

    const canSomeoneRejoinToContinue =
      this.state.settings.allowRejoin &&
      !this.state.settings.singleRoundMode &&
      result.eliminatedPlayerIds.some((id) => {
        const p = this.state.players.find((pl) => pl.id === id);
        return Boolean(p && !p.isBot && !p.hasRejoined);
      });

    if (result.gameWinnerId && !canSomeoneRejoinToContinue) {
      this.state.status = 'game_over';
      this.state.gameWinnerId = result.gameWinnerId;
      const gameWinner = this.state.players.find((p) => p.id === result.gameWinnerId);
      this.addLog(`👑 GAME OVER! ${gameWinner?.name || 'Player'} wins the match!`, 'system');
      await this.recordMatchToDb('normal');
    } else {
      if (canSomeoneRejoinToContinue && result.gameWinnerId) {
        result.gameWinnerId = null;
        this.addLog(
          'Eliminated player(s) have 1 rejoin available before the game ends!',
          'system'
        );
      }
      this.state.status = 'round_end';
      this.state.gameWinnerId = null;
    }

    this.state.actionSeq++;
    await this.saveState();
    this.broadcastSync();
  }

  private async handleRejoinGame(ws: WebSocket, player: PlayerInternal): Promise<void> {
    if (!this.state.settings.allowRejoin) {
      this.sendError(ws, 'Rejoin is disabled in this room.');
      return;
    }
    if (this.state.settings.singleRoundMode) {
      this.sendError(ws, 'Rejoin is not available in Single Round mode.');
      return;
    }
    if (this.state.status !== 'round_end') {
      this.sendError(ws, 'You can rejoin between rounds on the results screen.');
      return;
    }
    if (!player.isEliminated || player.isSpectator) {
      this.sendError(ws, 'Only eliminated players can rejoin.');
      return;
    }
    if (player.hasRejoined) {
      this.sendError(ws, 'You have already used your 1 allowed rejoin.');
      return;
    }

    const activePlayers = this.state.players.filter((p) => !p.isEliminated && !p.isSpectator);
    const highestRunningScore =
      activePlayers.length > 0
        ? Math.max(...activePlayers.map((p) => p.score))
        : 0;

    player.isEliminated = false;
    player.hasRejoined = true;
    player.score = highestRunningScore;
    player.spectatingPlayerId = null;

    this.addLog(
      `🔄 ${player.name} rejoined the game with ${highestRunningScore} pts (1/1 Rejoin used)!`,
      'system'
    );
    await this.saveState();
    this.broadcastSync();
  }

  private async handleQuickMatch(
    ws: WebSocket,
    player: PlayerInternal,
    cardIds: string[],
    seq: number
  ): Promise<void> {
    if (!this.state.settings.quickMatch) {
      this.sendError(ws, 'Quick match rule is disabled in this room.');
      return;
    }
    if (this.state.status !== 'playing') {
      this.sendError(ws, 'Game is not active.');
      return;
    }
    if (player.isEliminated || player.isSpectator) {
      this.sendError(ws, 'Spectators or eliminated players cannot discard.');
      return;
    }

    const topDiscard =
      this.state.discardPile.length > 0
        ? this.state.discardPile[this.state.discardPile.length - 1]
        : null;

    const hand = this.state.hands[player.id] || [];
    const validation = validateQuickMatchDiscard(
      hand,
      cardIds,
      topDiscard,
      this.state.settings,
      this.state.cutJoker
    );
    if (!validation.valid || !validation.cards) {
      this.sendError(ws, validation.error || 'Cannot quick match discard.');
      return;
    }

    const discarded = validation.cards;
    const discardedIds = new Set(discarded.map((c) => c.id));

    this.state.hands[player.id] = hand.filter((c) => !discardedIds.has(c.id));
    this.state.discardPile.push(...discarded);
    this.state.lastDiscard = {
      playerId: player.id,
      playerName: player.name,
      cards: discarded,
    };
    this.state.lastAction = {
      playerId: player.id,
      playerName: player.name,
      type: 'quick_match',
      discardedCards: discarded,
      timestamp: Date.now(),
    };

    const cardNames = discarded.map((c) => `${c.rank}${c.suit === 'JOKER' ? '★' : c.suit}`).join(' ');
    this.addLog(`⚡ QUICK MATCH! ${player.name} slapped [${cardNames}] out of turn!`);

    this.state.actionSeq++;
    await this.saveState();
    this.broadcastSync();
  }

  private async handleTurnTimeout(): Promise<void> {
    const currentTurnId = this.state.currentTurnPlayerId;
    if (!currentTurnId) return;

    const player = this.state.players.find((p) => p.id === currentTurnId);
    if (!player) return;

    const hand = this.state.hands[currentTurnId] || [];
    this.addLog(`⏱️ Turn timed out for ${player.name}. Auto-playing move.`, 'timer');

    if (this.state.turnPhase === 'action') {
      if (hand.length > 0) {
        // Discard highest value card
        const cardToDiscard = chooseAutoDiscard(hand, this.state.settings, this.state.cutJoker);
        const topCardBefore =
          this.state.discardPile.length > 0
            ? this.state.discardPile[this.state.discardPile.length - 1]
            : null;

        this.state.hands[currentTurnId] = hand.filter((c) => c.id !== cardToDiscard.id);
        this.state.discardPile.push(cardToDiscard);
        this.state.lastDiscard = {
          playerId: player.id,
          playerName: player.name,
          cards: [cardToDiscard],
        };

        const cardLabel = `${cardToDiscard.rank}${cardToDiscard.suit === 'JOKER' ? '★' : cardToDiscard.suit}`;
        const isCardJ = isCardJoker(cardToDiscard, this.state.settings, this.state.cutJoker);
        const isTopJ = topCardBefore && isCardJoker(topCardBefore, this.state.settings, this.state.cutJoker);
        const isMatch = topCardBefore && (cardToDiscard.rank === topCardBefore.rank || isCardJ || isTopJ);
        if (!isMatch) {
          // If no match, auto-draw from stock
          const reshuffleResult = reshuffleStockIfNeeded(
            this.state.stock,
            this.state.discardPile
          );
          if (reshuffleResult.reshuffled) {
            this.state.stock = reshuffleResult.stock;
            this.state.discardPile = reshuffleResult.discardPile;
          }

          const drawn = this.state.stock.pop();
          if (drawn) {
            this.state.hands[currentTurnId].push(drawn);
          }
          this.state.lastAction = {
            playerId: player.id,
            playerName: player.name,
            type: 'timeout',
            discardedCards: [cardToDiscard],
            drawSource: 'stock',
            timestamp: Date.now(),
          };
          this.addLog(
            `⏱️ Auto-played for ${player.name}: discarded [${cardLabel}] (no match) and drew from stock.`,
            'timer'
          );
        } else {
          this.state.lastAction = {
            playerId: player.id,
            playerName: player.name,
            type: 'match_discard',
            discardedCards: [cardToDiscard],
            timestamp: Date.now(),
          };
          this.addLog(
            `⏱️ Auto-played for ${player.name}: discarded [${cardLabel}] (matched — no draw).`,
            'timer'
          );
        }
      }
      this.state.availablePickupCards = null;
    } else if (this.state.turnPhase === 'draw') {
      // Already discarded, just draw from stock
      const reshuffleResult = reshuffleStockIfNeeded(
        this.state.stock,
        this.state.discardPile
      );
      if (reshuffleResult.reshuffled) {
        this.state.stock = reshuffleResult.stock;
        this.state.discardPile = reshuffleResult.discardPile;
      }
      const drawn = this.state.stock.pop();
      if (drawn) {
        this.state.hands[currentTurnId].push(drawn);
      }
      this.addLog(`⏱️ Auto-played for ${player.name}: drew from stock.`, 'timer');
      this.state.lastAction = {
        playerId: player.id,
        playerName: player.name,
        type: 'timeout',
        discardedCards: this.state.lastDiscard?.playerId === player.id ? this.state.lastDiscard.cards : undefined,
        drawSource: 'stock',
        timestamp: Date.now(),
      };
      this.state.availablePickupCards = null;
    }

    // Advance turn to next player
    const nextPlayerId = getNextTurnPlayerId(this.state.players, currentTurnId);
    this.state.currentTurnPlayerId = nextPlayerId;
    this.state.turnPhase = 'action';
    this.state.actionSeq++;
    this.setTurnTimer();

    await this.saveState();
    this.broadcastSync();
  }

  private async handleSpectatePlayer(
    ws: WebSocket,
    player: PlayerInternal,
    targetPlayerId: string | null
  ): Promise<void> {
    if (!player.isEliminated && !player.isSpectator) {
      this.sendError(ws, 'Only spectators or eliminated players can view other hands.');
      return;
    }
    if (this.state.status !== 'playing') {
      this.sendError(ws, 'You can choose a player to watch once the round starts.');
      return;
    }

    // Enforce one-player-per-round lock once a valid active target is chosen
    if (player.spectatingPlayerId) {
      const existingTarget = this.state.players.find(
        (p) =>
          p.id === player.spectatingPlayerId &&
          !p.isEliminated &&
          !p.isSpectator &&
          p.allowSpectate !== false &&
          p.id !== player.id
      );
      if (existingTarget) {
        if (targetPlayerId !== existingTarget.id) {
          this.sendError(
            ws,
            `You are locked to watching ${existingTarget.name} for this round. You can pick again next round.`
          );
        }
        return;
      }
    }

    if (!targetPlayerId) {
      return;
    }

    const target = this.state.players.find(
      (p) =>
        p.id === targetPlayerId &&
        !p.isEliminated &&
        !p.isSpectator &&
        p.id !== player.id
    );
    if (!target) {
      this.sendError(ws, 'Selected player is not currently active in this round.');
      return;
    }
    if (target.isBot) {
      this.sendError(ws, 'Bot players cannot be spectated.');
      return;
    }
    if (target.allowSpectate === false) {
      this.sendError(ws, `${target.name} has disabled spectating.`);
      return;
    }

    player.spectatingPlayerId = target.id;
    await this.saveState();
    const personalized = getPersonalizedState(this.state, player.id);
    try {
      ws.send(JSON.stringify({ type: 'sync', state: personalized }));
    } catch { }
  }

  private async handleToggleAllowSpectate(
    ws: WebSocket,
    player: PlayerInternal,
    allow: boolean
  ): Promise<void> {
    if (player.isSpectator) {
      this.sendError(ws, 'Spectators cannot toggle hand privacy.');
      return;
    }

    const nextAllow = Boolean(allow);
    player.allowSpectate = nextAllow;

    if (!nextAllow) {
      // Clear anyone currently watching this player so their hand is immediately hidden
      // and notify those watchers that they can pick another open player.
      const kickedWatchers = new Set<string>();
      for (const p of this.state.players) {
        if (p.spectatingPlayerId === player.id) {
          p.spectatingPlayerId = null;
          kickedWatchers.add(p.id);
        }
      }
      if (kickedWatchers.size > 0) {
        const notice: ServerMessage = {
          type: 'toast',
          message: `${player.name} turned off spectating. You can choose another player.`,
          variant: 'warning',
        };
        const raw = JSON.stringify(notice);
        for (const sock of this.ctx.getWebSockets()) {
          const att = this.getAttachment(sock);
          if (att && kickedWatchers.has(att.playerId)) {
            try {
              sock.send(raw);
            } catch { }
          }
        }
      }
      this.addLog(`${player.name} disabled spectating on their hand.`, 'system');
    } else {
      this.addLog(`${player.name} enabled spectating on their hand.`, 'system');
    }

    await this.saveState();
    this.broadcastSync();
  }

  private async handleLeaveRoom(ws: WebSocket, player: PlayerInternal): Promise<void> {
    const idx = this.state.players.findIndex((p) => p.id === player.id);
    if (idx !== -1) {
      if (player.isSpectator || this.state.status === 'lobby') {
        this.state.players.splice(idx, 1);
        delete this.state.hands[player.id];
        this.addLog(
          `${player.name}${player.isSpectator ? ' (spectator)' : ''} left the room.`,
          'system'
        );
      } else {
        player.connected = false;
        this.addLog(`${player.name} left the game.`, 'system');
      }
      if (player.isHost) {
        player.isHost = false;
      }
      const newHost = this.ensureHostAssigned();
      await this.saveState();
      this.broadcastSync();
      if (newHost) {
        this.broadcastMessage({
          type: 'toast',
          message: `👑 ${newHost.name} is now the Host!`,
          variant: 'info',
        });
      }
    }

    // Clear attachment so webSocketClose doesn't double-log
    this.setAttachment(ws, { playerId: '', sessionToken: '', voiceJoined: false, voiceMuted: false });
    this.broadcastVoicePeers();
    try {
      ws.close(1000, 'Left room');
    } catch { }
  }

  // --- WebRTC Voice Signaling (stored on WebSocket attachments for hibernation safety) ---

  private getVoicePeers(): VoicePeerState[] {
    const byPlayer = new Map<string, boolean>();
    for (const sock of this.ctx.getWebSockets()) {
      const att = this.getAttachment(sock);
      if (att && att.playerId && att.voiceJoined) {
        byPlayer.set(att.playerId, Boolean(att.voiceMuted));
      }
    }
    return Array.from(byPlayer.entries()).map(([playerId, muted]) => ({ playerId, muted }));
  }

  private broadcastVoicePeers(): void {
    const msg: ServerMessage = { type: 'voice_peers', peers: this.getVoicePeers() };
    this.broadcastMessage(msg);
  }

  private handleVoiceJoin(ws: WebSocket, player: PlayerInternal): void {
    const att = this.getAttachment(ws);
    if (!att) return;
    this.setAttachment(ws, { ...att, playerId: player.id, voiceJoined: true, voiceMuted: false });
    this.broadcastVoicePeers();
  }

  private handleVoiceLeave(ws: WebSocket, player: PlayerInternal): void {
    const att = this.getAttachment(ws);
    if (!att) return;
    this.setAttachment(ws, { ...att, playerId: player.id, voiceJoined: false, voiceMuted: false });
    this.broadcastVoicePeers();
  }

  private handleVoiceMute(ws: WebSocket, player: PlayerInternal, muted: boolean): void {
    const att = this.getAttachment(ws);
    if (!att) return;
    this.setAttachment(ws, { ...att, playerId: player.id, voiceMuted: Boolean(muted) });
    this.broadcastVoicePeers();
  }

  private async handleVoiceSignal(
    ws: WebSocket,
    player: PlayerInternal,
    targetPlayerId: string,
    signal: VoiceSignal
  ): Promise<void> {
    if (!targetPlayerId || targetPlayerId === player.id) return;
    const msg: ServerMessage = {
      type: 'voice_signal',
      fromPlayerId: player.id,
      signal,
    };
    const raw = JSON.stringify(msg);
    for (const sock of this.ctx.getWebSockets()) {
      const att = this.getAttachment(sock);
      if (att && att.playerId === targetPlayerId && att.voiceJoined) {
        try {
          sock.send(raw);
        } catch { }
      }
    }
  }

  private async handleChat(
    ws: WebSocket,
    player: PlayerInternal,
    rawText: string
  ): Promise<void> {
    if (!rawText || !rawText.trim()) return;
    const cleanText = rawText.trim().slice(0, 60);

    const chatMsg: ServerMessage = {
      type: 'chat_bubble',
      playerId: player.id,
      playerName: player.name,
      message: cleanText,
      timestamp: Date.now(),
    };

    this.broadcastMessage(chatMsg);
    this.addLog(`${player.name}: "${cleanText}"`, 'chat');
  }

  // --- Persist Completed Match Stats & Leaderboard to D1 ---

  private async recordMatchToDb(endReason: 'normal' | 'forfeit'): Promise<void> {
    if (!this.env.DB || this.state.matchRecorded) return;
    if (!this.state.matchId) {
      this.state.matchId = crypto.randomUUID();
    }

    // Never record matches that involved any bot player (even if kicked mid-match)
    const hasBotNow = this.state.players.some((p) => !p.isSpectator && Boolean(p.isBot));
    if (this.state.hadBotInMatch || hasBotNow) {
      this.state.matchRecorded = true;
      this.addLog('🤖 Bot match finished — not counted toward stats or leaderboard.', 'system');
      return;
    }

    const seatedPlayers = this.state.players.filter((p) => !p.isSpectator && Boolean(p.userId));
    if (seatedPlayers.length < 2) return;

    const winnerPlayer = this.state.players.find((p) => p.id === this.state.gameWinnerId) || null;
    const trackerMap = this.state.matchPlayerStats || {};

    // Rank players: winner first, then non-eliminated before eliminated, then lowest score
    const sorted = [...seatedPlayers].sort((a, b) => {
      if (a.id === this.state.gameWinnerId) return -1;
      if (b.id === this.state.gameWinnerId) return 1;
      if (a.isEliminated !== b.isEliminated) return a.isEliminated ? 1 : -1;
      return a.score - b.score;
    });

    const playersInput: RecordMatchPlayerInput[] = sorted.map((p, idx) => {
      const tr = trackerMap[p.id] || {
        roundsWon: 0,
        showsCalled: 0,
        successfulShows: 0,
        wrongShows: 0,
        lowestRoundScore: null,
      };
      return {
        userId: p.userId as string,
        displayName: p.name,
        avatarEmoji: p.avatarEmoji || '🃏',
        finalScore: p.score,
        isWinner: p.id === this.state.gameWinnerId,
        isEliminated: p.isEliminated,
        roundsWon: tr.roundsWon,
        showsCalled: tr.showsCalled,
        successfulShows: tr.successfulShows,
        wrongShows: tr.wrongShows,
        lowestRoundScore: tr.lowestRoundScore,
        placement: idx + 1,
      };
    });

    try {
      await recordCompletedMatch(this.env.DB, {
        matchId: this.state.matchId,
        roomCode: this.state.roomCode,
        winnerUserId: winnerPlayer?.userId || null,
        winnerName: winnerPlayer?.name || null,
        roundsPlayed: this.state.roundNumber,
        singleRoundMode: this.state.settings.singleRoundMode,
        targetScore: this.state.settings.gameTargetScore,
        endReason,
        endedAt: Date.now(),
        players: playersInput,
      });
      this.state.matchRecorded = true;
    } catch (err) {
      console.error('Failed to record match stats to D1:', err);
    }
  }

  // --- Broadcasting & Synchronization ---

  private broadcastMessage(msg: ServerMessage): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(raw);
      } catch {
        // Socket closed
      }
    }
  }

  private broadcastSync(): void {
    for (const ws of this.ctx.getWebSockets()) {
      const att = this.getAttachment(ws);
      if (att && att.playerId) {
        const personalized = getPersonalizedState(this.state, att.playerId);
        const msg: ServerMessage = {
          type: 'sync',
          state: personalized,
        };
        try {
          ws.send(JSON.stringify(msg));
        } catch {
          // Socket might have closed
        }
      }
    }
  }

  private sendError(ws: WebSocket, message: string, code?: string): void {
    const errorMsg: ServerMessage = { type: 'error', message, code };
    try {
      ws.send(JSON.stringify(errorMsg));
    } catch { }
  }

  private getAttachment(ws: WebSocket): WebSocketAttachment | null {
    try {
      return ws.deserializeAttachment() as WebSocketAttachment;
    } catch {
      return null;
    }
  }

  private setAttachment(ws: WebSocket, att: WebSocketAttachment): void {
    try {
      ws.serializeAttachment(att);
    } catch { }
  }
}
