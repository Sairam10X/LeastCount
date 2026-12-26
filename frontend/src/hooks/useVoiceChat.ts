import { useCallback, useEffect, useRef, useState } from 'react';
import { VoicePeerState, VoiceSignal } from 'shared';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

const SPEAKING_THRESHOLD = 18; // RMS/average frequency threshold (0..255)

interface UseVoiceChatOptions {
  myPlayerId: string | null;
  voicePeers: VoicePeerState[];
  sendVoiceJoin: () => void;
  sendVoiceLeave: () => void;
  sendVoiceMute: (muted: boolean) => void;
  sendVoiceSignal: (targetPlayerId: string, signal: VoiceSignal) => void;
  incomingSignal: { fromPlayerId: string; signal: VoiceSignal; nonce: number } | null;
  onToast?: (message: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
}

interface AnalyserEntry {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  data: Uint8Array<ArrayBuffer>;
}

export function useVoiceChat({
  myPlayerId,
  voicePeers,
  sendVoiceJoin,
  sendVoiceLeave,
  sendVoiceMute,
  sendVoiceSignal,
  incomingSignal,
  onToast,
}: UseVoiceChatOptions) {
  const [isInVoice, setIsInVoice] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isVoiceBusy, setIsVoiceBusy] = useState(false);
  const [speakingPlayerIds, setSpeakingPlayerIds] = useState<string[]>([]);

  const isInVoiceRef = useRef(false);
  const isMutedRef = useRef(false);
  const myIdRef = useRef<string | null>(myPlayerId);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, AnalyserEntry>>(new Map());
  const speakingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    myIdRef.current = myPlayerId;
  }, [myPlayerId]);

  useEffect(() => {
    isInVoiceRef.current = isInVoice;
  }, [isInVoice]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const removeAnalyser = useCallback((peerId: string) => {
    const entry = analysersRef.current.get(peerId);
    if (entry) {
      try {
        entry.source.disconnect();
      } catch {}
      analysersRef.current.delete(peerId);
    }
  }, []);

  const attachAnalyser = useCallback(
    (peerId: string, stream: MediaStream) => {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      removeAnalyser(peerId);
      try {
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.6;
        source.connect(analyser);
        const data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        analysersRef.current.set(peerId, { source, analyser, data });
      } catch {
        // Ignore analyser failures on restricted platforms
      }
    },
    [removeAnalyser]
  );

  const closePeerConnection = useCallback(
    (peerId: string) => {
      const pc = pcsRef.current.get(peerId);
      if (pc) {
        try {
          pc.ontrack = null;
          pc.onicecandidate = null;
          pc.onconnectionstatechange = null;
          pc.close();
        } catch {}
        pcsRef.current.delete(peerId);
      }

      const audioEl = audioElsRef.current.get(peerId);
      if (audioEl) {
        try {
          audioEl.pause();
          audioEl.srcObject = null;
          audioEl.remove();
        } catch {}
        audioElsRef.current.delete(peerId);
      }

      pendingIceRef.current.delete(peerId);
      removeAnalyser(peerId);
    },
    [removeAnalyser]
  );

  const cleanupAll = useCallback(() => {
    for (const peerId of Array.from(pcsRef.current.keys())) {
      closePeerConnection(peerId);
    }

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {}
      }
      localStreamRef.current = null;
    }

    removeAnalyser('__self__');

    if (speakingTimerRef.current !== null) {
      window.clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }

    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }

    setSpeakingPlayerIds([]);
  }, [closePeerConnection, removeAnalyser]);

  const flushPendingIce = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(peerId);
    if (!queued || queued.length === 0) return;
    pendingIceRef.current.delete(peerId);
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(cand);
      } catch {}
    }
  }, []);

  const createPeerConnection = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = pcsRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcsRef.current.set(peerId, pc);

      // Add local audio tracks
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getAudioTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendVoiceSignal(peerId, {
            kind: 'ice',
            candidate: {
              candidate: event.candidate.candidate,
              sdpMid: event.candidate.sdpMid,
              sdpMLineIndex: event.candidate.sdpMLineIndex,
            },
          });
        }
      };

      pc.ontrack = (event) => {
        const remoteStream = event.streams[0] || new MediaStream([event.track]);
        let audioEl = audioElsRef.current.get(peerId);
        if (!audioEl) {
          audioEl = document.createElement('audio');
          audioEl.autoplay = true;
          audioEl.setAttribute('playsinline', 'true');
          audioEl.style.display = 'none';
          document.body.appendChild(audioEl);
          audioElsRef.current.set(peerId, audioEl);
        }
        audioEl.srcObject = remoteStream;
        audioEl.play().catch(() => {
          // iOS may defer playback until next tap; user gesture on join usually permits it
        });
        attachAnalyser(peerId, remoteStream);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeerConnection(peerId);
        }
      };

      return pc;
    },
    [attachAnalyser, closePeerConnection, sendVoiceSignal]
  );

  // Sync peer connections whenever room voice roster updates
  useEffect(() => {
    if (!isInVoice || !myPlayerId) return;

    const remotePeerIds = new Set(
      voicePeers.filter((p) => p.playerId !== myPlayerId).map((p) => p.playerId)
    );

    // Close connections for peers who left voice
    for (const existingPeerId of Array.from(pcsRef.current.keys())) {
      if (!remotePeerIds.has(existingPeerId)) {
        closePeerConnection(existingPeerId);
      }
    }

    // Create connections for new peers; peer with higher ID initiates offer to avoid glare
    for (const peerId of remotePeerIds) {
      if (pcsRef.current.has(peerId)) continue;
      const pc = createPeerConnection(peerId);
      if (myPlayerId > peerId) {
        (async () => {
          try {
            const offer = await pc.createOffer({ offerToReceiveAudio: true });
            await pc.setLocalDescription(offer);
            if (pc.localDescription?.sdp) {
              sendVoiceSignal(peerId, { kind: 'offer', sdp: pc.localDescription.sdp });
            }
          } catch {}
        })();
      }
    }
  }, [isInVoice, myPlayerId, voicePeers, createPeerConnection, closePeerConnection, sendVoiceSignal]);

  // Handle incoming WebRTC SDP / ICE signals
  useEffect(() => {
    if (!incomingSignal || !isInVoiceRef.current) return;
    const { fromPlayerId, signal } = incomingSignal;
    if (!fromPlayerId || fromPlayerId === myIdRef.current) return;

    (async () => {
      try {
        if (signal.kind === 'offer') {
          const pc = createPeerConnection(fromPlayerId);
          await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
          await flushPendingIce(fromPlayerId, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription?.sdp) {
            sendVoiceSignal(fromPlayerId, { kind: 'answer', sdp: pc.localDescription.sdp });
          }
        } else if (signal.kind === 'answer') {
          const pc = pcsRef.current.get(fromPlayerId);
          if (!pc) return;
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
            await flushPendingIce(fromPlayerId, pc);
          }
        } else if (signal.kind === 'ice') {
          const pc = createPeerConnection(fromPlayerId);
          const candInit: RTCIceCandidateInit = {
            candidate: signal.candidate.candidate,
            sdpMid: signal.candidate.sdpMid ?? undefined,
            sdpMLineIndex: signal.candidate.sdpMLineIndex ?? undefined,
          };
          if (pc.remoteDescription && pc.remoteDescription.type) {
            await pc.addIceCandidate(candInit);
          } else {
            const list = pendingIceRef.current.get(fromPlayerId) || [];
            list.push(candInit);
            pendingIceRef.current.set(fromPlayerId, list);
          }
        }
      } catch {
        // Ignore transient signaling race errors
      }
    })();
  }, [incomingSignal, createPeerConnection, flushPendingIce, sendVoiceSignal]);

  const startSpeakingDetector = useCallback(() => {
    if (speakingTimerRef.current !== null) {
      window.clearInterval(speakingTimerRef.current);
    }
    speakingTimerRef.current = window.setInterval(() => {
      const active: string[] = [];
      for (const [id, entry] of analysersRef.current.entries()) {
        if (id === '__self__' && isMutedRef.current) continue;
        entry.analyser.getByteFrequencyData(entry.data);
        let sum = 0;
        for (let i = 0; i < entry.data.length; i++) {
          sum += entry.data[i];
        }
        const avg = sum / entry.data.length;
        if (avg >= SPEAKING_THRESHOLD) {
          const realId = id === '__self__' ? myIdRef.current : id;
          if (realId) active.push(realId);
        }
      }
      setSpeakingPlayerIds((prev) => {
        if (prev.length === active.length && prev.every((v, i) => v === active[i])) {
          return prev;
        }
        return active;
      });
    }, 150);
  }, []);

  const joinVoice = useCallback(async () => {
    if (isInVoiceRef.current || isVoiceBusy) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onToast?.('Microphone is not available in this browser (requires HTTPS).', 'error');
      return;
    }

    setIsVoiceBusy(true);
    try {
      // Create & resume AudioContext inside user gesture (required by iOS Safari)
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx && !audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        await audioCtxRef.current.resume().catch(() => {});
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      localStreamRef.current = stream;
      attachAnalyser('__self__', stream);
      startSpeakingDetector();

      setIsMuted(false);
      setIsInVoice(true);
      sendVoiceJoin();
      onToast?.('Voice chat joined — mic is live!', 'success');
    } catch (err) {
      cleanupAll();
      const message =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Please allow mic access.'
          : 'Could not start voice chat.';
      onToast?.(message, 'error');
    } finally {
      setIsVoiceBusy(false);
    }
  }, [attachAnalyser, cleanupAll, isVoiceBusy, onToast, sendVoiceJoin, startSpeakingDetector]);

  const leaveVoice = useCallback(() => {
    if (!isInVoiceRef.current && !localStreamRef.current) return;
    cleanupAll();
    setIsInVoice(false);
    setIsMuted(false);
    sendVoiceLeave();
  }, [cleanupAll, sendVoiceLeave]);

  const toggleMute = useCallback(() => {
    if (!isInVoiceRef.current || !localStreamRef.current) return;
    const nextMuted = !isMutedRef.current;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setIsMuted(nextMuted);
    sendVoiceMute(nextMuted);
  }, [sendVoiceMute]);

  // Leave voice automatically if playerId becomes null (e.g. left room)
  useEffect(() => {
    if (!myPlayerId && isInVoiceRef.current) {
      cleanupAll();
      setIsInVoice(false);
      setIsMuted(false);
    }
  }, [myPlayerId, cleanupAll]);

  // Ensure tracks/audio elements are always cleaned up on unmount
  useEffect(() => {
    return () => {
      cleanupAll();
    };
  }, [cleanupAll]);

  return {
    isInVoice,
    isMuted,
    isVoiceBusy,
    speakingPlayerIds,
    joinVoice,
    leaveVoice,
    toggleMute,
  };
}
