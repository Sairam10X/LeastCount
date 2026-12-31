import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, GameInviteEntry, UserProfile, UserStats } from 'shared';
import { useGameSocket } from './hooks/useGameSocket';
import { useSound } from './hooks/useSound';
import { useVoiceChat } from './hooks/useVoiceChat';
import { BrandLogo } from './components/BrandLogo';
import { AuthScreen } from './components/AuthScreen';
import { ProfileModal } from './components/ProfileModal';
import { LeaderboardModal } from './components/LeaderboardModal';
import { PlayerStatsModal } from './components/PlayerStatsModal';
import { FriendsModal } from './components/FriendsModal';
import { ApiError, dismissGameInvite, fetchMe, logoutAccount, sendFriendRequest, sendFriendsHeartbeat } from './utils/api';
import { findStickerByMessage } from './utils/reactions';
import { Lobby } from './components/Lobby';
import { OpponentView } from './components/OpponentView';
import { GameTable } from './components/GameTable';
import { PlayerHand } from './components/PlayerHand';
import { EliminatedSpectateView } from './components/EliminatedSpectateView';
import { ScoreboardModal } from './components/ScoreboardModal';
import { HowToPlayModal } from './components/HowToPlayModal';
import { ActivityLog } from './components/ActivityLog';
import {
  getStoredPlayerName,
  getStoredSession,
  saveStoredPlayerName,
} from './utils/session';
import {
  BookOpen,
  ChevronDown,
  Eye,
  EyeOff,
  LogOut,
  Menu,
  Mic,
  MicOff,
  Moon,
  PhoneOff,
  PlusCircle,
  RotateCw,
  ScrollText,
  Sun,
  Timer,
  Trophy,
  User,
  UserX,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';

export function App() {
  // Navigation / Route state
  const parseRoomCodeFromUrl = () => {
    // 1. Check path /room/:code or /:code
    const pathMatch = window.location.pathname.match(/^\/(?:room\/)?([a-zA-Z0-9]{4,8})\/?$/i);
    if (pathMatch) {
      const candidate = pathMatch[1].toUpperCase();
      if (candidate !== 'HEALTH' && candidate !== 'ASSETS') {
        return candidate;
      }
    }

    // 2. Check search params ?room=ABCDE
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam && /^[a-zA-Z0-9]{4,8}$/i.test(roomParam.trim())) {
      return roomParam.trim().toUpperCase();
    }

    return null;
  };

  const [roomCode, setRoomCode] = useState<string | null>(() => parseRoomCodeFromUrl());

  const [authUser, setAuthUser] = useState<UserProfile | null>(null);
  const [authStats, setAuthStats] = useState<UserStats | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [showProfileModal, setShowProfileModal] = useState<boolean>(false);
  const [showLeaderboardModal, setShowLeaderboardModal] = useState<boolean>(false);
  const [showFriendsModal, setShowFriendsModal] = useState<boolean>(false);
  const [viewingPlayerId, setViewingPlayerId] = useState<string | null>(null);
  const [pendingFriendRequests, setPendingFriendRequests] = useState<number>(0);
  const [onlineFriendsCount, setOnlineFriendsCount] = useState<number>(0);
  const [incomingInvites, setIncomingInvites] = useState<GameInviteEntry[]>([]);

  // Presence heartbeat & live friend request / game invite polling
  useEffect(() => {
    if (!authUser) {
      setPendingFriendRequests(0);
      setOnlineFriendsCount(0);
      setIncomingInvites([]);
      return;
    }

    let active = true;
    const pingPresence = () => {
      if (document.visibilityState !== 'visible') return;
      sendFriendsHeartbeat(roomCode)
        .then((res) => {
          if (!active) return;
          setPendingFriendRequests(res.incomingRequests);
          setOnlineFriendsCount(res.onlineFriends);
          setIncomingInvites(res.invites);
        })
        .catch(() => {});
    };

    pingPresence();
    const interval = window.setInterval(pingPresence, 25000);
    document.addEventListener('visibilitychange', pingPresence);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', pingPresence);
    };
  }, [authUser, roomCode]);

  const handleFriendsBadgeChange = useCallback((count: number, invs: GameInviteEntry[]) => {
    setPendingFriendRequests(count);
    setIncomingInvites(invs);
  }, []);

  const handleJoinRoomByCode = (code: string) => {
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode || cleanCode === roomCode) return;
    if (roomCode) {
      voice.leaveVoice();
      leaveRoom();
    }
    setNeedsJoinPrompt(false);
    setHasSubmittedJoin(false);
    setSelectedCardIds([]);
    setRoomCode(cleanCode);
  };

  const [playerName, setPlayerName] = useState<string>(() => getStoredPlayerName() || '');
  const [joinLinkNameInput, setJoinLinkNameInput] = useState<string>(() => getStoredPlayerName() || '');
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [joinAsSpectator, setJoinAsSpectator] = useState<boolean>(false);
  const [hasSubmittedJoin, setHasSubmittedJoin] = useState<boolean>(false);
  const [needsJoinPrompt, setNeedsJoinPrompt] = useState<boolean>(false);

  // Restore authenticated session on startup
  useEffect(() => {
    let active = true;
    fetchMe()
      .then((res) => {
        if (!active) return;
        setAuthUser(res.user);
        setAuthStats(res.stats);
        setPlayerName(res.user.displayName);
        setJoinLinkNameInput(res.user.displayName);
        saveStoredPlayerName(res.user.displayName);
      })
      .catch(() => {
        if (!active) return;
        setAuthUser(null);
        setAuthStats(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // UI state
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [showHowToPlay, setShowHowToPlay] = useState<boolean>(false);
  const [showActivityLog, setShowActivityLog] = useState<boolean>(false);
  const [showManagePlayers, setShowManagePlayers] = useState<boolean>(false);
  const [confirmKickPlayer, setConfirmKickPlayer] = useState<{
    id: string;
    name: string;
    isSpectator: boolean;
  } | null>(null);
  const [showNavMenu, setShowNavMenu] = useState<boolean>(false);
  const navMenuRef = useRef<HTMLDivElement | null>(null);
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [isLandscapeMode, setIsLandscapeMode] = useState<boolean>(false);
  const [isMobilePortrait, setIsMobilePortrait] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768 && window.innerHeight > window.innerWidth;
  });

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (navMenuRef.current && !navMenuRef.current.contains(e.target as Node)) {
        setShowNavMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNavMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    const handleOrientation = () => {
      const isPortrait = window.innerWidth < 768 && window.innerHeight > window.innerWidth;
      setIsMobilePortrait(isPortrait);
      if (!isPortrait) {
        setIsLandscapeMode(false);
      }
    };
    window.addEventListener('resize', handleOrientation);
    window.addEventListener('orientationchange', handleOrientation);
    return () => {
      window.removeEventListener('resize', handleOrientation);
      window.removeEventListener('orientationchange', handleOrientation);
    };
  }, []);

  const toggleLandscapeMode = async () => {
    if (!isLandscapeMode) {
      try {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        }
        if (screen.orientation && 'lock' in screen.orientation) {
          await (screen.orientation as any).lock('landscape');
        }
      } catch {
        // Fallback to CSS virtual landscape
      }
      setIsLandscapeMode(true);
    } else {
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
        if (screen.orientation && 'unlock' in screen.orientation) {
          (screen.orientation as any).unlock();
        }
      } catch { }
      setIsLandscapeMode(false);
    }
  };

  // Sound effects
  const sound = useSound();

  // Socket
  const {
    gameState,
    isConnected,
    isConnecting,
    errorMessage,
    toasts,
    myPlayerId,
    join,
    updateSettings,
    claimHost,
    startGame,
    nextRound,
    restartGame,
    addBot,
    kickPlayer,
    discardCards,
    drawCard,
    callShow,
    quickMatchDiscard,
    spectatePlayer,
    toggleAllowSpectate,
    sendVoiceJoin,
    sendVoiceLeave,
    sendVoiceMute,
    sendVoiceSignal,
    voicePeers,
    nameConflict,
    takenOverMessage,
    kickedMessage,
    clearNameConflict,
    clearTakenOver,
    clearKicked,
    subscribeVoiceSignal,
    rejoinGame,
    addToast,
    leaveRoom,
    chatBubbles,
    sendChat,
    pingNow,
  } = useGameSocket(roomCode, Boolean(authUser));

  // Peer-to-peer WebRTC voice chat (signaled via RoomDO WebSocket)
  const voice = useVoiceChat({
    myPlayerId,
    isSocketConnected: isConnected,
    voicePeers,
    subscribeVoiceSignal,
    sendVoiceJoin,
    sendVoiceLeave,
    sendVoiceMute,
    sendVoiceSignal,
    onToast: addToast,
  });

  const voicePeerMap = useMemo(() => {
    const map = new Map<string, { muted: boolean }>();
    for (const p of voicePeers) {
      map.set(p.playerId, { muted: p.muted });
    }
    return map;
  }, [voicePeers]);

  // Live smooth countdown synced to server turnExpiresAt (clock-skew compensated)
  const [liveTurnTimeRemaining, setLiveTurnTimeRemaining] = useState<number | null>(null);
  const [liveTurnProgress, setLiveTurnProgress] = useState<number | null>(null);
  const pingedExpiryRef = useRef<number | null>(null);

  useEffect(() => {
    if (gameState?.status !== 'playing') {
      setLiveTurnTimeRemaining(null);
      setLiveTurnProgress(null);
      pingedExpiryRef.current = null;
      return;
    }

    const expiresAt = gameState.turnExpiresAt ?? null;
    const serverRemaining = gameState.turnTimeRemaining ?? null;
    if (expiresAt === null && serverRemaining === null) {
      setLiveTurnTimeRemaining(null);
      setLiveTurnProgress(null);
      return;
    }

    const totalSeconds =
      gameState.turnDurationSeconds && gameState.turnDurationSeconds > 0
        ? gameState.turnDurationSeconds
        : gameState.settings.turnTimerSeconds > 0
        ? gameState.settings.turnTimerSeconds
        : serverRemaining ?? 30;
    const totalMs = Math.max(1000, totalSeconds * 1000);

    // Anchor local deadline using server-relative remaining time so device clock skew never breaks countdown
    const serverRemainingMs =
      expiresAt !== null && gameState.serverNow !== undefined
        ? Math.max(0, expiresAt - gameState.serverNow)
        : Math.max(0, (serverRemaining ?? 0) * 1000);
    const localDeadlineMs = Date.now() + serverRemainingMs;
    const turnKey = expiresAt ?? localDeadlineMs;

    const tick = () => {
      const remainingMs = Math.max(0, localDeadlineMs - Date.now());
      const secs = Math.ceil(remainingMs / 1000);
      setLiveTurnTimeRemaining(secs);
      setLiveTurnProgress(Math.max(0, Math.min(1, remainingMs / totalMs)));

      // Ask server to verify & run timeout immediately if deadline passed (avoids alarm jitter)
      if (remainingMs <= 0 && pingedExpiryRef.current !== turnKey) {
        pingedExpiryRef.current = turnKey;
        window.setTimeout(() => pingNow(), 250);
      }
    };

    tick();
    const interval = window.setInterval(tick, 100);
    return () => window.clearInterval(interval);
  }, [
    gameState?.status,
    gameState?.turnExpiresAt,
    gameState?.currentTurnPlayerId,
    gameState?.turnDurationSeconds,
    gameState?.settings.turnTimerSeconds,
    pingNow,
  ]);

  // Smooth bot turn nudge so bots play promptly even if DO alarm scheduler jitters
  useEffect(() => {
    if (gameState?.status !== 'playing' || !gameState.currentTurnPlayerId) return;
    const currentP = gameState.players.find((p) => p.id === gameState.currentTurnPlayerId);
    if (!currentP?.isBot) return;
    const t = window.setTimeout(() => pingNow(), 1350);
    return () => window.clearTimeout(t);
  }, [
    gameState?.status,
    gameState?.currentTurnPlayerId,
    gameState?.actionSeq,
    gameState?.players,
    pingNow,
  ]);

  // Synchronize URL when roomCode changes
  useEffect(() => {
    if (roomCode) {
      window.history.replaceState(null, '', `/room/${roomCode}`);
    } else {
      window.history.replaceState(null, '', '/');
    }
  }, [roomCode]);

  // Auto-join if authenticated and roomCode is set
  useEffect(() => {
    if (authUser && isConnected && roomCode && !hasSubmittedJoin && !needsJoinPrompt) {
      join(authUser.displayName, joinAsSpectator);
      setHasSubmittedJoin(true);
    }
  }, [authUser, isConnected, roomCode, hasSubmittedJoin, needsJoinPrompt, join, joinAsSpectator]);

  // Refresh cached account stats whenever a match finishes
  useEffect(() => {
    if (authUser && gameState?.status === 'game_over') {
      const timer = window.setTimeout(() => {
        fetchMe()
          .then((res) => setAuthStats(res.stats))
          .catch(() => { });
      }, 600);
      return () => window.clearTimeout(timer);
    }
  }, [authUser, gameState?.status, gameState?.roomCode]);

  // Audio & haptic vibration cues when player's turn arrives
  const wasMyTurnRef = useRef<boolean>(false);
  useEffect(() => {
    const isMyTurnAction = Boolean(
      gameState?.isMyTurn &&
      gameState.status === 'playing' &&
      gameState.turnPhase === 'action'
    );
    if (isMyTurnAction && !wasMyTurnRef.current) {
      sound.playTurnAlert();
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([120, 60, 120]);
        }
      } catch {
        // Vibration API not supported or blocked by browser
      }
    }
    wasMyTurnRef.current = isMyTurnAction;
  }, [gameState?.isMyTurn, gameState?.status, gameState?.turnPhase, gameState?.roundNumber]);

  // Clear selected cards if round ends or discard is made
  useEffect(() => {
    if (gameState?.turnPhase === 'draw' || gameState?.status !== 'playing') {
      setSelectedCardIds([]);
    }
  }, [gameState?.turnPhase, gameState?.status]);

  // Handlers
  const handleAuthenticated = (user: UserProfile, stats: UserStats) => {
    setAuthUser(user);
    setAuthStats(stats);
    setPlayerName(user.displayName);
    setJoinLinkNameInput(user.displayName);
    saveStoredPlayerName(user.displayName);
    setNeedsJoinPrompt(false);
    setHasSubmittedJoin(false);
  };

  const handleLogout = async () => {
    try {
      voice.leaveVoice();
      if (roomCode) {
        leaveRoom();
      }
      await logoutAccount();
    } catch { }
    setAuthUser(null);
    setAuthStats(null);
    setShowProfileModal(false);
    setShowLeaderboardModal(false);
    setShowNavMenu(false);
    setRoomCode(null);
    setHasSubmittedJoin(false);
    setSelectedCardIds([]);
  };

  const handleCreateRoom = () => {
    const clean = (authUser?.displayName || playerName).trim();
    if (!clean) return;
    saveStoredPlayerName(clean);
    setJoinLinkNameInput(clean);

    // Generate random 5-char alphanumeric code (excluding ambiguous chars 0/O, 1/I)
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    setNeedsJoinPrompt(false);
    setRoomCode(code);
    setHasSubmittedJoin(false);
  };

  const handleJoinRoom = () => {
    const clean = (authUser?.displayName || playerName).trim();
    const cleanCode = joinCodeInput.trim().toUpperCase();
    if (!clean || !cleanCode) return;
    saveStoredPlayerName(clean);
    setJoinLinkNameInput(clean);
    setNeedsJoinPrompt(false);
    setRoomCode(cleanCode);
    setHasSubmittedJoin(false);
  };

  const handleJoinFromLink = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = joinLinkNameInput.trim();
    if (!clean || !roomCode) return;
    saveStoredPlayerName(clean);
    setPlayerName(clean);
    setNeedsJoinPrompt(false);
    if (isConnected) {
      join(clean, joinAsSpectator);
      setHasSubmittedJoin(true);
    } else {
      setHasSubmittedJoin(false);
    }
  };

  const handleLeaveRoom = () => {
    voice.leaveVoice();
    leaveRoom();
    setRoomCode(null);
    setNeedsJoinPrompt(false);
    setHasSubmittedJoin(false);
    setSelectedCardIds([]);
  };

  const handleToggleSelectCard = (cardId: string) => {
    sound.playCardSlide();
    setSelectedCardIds((prev) => {
      if (prev.includes(cardId)) {
        return prev.filter((id) => id !== cardId);
      }
      return [...prev, cardId];
    });
  };

  const handleDiscard = () => {
    if (selectedCardIds.length === 0) return;
    sound.playCardPlace();
    discardCards(selectedCardIds);
    setSelectedCardIds([]);
  };

  const handleDrawStock = () => {
    sound.playCardSlide();
    drawCard('stock');
  };

  const handleDrawDiscard = (discardCardId?: string) => {
    sound.playCardSlide();
    drawCard('discard', discardCardId);
  };

  const handleShow = () => {
    callShow();
  };

  const handleQuickMatch = () => {
    if (selectedCardIds.length === 0) return;
    sound.playCardPlace();
    quickMatchDiscard(selectedCardIds);
    setSelectedCardIds([]);
  };

  // Separate active/seated opponents from spectators so spectators never crowd players
  const opponents = useMemo(() => {
    if (!gameState) return [];
    return gameState.players.filter((p) => p.id !== gameState.myId);
  }, [gameState]);

  const opponentPlayers = useMemo(() => {
    return opponents.filter((p) => !p.isSpectator);
  }, [opponents]);

  const roomSpectators = useMemo(() => {
    if (!gameState) return [];
    return gameState.players.filter((p) => p.isSpectator && p.connected);
  }, [gameState]);

  const myPlayer = useMemo(() => {
    if (!gameState) return null;
    return gameState.players.find((p) => p.id === gameState.myId) || null;
  }, [gameState]);

  const currentTurnPlayer = useMemo(() => {
    if (!gameState || !gameState.currentTurnPlayerId) return null;
    return gameState.players.find((p) => p.id === gameState.currentTurnPlayerId);
  }, [gameState]);

  return (
    <div
      className={`safe-area-root h-[100dvh] max-h-[100dvh] w-full max-w-full flex flex-col overflow-hidden transition-colors duration-300 ${isLandscapeMode && isMobilePortrait ? 'mobile-landscape-active' : ''
        } ${theme === 'dark' ? 'table-felt text-slate-100' : 'table-felt-light text-slate-900'
        }`}
    >
      {/* HEADER NAVBAR */}
      <header className="relative z-50 w-full px-2 py-1.5 sm:px-6 sm:py-2 bg-slate-950/85 backdrop-blur border-b border-slate-800/80 flex items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
          <BrandLogo className="w-7 h-7 sm:w-8 sm:h-8 flex-shrink-0 drop-shadow-md" />
          <span
            className={`font-black text-sm sm:text-lg tracking-wide bg-gradient-to-r from-emerald-400 to-teal-200 bg-clip-text text-transparent whitespace-nowrap ${
              roomCode ? 'hidden sm:inline' : ''
            }`}
          >
            Least Count
          </span>
          {roomCode && (
            <span className="font-mono font-bold text-[10px] sm:text-xs bg-slate-800 text-emerald-400 px-1.5 sm:px-2 py-0.5 rounded border border-slate-700 whitespace-nowrap flex-shrink-0">
              {roomCode}
            </span>
          )}
          {gameState && gameState.status === 'playing' && (
            <div className="flex items-center gap-1 sm:gap-1.5 text-xs flex-shrink-0">
              <span className="hidden md:inline bg-slate-800 text-slate-300 px-2 py-0.5 rounded border border-slate-700 whitespace-nowrap">
                R{gameState.roundNumber}
              </span>
              <span className="bg-amber-500/20 text-amber-300 font-bold px-1.5 sm:px-2 py-0.5 rounded border border-amber-500/40 text-[10px] sm:text-xs whitespace-nowrap">
                <span className="hidden sm:inline">Score: </span>
                <span className="sm:hidden">Pts: </span>
                {myPlayer?.score ?? 0}
                {!gameState.settings.singleRoundMode && (
                  <span className="text-amber-400/80 font-normal">/{gameState.settings.gameTargetScore}</span>
                )}
              </span>
            </div>
          )}
        </div>

        {/* Right Controls: Optional Exit Landscape Pill + Quick Voice Button + Options Dropdown Menu */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {isLandscapeMode && isMobilePortrait && (
            <button
              type="button"
              onClick={toggleLandscapeMode}
              className="flex items-center space-x-1 px-2 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-400/50 text-[11px] font-bold whitespace-nowrap cursor-pointer"
              title="Exit Landscape mode"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Exit</span>
            </button>
          )}

          {/* One-tap Voice Chat button (Join or Mute/Unmute) */}
          {roomCode && (
            <button
              type="button"
              onClick={() => {
                if (!voice.isInVoice) {
                  voice.joinVoice();
                } else {
                  voice.toggleMute();
                }
              }}
              disabled={voice.isVoiceBusy || !isConnected}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${voice.isInVoice
                ? voice.isMuted
                  ? 'bg-rose-950/80 hover:bg-rose-900 text-rose-300 border-rose-500/60'
                  : voice.speakingPlayerIds.includes(myPlayerId || '')
                    ? 'bg-emerald-600 text-white border-emerald-300 ring-2 ring-emerald-400/60'
                    : 'bg-emerald-700/80 hover:bg-emerald-600 text-white border-emerald-400/60'
                : 'bg-slate-800/90 hover:bg-slate-700 text-slate-300 border-slate-700'
                }`}
              title={
                !voice.isInVoice
                  ? 'Join Voice Chat'
                  : voice.isMuted
                    ? 'Unmute Microphone'
                    : 'Mute Microphone'
              }
            >
              {voice.isInVoice && voice.isMuted ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
          )}

          <div className="relative flex-shrink-0" ref={navMenuRef}>
            <button
              type="button"
              onClick={() => setShowNavMenu((prev) => !prev)}
              className={`flex items-center space-x-1 sm:space-x-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer ${showNavMenu
                ? 'bg-emerald-600 text-white border-emerald-400 shadow-md'
                : 'bg-slate-800/90 hover:bg-slate-700 text-slate-200 border-slate-700'
                }`}
              aria-expanded={showNavMenu}
              aria-haspopup="menu"
              title="Game options & menu"
            >
              <Menu className="w-4 h-4" />
              <span className="hidden sm:inline">Menu</span>
              {sound.muted && (
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400" title="Sound muted" />
              )}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-150 ${showNavMenu ? 'rotate-180' : ''}`} />
            </button>

            {showNavMenu && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-52 bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-xl shadow-2xl py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150"
              >
                {/* Voice Chat Controls */}
                {roomCode && (
                  <>
                    {!voice.isInVoice ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          voice.joinVoice();
                          setShowNavMenu(false);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center justify-between transition cursor-pointer"
                      >
                        <span className="flex items-center space-x-2.5">
                          <Mic className="w-4 h-4 text-emerald-400" />
                          <span>Join Voice Chat</span>
                        </span>
                        {voicePeers.length > 0 && (
                          <span className="text-[10px] font-bold text-emerald-300 bg-emerald-500/20 px-1.5 py-0.5 rounded">
                            {voicePeers.length} live
                          </span>
                        )}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            voice.toggleMute();
                            setShowNavMenu(false);
                          }}
                          className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center justify-between transition cursor-pointer"
                        >
                          <span className="flex items-center space-x-2.5">
                            {voice.isMuted ? (
                              <MicOff className="w-4 h-4 text-rose-400" />
                            ) : (
                              <Mic className="w-4 h-4 text-emerald-400" />
                            )}
                            <span>{voice.isMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${voice.isMuted
                              ? 'text-rose-300 bg-rose-500/20'
                              : 'text-emerald-300 bg-emerald-500/20'
                              }`}
                          >
                            {voice.isMuted ? 'MUTED' : 'LIVE'}
                          </span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            voice.leaveVoice();
                            setShowNavMenu(false);
                          }}
                          className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-300 hover:bg-rose-950/50 flex items-center space-x-2.5 transition cursor-pointer"
                        >
                          <PhoneOff className="w-4 h-4" />
                          <span>Leave Voice Chat</span>
                        </button>
                      </>
                    )}
                    <div className="my-1 border-t border-slate-800" />
                  </>
                )}

                {/* Landscape Toggle */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    toggleLandscapeMode();
                    setShowNavMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center justify-between transition cursor-pointer"
                >
                  <span className="flex items-center space-x-2.5">
                    <RotateCw className={`w-4 h-4 ${isLandscapeMode ? 'text-emerald-400' : 'text-slate-400'}`} />
                    <span>{isLandscapeMode ? 'Exit Landscape' : 'Landscape Mode'}</span>
                  </span>
                  {isLandscapeMode && (
                    <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/20 px-1.5 py-0.5 rounded">
                      ON
                    </span>
                  )}
                </button>

                {/* Sound Toggle */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sound.toggleMute();
                    setShowNavMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center justify-between transition cursor-pointer"
                >
                  <span className="flex items-center space-x-2.5">
                    {sound.muted ? (
                      <VolumeX className="w-4 h-4 text-rose-400" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-emerald-400" />
                    )}
                    <span>{sound.muted ? 'Unmute Sound' : 'Mute Sound'}</span>
                  </span>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${sound.muted ? 'text-rose-300 bg-rose-500/20' : 'text-emerald-300 bg-emerald-500/20'}`}>
                    {sound.muted ? 'OFF' : 'ON'}
                  </span>
                </button>

                {/* Theme Toggle */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setTheme(theme === 'dark' ? 'light' : 'dark');
                    setShowNavMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center justify-between transition cursor-pointer"
                >
                  <span className="flex items-center space-x-2.5">
                    {theme === 'dark' ? (
                      <Sun className="w-4 h-4 text-amber-400" />
                    ) : (
                      <Moon className="w-4 h-4 text-indigo-400" />
                    )}
                    <span>{theme === 'dark' ? 'Light Table' : 'Dark Table'}</span>
                  </span>
                </button>

                {/* Allow Spectating Toggle (for seated/active players) */}
                {gameState && !gameState.isSpectator && !gameState.isEliminated && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      toggleAllowSpectate(!gameState.allowSpectate);
                      setShowNavMenu(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center justify-between transition cursor-pointer"
                  >
                    <span className="flex items-center space-x-2.5">
                      {gameState.allowSpectate ? (
                        <Eye className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <EyeOff className="w-4 h-4 text-amber-400" />
                      )}
                      <span>{gameState.allowSpectate ? 'Allow Spectating' : 'Spectating Blocked'}</span>
                    </span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${gameState.allowSpectate
                        ? 'text-emerald-300 bg-emerald-500/20'
                        : 'text-amber-300 bg-amber-500/20'
                        }`}
                    >
                      {gameState.allowSpectate ? 'ON' : 'OFF'}
                    </span>
                  </button>
                )}

                {/* Profile & Leaderboard (when signed in) */}
                {authUser && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowProfileModal(true);
                        setShowNavMenu(false);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center space-x-2.5 transition cursor-pointer"
                    >
                      <User className="w-4 h-4 text-emerald-400" />
                      <span className="truncate">
                        {authUser.avatarEmoji} {authUser.displayName} (Stats)
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowFriendsModal(true);
                        setShowNavMenu(false);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center justify-between transition cursor-pointer"
                    >
                      <span className="flex items-center space-x-2.5">
                        <Users className="w-4 h-4 text-emerald-400" />
                        <span>Friends</span>
                      </span>
                      <span className="flex items-center gap-1">
                        {pendingFriendRequests > 0 && (
                          <span className="text-[10px] font-black bg-rose-500 text-white px-1.5 py-0.5 rounded-full">
                            {pendingFriendRequests}
                          </span>
                        )}
                        {onlineFriendsCount > 0 && (
                          <span className="text-[10px] font-bold text-emerald-300 bg-emerald-500/20 px-1.5 py-0.5 rounded-full">
                            {onlineFriendsCount}
                          </span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowLeaderboardModal(true);
                        setShowNavMenu(false);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center space-x-2.5 transition cursor-pointer"
                    >
                      <Trophy className="w-4 h-4 text-amber-400" />
                      <span>Leaderboard</span>
                    </button>
                    <div className="my-1 border-t border-slate-800" />
                  </>
                )}

                {/* Rules */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowHowToPlay(true);
                    setShowNavMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center space-x-2.5 transition cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-indigo-400" />
                  <span>Game Rules</span>
                </button>

                {/* Turn Timer (all seated players, live editable mid-match) */}
                {roomCode && gameState && !gameState.isSpectator && gameState.status !== 'lobby' && (
                  <div className="px-3.5 py-2 border-y border-slate-800/80 my-1 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                      <span className="flex items-center space-x-2">
                        <Timer className={`w-4 h-4 ${gameState.settings.turnTimerSeconds > 0 ? 'text-amber-400' : 'text-slate-400'}`} />
                        <span>Turn Timer</span>
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          gameState.settings.turnTimerSeconds > 0
                            ? 'text-amber-300 bg-amber-500/20'
                            : 'text-slate-400 bg-slate-800'
                        }`}
                      >
                        {gameState.settings.turnTimerSeconds > 0
                          ? `${gameState.settings.turnTimerSeconds}s`
                          : 'OFF'}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {[0, 15, 30, 45, 60].map((secs) => {
                        const active = gameState.settings.turnTimerSeconds === secs;
                        return (
                          <button
                            key={secs}
                            type="button"
                            onClick={() => {
                              updateSettings({ turnTimerSeconds: secs });
                              setShowNavMenu(false);
                            }}
                            className={`py-1 rounded text-[10px] font-bold transition cursor-pointer ${
                              active
                                ? 'bg-amber-500 text-slate-950 shadow'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                            }`}
                          >
                            {secs === 0 ? 'Off' : `${secs}s`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Manage Players (Host-only) */}
                {roomCode && gameState?.isHost && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowManagePlayers(true);
                      setShowNavMenu(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center justify-between transition cursor-pointer"
                  >
                    <span className="flex items-center space-x-2.5">
                      <Users className="w-4 h-4 text-amber-400" />
                      <span>Manage Players</span>
                    </span>
                    <span className="text-[10px] font-bold text-slate-400">
                      {gameState.players.length}
                    </span>
                  </button>
                )}

                {/* Activity Log */}
                {roomCode && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowActivityLog(true);
                      setShowNavMenu(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center space-x-2.5 transition cursor-pointer"
                  >
                    <ScrollText className="w-4 h-4 text-sky-400" />
                    <span>Activity Log</span>
                  </button>
                )}

                {/* Leave Room */}
                {roomCode && (
                  <>
                    <div className="my-1 border-t border-slate-800" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowNavMenu(false);
                        handleLeaveRoom();
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-bold text-rose-400 hover:bg-rose-950/60 flex items-center space-x-2.5 transition cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Leave Room</span>
                    </button>
                  </>
                )}

                {/* Sign Out */}
                {authUser && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-300 hover:bg-slate-800 flex items-center space-x-2.5 transition cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-slate-400" />
                    <span>Sign Out</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Disconnection Warning Bar */}
      {roomCode && !isConnected && (
        <div className="bg-red-600/90 text-white text-xs py-1.5 px-4 text-center font-bold flex items-center justify-center space-x-2 animate-pulse z-20">
          <WifiOff className="w-4 h-4" />
          <span>
            {isConnecting
              ? 'Connecting to game room...'
              : 'Disconnected. Reconnecting automatically...'}
          </span>
        </div>
      )}

      {/* In-App Friend Game Invites Banner */}
      {authUser && incomingInvites.filter((inv) => inv.roomCode !== roomCode).length > 0 && (
        <div className="fixed bottom-4 left-3 right-3 sm:left-auto sm:right-4 z-[85] flex flex-col gap-2 max-w-sm ml-auto">
          {incomingInvites
            .filter((inv) => inv.roomCode !== roomCode)
            .slice(0, 2)
            .map((inv) => (
              <div
                key={inv.id}
                className="p-3 rounded-2xl bg-slate-900/95 border-2 border-amber-400/70 shadow-2xl backdrop-blur flex items-center justify-between gap-2.5 animate-in slide-in-from-bottom-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-2xl flex-shrink-0">{inv.fromAvatarEmoji}</span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">
                      {inv.fromDisplayName} invited you!
                    </div>
                    <div className="text-[11px] font-mono font-bold text-amber-300">
                      Room {inv.roomCode}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      dismissGameInvite(inv.id).catch(() => {});
                      setIncomingInvites((prev) => prev.filter((x) => x.id !== inv.id));
                      handleJoinRoomByCode(inv.roomCode);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
                  >
                    Join
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dismissGameInvite(inv.id).catch(() => {});
                      setIncomingInvites((prev) => prev.filter((x) => x.id !== inv.id));
                    }}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Dismiss invite"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* TOAST NOTIFICATIONS */}
      <div className="fixed top-14 left-3 right-3 sm:left-auto sm:right-4 z-50 flex flex-col items-end space-y-2 pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto px-4 py-2.5 rounded-xl shadow-2xl text-xs sm:text-sm font-semibold max-w-full sm:max-w-sm border backdrop-blur animate-in slide-in-from-top-2 ${toast.variant === 'error'
              ? 'bg-rose-950/90 border-rose-500 text-rose-200'
              : toast.variant === 'success'
                ? 'bg-emerald-950/90 border-emerald-500 text-emerald-200'
                : 'bg-slate-900/90 border-slate-600 text-slate-100'
              }`}
          >
            {toast.message}
          </div>
        ))}
      </div>

      {/* MAIN VIEW CONTENT */}
      <main className="flex-1 flex flex-col min-h-0 w-full max-w-full overflow-hidden">
        {authLoading ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
            <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mb-3" />
            <p className="text-xs text-slate-300 font-semibold">Checking account session...</p>
          </div>
        ) : !authUser ? (
          /* Mandatory Sign In / Sign Up Gate (No Guest Mode) */
          <AuthScreen
            invitedRoomCode={roomCode}
            onAuthenticated={handleAuthenticated}
          />
        ) : !roomCode ? (
          /* HOME SCREEN: Create / Join Game */
          <div className="flex-1 overflow-y-auto flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900/90 border border-slate-700/80 rounded-2xl shadow-2xl p-6 sm:p-8 backdrop-blur-md">
              <div className="text-center mb-5">
                <BrandLogo className="w-16 h-16 mx-auto shadow-xl mb-3 rounded-2xl" />
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                  Least Count
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Fast, real-time multiplayer card game for friends and family
                </p>
              </div>

              {/* Signed-In Profile Card */}
              <div className="mb-4 p-3 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-between gap-2">
                <div className="flex items-center space-x-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-600 flex items-center justify-center text-2xl flex-shrink-0">
                    {authUser.avatarEmoji}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-white truncate">{authUser.displayName}</div>
                    <div className="text-[11px] text-slate-400 font-mono truncate">
                      @{authUser.username}
                      {authStats ? ` · ${authStats.gamesWon}W / ${authStats.gamesPlayed}G` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowProfileModal(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center space-x-1 transition cursor-pointer"
                    title="Profile & Stats"
                  >
                    <User className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="hidden sm:inline">Stats</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFriendsModal(true)}
                    className="relative px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center space-x-1 transition cursor-pointer"
                    title="Friends"
                  >
                    <Users className="w-3.5 h-3.5 text-sky-400" />
                    <span className="hidden sm:inline">Friends</span>
                    {(pendingFriendRequests > 0 || incomingInvites.length > 0) && (
                      <span className="absolute -top-1.5 -right-1.5 bg-rose-500 text-white text-[9px] font-black px-1 rounded-full min-w-[16px] text-center leading-4">
                        {pendingFriendRequests + incomingInvites.length}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLeaderboardModal(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center space-x-1 transition cursor-pointer"
                    title="Leaderboard"
                  >
                    <Trophy className="w-3.5 h-3.5 text-amber-400" />
                    <span className="hidden sm:inline">Rank</span>
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-4">
                <button
                  onClick={handleCreateRoom}
                  className="w-full py-3 rounded-xl font-black text-sm bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30 ring-1 ring-emerald-400 transition active:scale-98 flex items-center justify-center space-x-2 cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>CREATE NEW GAME</span>
                </button>

                <div className="relative flex py-2 items-center">
                  <div className="flex-grow border-t border-slate-700"></div>
                  <span className="flex-shrink mx-4 text-xs uppercase font-extrabold text-slate-500">
                    OR JOIN ROOM
                  </span>
                  <div className="flex-grow border-t border-slate-700"></div>
                </div>

                <div className="flex space-x-2">
                  <input
                    type="text"
                    maxLength={8}
                    placeholder="Room Code (e.g. ABCDE)"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-4 py-2 text-sm text-white uppercase font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    onClick={handleJoinRoom}
                    disabled={!joinCodeInput.trim()}
                    className="px-5 py-2 rounded-xl font-bold text-sm bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white shadow-lg transition active:scale-98 cursor-pointer"
                  >
                    JOIN
                  </button>
                </div>

                <div className="flex items-center space-x-2 pt-1">
                  <input
                    type="checkbox"
                    id="spectatorCheck"
                    checked={joinAsSpectator}
                    onChange={(e) => setJoinAsSpectator(e.target.checked)}
                    className="rounded bg-slate-800 border-slate-700 text-indigo-600 focus:ring-0"
                  />
                  <label htmlFor="spectatorCheck" className="text-xs text-slate-400 cursor-pointer">
                    Join as Spectator
                  </label>
                </div>
              </div>
            </div>
          </div>
        ) : kickedMessage ? (
          /* Removed by Host Screen */
          <div className="flex-1 flex flex-col items-center justify-center p-4">
            <div className="w-full max-w-sm bg-slate-900/95 border border-rose-500/50 rounded-2xl p-6 shadow-2xl text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-full bg-rose-500/20 border border-rose-400/50 flex items-center justify-center">
                <UserX className="w-6 h-6 text-rose-400" />
              </div>
              <h3 className="text-lg font-black text-white">Removed from Room</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{kickedMessage}</p>
              <button
                type="button"
                onClick={() => {
                  voice.leaveVoice();
                  clearKicked();
                  setRoomCode(null);
                  setNeedsJoinPrompt(false);
                  setHasSubmittedJoin(false);
                }}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm transition cursor-pointer"
              >
                Back to Home
              </button>
            </div>
          </div>
        ) : takenOverMessage ? (
          /* Session Taken Over Screen */
          <div className="flex-1 flex flex-col items-center justify-center p-4">
            <div className="w-full max-w-sm bg-slate-900/95 border border-amber-500/50 rounded-2xl p-6 shadow-2xl text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-full bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
                🔄
              </div>
              <h3 className="text-lg font-black text-white">Session Moved</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{takenOverMessage}</p>
              <button
                type="button"
                onClick={() => {
                  voice.leaveVoice();
                  clearTakenOver();
                  setRoomCode(null);
                  setHasSubmittedJoin(false);
                }}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm transition cursor-pointer"
              >
                Back to Home
              </button>
            </div>
          </div>
        ) : nameConflict ? (
          /* Duplicate Name Prompt: Take Over or Spectate */
          <div className="flex-1 flex flex-col items-center justify-center p-4">
            <div className="w-full max-w-sm bg-slate-900/95 border border-indigo-400/50 rounded-2xl p-6 shadow-2xl text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-full bg-indigo-500/20 border border-indigo-400/50 flex items-center justify-center text-2xl">
                👤
              </div>
              <div>
                <h3 className="text-lg font-black text-white">Already Seated in Room</h3>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                  Your account{' '}
                  <strong className="text-emerald-400">{nameConflict.playerName}</strong> is already seated in room{' '}
                  <strong className="font-mono text-white">{roomCode}</strong>.
                  Do you want to take over your seat on this device or join as a spectator?
                </p>
                {nameConflict.isExistingConnected && (
                  <p className="text-[11px] text-amber-300 mt-1.5">
                    Taking over will disconnect the previous device/session.
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    clearNameConflict();
                    join(playerName.trim() || nameConflict.playerName, false, 'takeover');
                  }}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-lg transition active:scale-95 cursor-pointer"
                >
                  Take Over Seat
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearNameConflict();
                    join(playerName.trim() || nameConflict.playerName, true, 'spectate');
                  }}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm transition active:scale-95 cursor-pointer"
                >
                  Join as Spectator
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearNameConflict();
                    handleLeaveRoom();
                  }}
                  className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs border border-slate-700 transition cursor-pointer"
                >
                  Cancel (Use Different Name)
                </button>
              </div>
            </div>
          </div>
        ) : !gameState && needsJoinPrompt ? (
          /* Shared Link Entry: Prompt new player for their name before joining */
          <div className="flex-1 overflow-y-auto flex items-center justify-center p-4">
            <form
              onSubmit={handleJoinFromLink}
              className="w-full max-w-md bg-slate-900/90 border border-slate-700/80 rounded-2xl shadow-2xl p-6 sm:p-8 backdrop-blur-md space-y-5"
            >
              <div className="text-center">
                <BrandLogo className="w-14 h-14 mx-auto shadow-xl mb-3 rounded-2xl" />
                <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                  Join Room{' '}
                  <span className="font-mono text-emerald-400 tracking-widest">
                    {roomCode}
                  </span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Enter your name to join the game
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Your Display Name
                </label>
                <input
                  type="text"
                  maxLength={18}
                  autoFocus
                  placeholder="e.g. Maya"
                  value={joinLinkNameInput}
                  onChange={(e) => setJoinLinkNameInput(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="linkSpectatorCheck"
                  checked={joinAsSpectator}
                  onChange={(e) => setJoinAsSpectator(e.target.checked)}
                  className="rounded bg-slate-800 border-slate-700 text-indigo-600 focus:ring-0"
                />
                <label htmlFor="linkSpectatorCheck" className="text-xs text-slate-400 cursor-pointer">
                  Join as Spectator
                </label>
              </div>

              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={!joinLinkNameInput.trim()}
                  className="w-full py-3 rounded-xl font-black text-sm bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white shadow-lg shadow-emerald-600/30 ring-1 ring-emerald-400 transition active:scale-98 cursor-pointer"
                >
                  {isConnected ? 'JOIN ROOM' : 'CONNECT & JOIN'}
                </button>
                <button
                  type="button"
                  onClick={handleLeaveRoom}
                  className="w-full py-2 rounded-xl font-semibold text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition cursor-pointer"
                >
                  Back to Home
                </button>
              </div>
            </form>
          </div>
        ) : !gameState ? (
          /* Connecting / Joining State */
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
            <div className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mb-4" />
            <h3 className="text-lg font-bold text-white">Connecting to Room {roomCode}...</h3>
            <p className="text-xs text-slate-400 mt-1">Synchronizing live room state</p>
          </div>
        ) : gameState.status === 'lobby' ? (
          /* LOBBY VIEW */
          <div className="flex-1 overflow-y-auto">
            <Lobby
              roomCode={gameState.roomCode}
              players={gameState.players}
              settings={gameState.settings}
              isHost={gameState.isHost}
              myPlayerId={gameState.myId}
              chatBubbles={chatBubbles}
              voicePeers={voicePeers}
              speakingPlayerIds={voice.speakingPlayerIds}
              onlineFriendsCount={onlineFriendsCount}
              pendingFriendRequests={pendingFriendRequests}
              onSendChat={sendChat}
              onUpdateSettings={updateSettings}
              onClaimHost={claimHost}
              onStartGame={startGame}
              onAddBot={addBot}
              onKickPlayer={kickPlayer}
              onViewPlayerStats={(userId) => setViewingPlayerId(userId)}
              onOpenFriends={() => setShowFriendsModal(true)}
              onQuickAddFriend={async (userId, name) => {
                try {
                  const res = await sendFriendRequest({ userId });
                  addToast(res.message || `Friend request sent to ${name}!`, 'success');
                } catch (err) {
                  addToast(
                    err instanceof ApiError ? err.message : 'Could not send friend request.',
                    'error'
                  );
                }
              }}
            />
          </div>
        ) : (
          /* GAMEPLAY TABLE VIEW (STRICTLY NO SCROLL, 100% VIEWPORT FIT) */
          <div className="flex-1 h-full max-h-full flex flex-col justify-between p-1 sm:p-2.5 overflow-hidden min-h-0">
            {/* Top Players Row (wraps cleanly, zero horizontal overflow) + Separate Spectators Strip */}
            <div className="relative z-40 w-full max-w-4xl mx-auto flex-shrink-0">
              <div className="w-full flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 px-1 py-0.5">
                {opponentPlayers.map((opp) => {
                  const vp = voicePeerMap.get(opp.id);
                  return (
                    <OpponentView
                      key={opp.id}
                      player={opp}
                      isCurrentTurn={opp.id === gameState.currentTurnPlayerId}
                      isDealer={false}
                      turnTimeRemaining={
                        opp.id === gameState.currentTurnPlayerId
                          ? liveTurnTimeRemaining
                          : null
                      }
                      canSpectate={gameState.isEliminated || gameState.isSpectator}
                      isSpectateLocked={Boolean(gameState.spectatingPlayerId)}
                      isBeingSpectated={gameState.spectatingPlayerId === opp.id}
                      isInVoice={Boolean(vp)}
                      isVoiceMuted={Boolean(vp?.muted)}
                      isSpeaking={voice.speakingPlayerIds.includes(opp.id)}
                      canKick={gameState.isHost && !opp.isHost}
                      onKick={() =>
                        setConfirmKickPlayer({
                          id: opp.id,
                          name: opp.name,
                          isSpectator: opp.isSpectator,
                        })
                      }
                      onViewStats={opp.userId ? () => setViewingPlayerId(opp.userId!) : undefined}
                      onSpectate={() => {
                        if (!gameState.spectatingPlayerId) {
                          spectatePlayer(opp.id);
                        }
                      }}
                    />
                  );
                })}
              </div>

              {/* Separate Compact Spectators Indicator */}
              {roomSpectators.length > 0 && (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-1 px-2 text-[10px]">
                  <span className="text-sky-300/80 font-semibold whitespace-nowrap">
                    👁️ Watching:
                  </span>
                  {roomSpectators.map((spec) => {
                    const vp = voicePeerMap.get(spec.id);
                    const isSpeaking = voice.speakingPlayerIds.includes(spec.id);
                    return (
                      <span
                        key={spec.id}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full border whitespace-nowrap ${isSpeaking
                          ? 'bg-emerald-900/80 text-emerald-200 border-emerald-400 ring-1 ring-emerald-400'
                          : spec.id === gameState.myId
                            ? 'bg-sky-900/70 text-sky-200 border-sky-400/50 font-bold'
                            : 'bg-slate-900/75 text-slate-300 border-slate-700/80'
                          }`}
                      >
                        {vp && (
                          vp.muted
                            ? <MicOff className="w-2.5 h-2.5 text-rose-400" />
                            : <Mic className={`w-2.5 h-2.5 ${isSpeaking ? 'text-emerald-300' : 'text-sky-400'}`} />
                        )}
                        {spec.userId && spec.id !== gameState.myId ? (
                          <button
                            type="button"
                            onClick={() => setViewingPlayerId(spec.userId!)}
                            className="hover:underline cursor-pointer"
                            title={`View ${spec.name}'s stats`}
                          >
                            {spec.name}
                          </button>
                        ) : (
                          <span>
                            {spec.name}
                            {spec.id === gameState.myId ? ' (You)' : ''}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Floating Opponent & Spectator Chat / Animated Sticker Bubbles Overlay */}
              {opponents.some((opp) => Boolean(chatBubbles[opp.id]?.message)) && (
                <div className="absolute top-full left-0 right-0 mt-1.5 z-[70] pointer-events-none flex flex-wrap items-start justify-center gap-3 px-2">
                  {opponents
                    .filter((opp) => Boolean(chatBubbles[opp.id]?.message))
                    .map((opp) => {
                      const rawMsg = chatBubbles[opp.id].message;
                      const sticker = findStickerByMessage(rawMsg);
                      if (sticker) {
                        return (
                          <div
                            key={opp.id}
                            className="flex flex-col items-center sticker-pop"
                          >
                            <span className={`text-5xl drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)] leading-none ${sticker.anim}`}>
                              {sticker.emoji}
                            </span>
                            <span className={`mt-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r ${sticker.bg} text-slate-950 font-black text-[10px] tracking-wider shadow-lg border border-white/70`}>
                              {opp.name} · {sticker.label}
                            </span>
                          </div>
                        );
                      }
                      return (
                        <div
                          key={opp.id}
                          className="relative max-w-[230px] bg-white text-slate-950 font-bold text-xs px-3 py-1.5 rounded-2xl shadow-2xl border-2 border-indigo-500 animate-in zoom-in-95 fade-in duration-200 whitespace-normal text-center leading-tight"
                        >
                          <div className="text-[10px] font-black text-indigo-600 uppercase tracking-wide leading-none mb-0.5">
                            {opp.name}
                            {opp.isSpectator ? ' · Spec' : ''}
                          </div>
                          <div>{rawMsg}</div>
                          <div className="absolute left-1/2 -top-2 -translate-x-1/2 w-0 h-0 border-x-[6px] border-x-transparent border-b-[8px] border-b-white"></div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Central Poker Table Area (Stock, Cut Joker & Discard) */}
            <div className="relative z-10 flex-1 flex items-center justify-center min-h-0 my-auto">
              <GameTable
                stockCount={gameState.stockCount}
                cutJoker={gameState.cutJoker}
                discardTop={gameState.discardTop}
                lastDiscard={gameState.lastDiscard}
                lastAction={gameState.lastAction}
                availablePickupCards={gameState.availablePickupCards}
                turnPhase={gameState.turnPhase}
                isMyTurn={gameState.isMyTurn}
                currentTurnPlayerName={currentTurnPlayer?.name || 'Player'}
                turnTimeRemaining={liveTurnTimeRemaining}
                turnProgress={liveTurnProgress}
                quickMatchEnabled={gameState.settings.quickMatch}
                selectedCardIds={selectedCardIds}
                onDrawStock={handleDrawStock}
                onDrawDiscard={handleDrawDiscard}
                onQuickMatch={handleQuickMatch}
                isActionDisabled={!isConnected}
              />
            </div>

            {/* Bottom: Spectator / Eliminated Spectate Panel OR Player's Own Hand */}
            {gameState.isEliminated || gameState.isSpectator ? (
              <div className="relative z-40 w-full flex-shrink-0">
                <EliminatedSpectateView
                  isEliminated={gameState.isEliminated}
                  isSpectator={gameState.isSpectator}
                  myScore={myPlayer?.score ?? 0}
                  settings={gameState.settings}
                  activeOpponents={opponentPlayers.filter((o) => !o.isEliminated)}
                  spectatingPlayerId={gameState.spectatingPlayerId}
                  spectatedHand={gameState.spectatedHand}
                  spectatedHandTotal={gameState.spectatedHandTotal}
                  cutJoker={gameState.cutJoker}
                  chatMessage={chatBubbles[gameState.myId]?.message}
                  onSendChat={sendChat}
                  onSpectatePlayer={spectatePlayer}
                />
              </div>
            ) : (
              <div className="relative z-40 w-full flex-shrink-0">
                <PlayerHand
                  hand={gameState.myHand}
                  settings={gameState.settings}
                  cutJoker={gameState.cutJoker}
                  handTotal={gameState.myHandTotal}
                  myScore={myPlayer?.score ?? 0}
                  playerName={myPlayer?.name ?? playerName}
                  isHost={gameState.isHost}
                  isMyTurn={gameState.isMyTurn}
                  turnPhase={gameState.turnPhase}
                  canShow={gameState.canShow}
                  canDiscard={gameState.canDiscard}
                  discardTop={gameState.discardTop}
                  selectedCardIds={selectedCardIds}
                  chatMessage={chatBubbles[gameState.myId]?.message}
                  onSendChat={sendChat}
                  onToggleSelectCard={handleToggleSelectCard}
                  onDiscard={handleDiscard}
                  onShow={handleShow}
                  isActionDisabled={!isConnected}
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* MODALS */}
      {gameState && (gameState.status === 'round_end' || gameState.status === 'game_over') && (
        <ScoreboardModal
          status={gameState.status}
          roundResults={gameState.roundResults}
          gameWinnerId={gameState.gameWinnerId}
          cutJoker={gameState.cutJoker}
          settings={gameState.settings}
          players={gameState.players}
          canRejoin={gameState.canRejoin}
          rejoinScore={gameState.rejoinScore}
          isHost={gameState.isHost}
          onNextRound={nextRound}
          onRestartGame={restartGame}
          onRejoinGame={rejoinGame}
        />
      )}

      <HowToPlayModal
        isOpen={showHowToPlay}
        onClose={() => setShowHowToPlay(false)}
        settings={gameState?.settings || DEFAULT_SETTINGS}
      />

      <ActivityLog
        isOpen={showActivityLog}
        onClose={() => setShowActivityLog(false)}
        logs={gameState?.activityLog || []}
      />

      {authUser && (
        <>
          <ProfileModal
            isOpen={showProfileModal}
            user={authUser}
            initialStats={authStats}
            onClose={() => setShowProfileModal(false)}
            onUserUpdated={(updated) => {
              setAuthUser(updated);
              setPlayerName(updated.displayName);
              setJoinLinkNameInput(updated.displayName);
              saveStoredPlayerName(updated.displayName);
            }}
            onViewPlayerStats={(userId) => setViewingPlayerId(userId)}
            onLogout={handleLogout}
          />

          <LeaderboardModal
            isOpen={showLeaderboardModal}
            currentUserId={authUser.id}
            onClose={() => setShowLeaderboardModal(false)}
            onViewPlayerStats={(userId) => setViewingPlayerId(userId)}
          />

          <FriendsModal
            isOpen={showFriendsModal}
            currentUserId={authUser.id}
            currentRoomCode={roomCode}
            onClose={() => setShowFriendsModal(false)}
            onJoinRoom={handleJoinRoomByCode}
            onViewPlayerStats={(userId) => setViewingPlayerId(userId)}
            onBadgeChange={handleFriendsBadgeChange}
          />

          <PlayerStatsModal
            userId={viewingPlayerId}
            currentRoomCode={roomCode}
            onClose={() => setViewingPlayerId(null)}
          />
        </>
      )}

      {/* Host Manage Players Modal */}
      {showManagePlayers && gameState && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-3 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 sm:p-5 flex flex-col max-h-[85dvh]">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
              <div className="flex items-center space-x-2">
                <Users className="w-5 h-5 text-amber-400" />
                <h3 className="font-black text-base text-white">
                  Manage Players ({gameState.players.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowManagePlayers(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {gameState.players.map((p) => {
                const isMe = p.id === gameState.myId;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${isMe
                      ? 'bg-indigo-950/40 border-indigo-500/40'
                      : 'bg-slate-800/70 border-slate-700/60'
                      }`}
                  >
                    <div className="min-w-0 flex flex-col">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`w-2 h-2 rounded-full flex-shrink-0 ${p.connected ? 'bg-emerald-400' : 'bg-red-500'
                            }`}
                        />
                        {p.userId && !isMe ? (
                          <button
                            type="button"
                            onClick={() => setViewingPlayerId(p.userId!)}
                            className="font-bold text-sm text-white hover:text-emerald-300 hover:underline truncate max-w-[150px] text-left cursor-pointer"
                            title={`View ${p.name}'s stats`}
                          >
                            {p.name}
                          </button>
                        ) : (
                          <span className="font-bold text-sm text-white truncate max-w-[150px]">
                            {p.name} {isMe && '(You)'}
                          </span>
                        )}
                        {p.isBot && (
                          <span className="text-[9px] font-black bg-sky-500/20 text-sky-300 border border-sky-400/50 px-1.5 py-0.5 rounded">
                            BOT
                          </span>
                        )}
                        {p.isHost && (
                          <span className="text-[9px] font-black bg-amber-500 text-slate-950 px-1.5 py-0.5 rounded">
                            HOST
                          </span>
                        )}
                        {p.isSpectator && (
                          <span className="text-[9px] font-bold bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded">
                            Spectator
                          </span>
                        )}
                        {p.isEliminated && (
                          <span className="text-[9px] font-black bg-red-600/80 text-white px-1.5 py-0.5 rounded">
                            OUT
                          </span>
                        )}
                        {!p.connected && (
                          <span className="text-[9px] font-bold bg-rose-950 text-rose-300 border border-rose-500/40 px-1.5 py-0.5 rounded">
                            Offline
                          </span>
                        )}
                      </div>
                      {!p.isSpectator && (
                        <span className="text-[11px] text-slate-400 mt-0.5">
                          Score: <strong className="text-amber-400 font-mono">{p.score} pts</strong>
                          {gameState.status === 'playing' && !p.isEliminated && (
                            <span className="ml-2">Cards: {p.cardCount}</span>
                          )}
                        </span>
                      )}
                    </div>

                    {gameState.isHost && !p.isHost && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmKickPlayer({
                            id: p.id,
                            name: p.name,
                            isSpectator: p.isSpectator,
                          })
                        }
                        className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/50 text-xs font-bold transition active:scale-95 cursor-pointer flex-shrink-0"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Remove Player Modal */}
      {confirmKickPlayer && gameState && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm bg-slate-900 border border-rose-500/50 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-10 h-10 rounded-full bg-rose-500/20 border border-rose-400/50 flex items-center justify-center flex-shrink-0">
                <UserX className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <h4 className="text-base font-black text-white">
                  Remove {confirmKickPlayer.name}?
                </h4>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  {confirmKickPlayer.isSpectator
                    ? 'They will be disconnected from watching this room.'
                    : gameState.status === 'playing'
                      ? 'Their cards will return to the deck and play will continue with the remaining players.'
                      : 'They will be removed from the game room.'}
                </p>
                {!confirmKickPlayer.isSpectator &&
                  (gameState.status === 'playing' || gameState.status === 'round_end') &&
                  gameState.players.filter(
                    (p) => !p.isSpectator && !p.isEliminated && p.id !== confirmKickPlayer.id
                  ).length < 2 && (
                    <p className="text-[11px] font-semibold text-amber-300 mt-1.5">
                      Fewer than 2 active players will remain, so the match will end.
                    </p>
                  )}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmKickPlayer(null)}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  kickPlayer(confirmKickPlayer.id);
                  setConfirmKickPlayer(null);
                  if (gameState.players.length <= 2) {
                    setShowManagePlayers(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow transition active:scale-95 cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;

