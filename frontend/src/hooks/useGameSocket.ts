import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClientMessage,
  GameSettings,
  PersonalizedGameState,
  ServerMessage,
  VoicePeerState,
  VoiceSignal,
} from 'shared';
import {
  clearStoredSession,
  getStoredPlayerName,
  getStoredSession,
  saveStoredPlayerName,
  saveStoredSession,
} from '../utils/session';

export interface ToastMessage {
  id: string;
  message: string;
  variant?: 'info' | 'success' | 'warning' | 'error';
  timestamp: number;
}

export interface ChatBubble {
  playerId: string;
  playerName: string;
  message: string;
  timestamp: number;
}

export function useGameSocket(roomCode: string | null, enabled = true) {
  const [gameState, setGameState] = useState<PersonalizedGameState | null>(null);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [chatBubbles, setChatBubbles] = useState<Record<string, ChatBubble>>({});
  const [voicePeers, setVoicePeers] = useState<VoicePeerState[]>([]);
  const [nameConflict, setNameConflict] = useState<{
    playerName: string;
    existingPlayerId: string;
    isExistingConnected: boolean;
  } | null>(null);
  const [takenOverMessage, setTakenOverMessage] = useState<string | null>(null);
  const [kickedMessage, setKickedMessage] = useState<string | null>(null);
  const voiceSignalListenersRef = useRef<
    Set<(fromPlayerId: string, signal: VoiceSignal) => void>
  >(new Set());

  const subscribeVoiceSignal = useCallback(
    (listener: (fromPlayerId: string, signal: VoiceSignal) => void) => {
      voiceSignalListenersRef.current.add(listener);
      return () => {
        voiceSignalListenersRef.current.delete(listener);
      };
    },
    []
  );

  const socketRef = useRef<WebSocket | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const connectRef = useRef<() => void>(() => {});
  const seqRef = useRef<number>(1);
  const mountedRef = useRef<boolean>(true);

  const addToast = useCallback(
    (message: string, variant: 'info' | 'success' | 'warning' | 'error' = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      setToasts((prev) => [...prev.slice(-4), { id, message, variant, timestamp: Date.now() }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    []
  );

  const getWebSocketUrl = useCallback((code: string) => {
    const rawEnv = import.meta.env.VITE_WS_URL as string | undefined;
    if (rawEnv && rawEnv.trim()) {
      let base = rawEnv.trim();
      if (base.startsWith('http://')) {
        base = 'ws://' + base.slice(7);
      } else if (base.startsWith('https://')) {
        base = 'wss://' + base.slice(8);
      }
      base = base.replace(/\/+$/, '');
      return `${base}/ws/${code.toUpperCase()}`;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    // If local dev on port 5173 without proxy, default worker is at 8787
    if (window.location.port === '5173') {
      return `${protocol}//${window.location.hostname}:8787/ws/${code.toUpperCase()}`;
    }
    return `${protocol}//${window.location.host}/ws/${code.toUpperCase()}`;
  }, []);

  const send = useCallback(
    (msg: ClientMessage) => {
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify(msg));
      } else if (msg.type !== 'ping') {
        addToast('Connection lost — reconnecting...', 'warning');
        connectRef.current();
      }
    },
    [addToast]
  );

  const connect = useCallback(() => {
    if (!roomCode || !enabled) return;
    if (socketRef.current && (socketRef.current.readyState === WebSocket.OPEN || socketRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    setIsConnecting(true);
    setErrorMessage(null);

    const wsUrl = getWebSocketUrl(roomCode);
    const ws = new WebSocket(wsUrl);
    socketRef.current = ws;

    ws.onopen = () => {
      if (!mountedRef.current) return;
      setIsConnected(true);
      setIsConnecting(false);

      // Start ping heartbeat
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 15000);

      // Check if we have an existing session token to automatically rejoin seat
      const session = getStoredSession(roomCode);
      const storedName = getStoredPlayerName() || 'Player';
      if (session && session.sessionToken) {
        ws.send(
          JSON.stringify({
            type: 'join',
            roomCode: roomCode.toUpperCase(),
            playerName: storedName,
            sessionToken: session.sessionToken,
          })
        );
      }
    };

    ws.onmessage = (event) => {
      if (!mountedRef.current) return;
      try {
        const msg: ServerMessage = JSON.parse(event.data);
        if (msg.type === 'sync') {
          setGameState(msg.state);
        } else if (msg.type === 'joined') {
          setNameConflict(null);
          setTakenOverMessage(null);
          setKickedMessage(null);
          setMyPlayerId(msg.playerId);
          saveStoredSession({
            playerId: msg.playerId,
            sessionToken: msg.sessionToken,
            roomCode: msg.roomCode,
          });
        } else if (msg.type === 'name_conflict') {
          setNameConflict({
            playerName: msg.playerName,
            existingPlayerId: msg.existingPlayerId,
            isExistingConnected: msg.isExistingConnected,
          });
        } else if (msg.type === 'session_taken_over') {
          // Stop reconnecting & clear session so the new device keeps full control
          if (roomCode) {
            clearStoredSession(roomCode);
          }
          if (reconnectTimeoutRef.current) {
            clearTimeout(reconnectTimeoutRef.current);
            reconnectTimeoutRef.current = null;
          }
          if (pingIntervalRef.current) {
            clearInterval(pingIntervalRef.current);
            pingIntervalRef.current = null;
          }
          const ws = socketRef.current;
          socketRef.current = null;
          if (ws) {
            try {
              ws.close(4001, 'Taken over');
            } catch {}
          }
          setIsConnected(false);
          setIsConnecting(false);
          setGameState(null);
          setMyPlayerId(null);
          setVoicePeers([]);
          setTakenOverMessage(msg.message);
        } else if (msg.type === 'kicked') {
          // Stop reconnecting & clear session when removed by host
          if (roomCode) {
            clearStoredSession(roomCode);
          }
          if (reconnectTimeoutRef.current) {
            clearTimeout(reconnectTimeoutRef.current);
            reconnectTimeoutRef.current = null;
          }
          if (pingIntervalRef.current) {
            clearInterval(pingIntervalRef.current);
            pingIntervalRef.current = null;
          }
          const ws = socketRef.current;
          socketRef.current = null;
          if (ws) {
            try {
              ws.close(4002, 'Kicked by host');
            } catch {}
          }
          setIsConnected(false);
          setIsConnecting(false);
          setGameState(null);
          setMyPlayerId(null);
          setVoicePeers([]);
          setKickedMessage(msg.message);
        } else if (msg.type === 'error') {
          setErrorMessage(msg.message);
          addToast(msg.message, 'error');
        } else if (msg.type === 'toast') {
          addToast(msg.message, msg.variant || 'info');
        } else if (msg.type === 'voice_peers') {
          setVoicePeers(msg.peers);
        } else if (msg.type === 'voice_signal') {
          // Dispatch imperatively so React batching never drops rapid offer/answer/ICE bursts
          for (const listener of voiceSignalListenersRef.current) {
            try {
              listener(msg.fromPlayerId, msg.signal);
            } catch {}
          }
        } else if (msg.type === 'chat_bubble') {
          setChatBubbles((prev) => ({
            ...prev,
            [msg.playerId]: {
              playerId: msg.playerId,
              playerName: msg.playerName,
              message: msg.message,
              timestamp: msg.timestamp,
            },
          }));
          const removeTime = msg.timestamp;
          window.setTimeout(() => {
            setChatBubbles((prev) => {
              if (prev[msg.playerId]?.timestamp === removeTime) {
                const next = { ...prev };
                delete next[msg.playerId];
                return next;
              }
              return prev;
            });
          }, 4500);
        }
      } catch {}
    };

    ws.onclose = () => {
      if (!mountedRef.current || socketRef.current !== ws) return;
      setIsConnected(false);
      setIsConnecting(false);
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);

      // Attempt reconnection after 2.5s
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = window.setTimeout(() => {
        if (mountedRef.current && roomCode && enabled) {
          connect();
        }
      }, 2500);
    };

    ws.onerror = () => {
      if (!mountedRef.current) return;
      setIsConnected(false);
      setIsConnecting(false);
    };
  }, [roomCode, enabled, getWebSocketUrl, addToast]);

  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  useEffect(() => {
    mountedRef.current = true;
    if (roomCode && enabled) {
      connect();
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && roomCode && enabled) {
        const ws = socketRef.current;
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          connect();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
    };
  }, [roomCode, enabled, connect]);

  // Client intent actions
  const join = useCallback(
    (playerName: string, asSpectator = false, joinMode?: 'takeover' | 'spectate') => {
      saveStoredPlayerName(playerName);
      const session = roomCode && !joinMode ? getStoredSession(roomCode) : null;
      send({
        type: 'join',
        roomCode: (roomCode || '').toUpperCase(),
        playerName,
        sessionToken: session?.sessionToken,
        asSpectator,
        ...(joinMode ? { joinMode } : {}),
      });
    },
    [roomCode, send]
  );

  const clearNameConflict = useCallback(() => {
    setNameConflict(null);
  }, []);

  const clearTakenOver = useCallback(() => {
    setTakenOverMessage(null);
  }, []);

  const clearKicked = useCallback(() => {
    setKickedMessage(null);
  }, []);

  const rejoinGame = useCallback(() => {
    send({ type: 'rejoin_game' });
  }, [send]);

  const updateSettings = useCallback(
    (settings: Partial<GameSettings>) => {
      send({ type: 'update_settings', settings });
    },
    [send]
  );

  const startGame = useCallback(() => {
    send({ type: 'start_game' });
  }, [send]);

  const nextRound = useCallback(() => {
    send({ type: 'next_round' });
  }, [send]);

  const restartGame = useCallback(() => {
    send({ type: 'restart_game' });
  }, [send]);

  const addBot = useCallback(() => {
    send({ type: 'add_bot' });
  }, [send]);

  const kickPlayer = useCallback(
    (playerId: string) => {
      send({ type: 'kick_player', playerId });
    },
    [send]
  );

  const discardCards = useCallback(
    (cardIds: string[]) => {
      const seq = seqRef.current++;
      send({ type: 'discard', cardIds, seq });
    },
    [send]
  );

  const drawCard = useCallback(
    (source: 'stock' | 'discard', discardCardId?: string) => {
      const seq = seqRef.current++;
      send({ type: 'draw', source, discardCardId, seq });
    },
    [send]
  );

  const callShow = useCallback(() => {
    const seq = seqRef.current++;
    send({ type: 'show', seq });
  }, [send]);

  const quickMatchDiscard = useCallback(
    (cardIds: string[]) => {
      const seq = seqRef.current++;
      send({ type: 'quick_match_discard', cardIds, seq });
    },
    [send]
  );

  const claimHost = useCallback(() => {
    send({ type: 'claim_host' });
  }, [send]);

  const sendChat = useCallback(
    (message: string) => {
      if (!message || !message.trim()) return;
      send({ type: 'chat', message: message.trim() });
    },
    [send]
  );

  const pingNow = useCallback(() => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'ping' }));
    }
  }, []);

  const spectatePlayer = useCallback(
    (targetPlayerId: string | null) => {
      send({ type: 'spectate_player', targetPlayerId });
    },
    [send]
  );

  const toggleAllowSpectate = useCallback(
    (allow: boolean) => {
      send({ type: 'toggle_allow_spectate', allow });
    },
    [send]
  );

  const sendVoiceJoin = useCallback(() => {
    send({ type: 'voice_join' });
  }, [send]);

  const sendVoiceLeave = useCallback(() => {
    send({ type: 'voice_leave' });
  }, [send]);

  const sendVoiceMute = useCallback(
    (muted: boolean) => {
      send({ type: 'voice_mute', muted });
    },
    [send]
  );

  const sendVoiceSignal = useCallback(
    (targetPlayerId: string, signal: VoiceSignal) => {
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({ type: 'voice_signal', targetPlayerId, signal }));
      }
    },
    []
  );

  const leaveRoom = useCallback(() => {
    const ws = socketRef.current;
    socketRef.current = null;
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    if (pingIntervalRef.current) {
      clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'leave_room' }));
    }
    if (roomCode) {
      clearStoredSession(roomCode);
    }
    if (ws) {
      window.setTimeout(() => {
        try {
          ws.close(1000, 'Left room');
        } catch {}
      }, 50);
    }
    setIsConnected(false);
    setIsConnecting(false);
    setGameState(null);
    setMyPlayerId(null);
    setChatBubbles({});
    setVoicePeers([]);
    setNameConflict(null);
    setTakenOverMessage(null);
    setKickedMessage(null);
  }, [roomCode]);

  return {
    gameState,
    isConnected,
    isConnecting,
    errorMessage,
    toasts,
    chatBubbles,
    voicePeers,
    nameConflict,
    takenOverMessage,
    kickedMessage,
    clearNameConflict,
    clearTakenOver,
    clearKicked,
    subscribeVoiceSignal,
    myPlayerId,
    addToast,
    join,
    updateSettings,
    claimHost,
    startGame,
    nextRound,
    restartGame,
    rejoinGame,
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
    leaveRoom,
    sendChat,
    pingNow,
    reconnect: connect,
  };
}

