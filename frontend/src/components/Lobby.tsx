import React, { useEffect, useState } from 'react';
import { GameSettings, PlayerPublic, VoicePeerState } from 'shared';
import { QRCodeSVG } from 'qrcode.react';
import {
  Bot,
  Check,
  Copy,
  Crown,
  MessageSquare,
  Mic,
  MicOff,
  Play,
  QrCode,
  Send,
  Settings as SettingsIcon,
  ShieldAlert,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';

interface LobbyProps {
  roomCode: string;
  players: PlayerPublic[];
  settings: GameSettings;
  isHost: boolean;
  myPlayerId: string | null;
  chatBubbles?: Record<string, { message: string; timestamp: number }>;
  voicePeers?: VoicePeerState[];
  speakingPlayerIds?: string[];
  onlineFriendsCount?: number;
  pendingFriendRequests?: number;
  onSendChat?: (message: string) => void;
  onUpdateSettings: (settings: Partial<GameSettings>) => void;
  onStartGame: () => void;
  onAddBot?: () => void;
  onKickPlayer: (playerId: string) => void;
  onViewPlayerStats?: (userId: string) => void;
  onOpenFriends?: () => void;
  onQuickAddFriend?: (userId: string, name: string) => void;
  onClaimHost?: () => void;
}

export const Lobby: React.FC<LobbyProps> = ({
  roomCode,
  players,
  settings,
  isHost,
  myPlayerId,
  chatBubbles,
  voicePeers = [],
  speakingPlayerIds = [],
  onlineFriendsCount = 0,
  pendingFriendRequests = 0,
  onSendChat,
  onUpdateSettings,
  onStartGame,
  onAddBot,
  onKickPlayer,
  onViewPlayerStats,
  onOpenFriends,
  onQuickAddFriend,
  onClaimHost,
}) => {
  const [copied, setCopied] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [lobbyChatText, setLobbyChatText] = useState('');

  // Local optimistic state so dropdowns change instantly on click
  const [localSettings, setLocalSettings] = useState<GameSettings>(settings);
  const presetTargets = [50, 100, 150, 200];
  const [isCustomTarget, setIsCustomTarget] = useState<boolean>(
    () => !settings.singleRoundMode && !presetTargets.includes(settings.gameTargetScore)
  );

  useEffect(() => {
    setLocalSettings(settings);
    if (!settings.singleRoundMode && !presetTargets.includes(settings.gameTargetScore)) {
      setIsCustomTarget(true);
    }
  }, [settings]);

  const handleSettingChange = (partial: Partial<GameSettings>) => {
    setLocalSettings((prev) => ({ ...prev, ...partial }));
    onUpdateSettings(partial);
  };

  const shareableUrl = `${window.location.origin}/room/${roomCode}`;

  const copyLink = async () => {
    let success = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(shareableUrl);
        success = true;
      }
    } catch {
      success = false;
    }

    if (!success) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = shareableUrl;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '0';
        textarea.setAttribute('readonly', '');
        document.body.appendChild(textarea);
        textarea.select();
        textarea.setSelectionRange(0, shareableUrl.length);
        success = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        success = false;
      }
    }

    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      window.prompt('Copy this invite link:', shareableUrl);
    }
  };

  const activePlayers = players.filter((p) => !p.isSpectator);
  const canStart = activePlayers.length >= 2;

  return (
    <div className="w-full max-w-4xl mx-auto p-3 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 animate-fade-in overflow-x-hidden">
      {/* LEFT COLUMN: Room Code, Players List & Controls */}
      <div className="lg:col-span-6 flex flex-col space-y-4">
        {/* Room Code Card */}
        <div className="bg-slate-900/90 border border-slate-700/80 rounded-2xl p-5 shadow-xl">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs uppercase font-extrabold text-slate-400 tracking-wider">
              Room Code
            </span>
            <div className="flex items-center flex-wrap gap-1.5">
              {onOpenFriends && (
                <button
                  type="button"
                  onClick={onOpenFriends}
                  className="relative flex items-center space-x-1 text-xs bg-emerald-600/20 hover:bg-emerald-600 text-emerald-200 hover:text-white px-2.5 py-1 rounded-lg border border-emerald-500/50 font-semibold transition active:scale-95 cursor-pointer"
                  title="View, add, or invite friends"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Friends</span>
                  {onlineFriendsCount > 0 && (
                    <span className="text-[10px] font-bold bg-emerald-500/30 text-emerald-100 px-1 rounded-full leading-4">
                      {onlineFriendsCount}
                    </span>
                  )}
                  {pendingFriendRequests > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 bg-rose-500 text-white text-[9px] font-black px-1 rounded-full min-w-[16px] text-center leading-4">
                      {pendingFriendRequests}
                    </span>
                  )}
                </button>
              )}
              <button
                onClick={() => setShowQR(!showQR)}
                className="flex items-center space-x-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 px-2.5 py-1 rounded-lg border border-slate-700 transition cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>QR</span>
              </button>
              <button
                onClick={copyLink}
                className="flex items-center space-x-1 text-xs bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-1 rounded-lg shadow transition active:scale-95 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied!' : 'Copy Link'}</span>
              </button>
            </div>
          </div>

          <div className="mt-2 flex items-baseline space-x-3">
            <span className="text-3xl sm:text-4xl font-mono font-black tracking-widest text-emerald-400">
              {roomCode}
            </span>
            <span className="text-xs text-slate-400 hidden sm:inline">
              Share link or code with friends
            </span>
          </div>

          {/* QR Code Modal / Drawer */}
          {showQR && (
            <div className="mt-4 p-4 bg-white rounded-xl flex flex-col items-center justify-center space-y-2 text-slate-900 animate-in fade-in zoom-in-95">
              <QRCodeSVG value={shareableUrl} size={160} />
              <span className="text-xs font-semibold text-slate-600">
                Scan on phone or tablet to join
              </span>
              <span className="text-[11px] font-mono text-slate-500 break-all text-center select-all">
                {shareableUrl}
              </span>
            </div>
          )}
        </div>

        {/* Players List Card */}
        <div className="bg-slate-900/90 border border-slate-700/80 rounded-2xl p-5 shadow-xl flex-1 flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3 mb-3 flex-wrap">
            <div className="flex items-center space-x-2">
              <Users className="w-5 h-5 text-indigo-400" />
              <h3 className="font-bold text-sm sm:text-base text-white">
                Joined Players ({activePlayers.length}/{localSettings.maxPlayers})
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {isHost && onAddBot && activePlayers.length < localSettings.maxPlayers && (
                <button
                  type="button"
                  onClick={onAddBot}
                  className="flex items-center space-x-1 text-xs font-bold bg-sky-600/25 hover:bg-sky-600 text-sky-200 hover:text-white px-2.5 py-1 rounded-lg border border-sky-400/50 transition active:scale-95 cursor-pointer"
                  title="Add a computer bot player"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>+ Add Bot</span>
                </button>
              )}
              {activePlayers.length < 2 && (
                <span className="text-[11px] text-amber-400 animate-pulse font-medium">
                  Need 2+
                </span>
              )}
            </div>
          </div>

          {/* Bot Practice Notice */}
          {activePlayers.some((p) => p.isBot) && (
            <div className="mb-2.5 px-2.5 py-1.5 rounded-lg bg-sky-950/60 border border-sky-500/40 text-sky-200 text-[11px] font-medium flex items-center space-x-1.5">
              <Bot className="w-3.5 h-3.5 text-sky-300 flex-shrink-0" />
              <span>Bot match — results will not be counted in stats or leaderboard.</span>
            </div>
          )}

          <div className="space-y-2 flex-1 overflow-y-auto max-h-[300px] pr-1">
            {players.map((p) => {
              const isMe = p.id === myPlayerId;
              const voicePeer = voicePeers.find((vp) => vp.playerId === p.id);
              const isSpeaking = speakingPlayerIds.includes(p.id);
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between p-2.5 rounded-xl border transition ${isSpeaking
                      ? 'bg-emerald-950/40 border-emerald-400/70'
                      : isMe
                        ? 'bg-indigo-950/40 border-indigo-500/50'
                        : 'bg-slate-800/60 border-slate-700/50'
                    }`}
                >
                  <div className="flex items-center space-x-2.5">
                    {p.connected ? (
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400" />
                    ) : (
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                    )}
                    {onViewPlayerStats && p.userId && !isMe ? (
                      <button
                        type="button"
                        onClick={() => onViewPlayerStats(p.userId!)}
                        className="font-semibold text-sm text-white hover:text-emerald-300 hover:underline cursor-pointer"
                        title={`View ${p.name}'s stats`}
                      >
                        {p.name}
                      </button>
                    ) : (
                      <span className="font-semibold text-sm text-white">
                        {p.name} {isMe && '(You)'}
                      </span>
                    )}
                    {voicePeer && (
                      voicePeer.muted ? (
                        <span title="Muted"><MicOff className="w-3.5 h-3.5 text-rose-400" /></span>
                      ) : (
                        <span title={isSpeaking ? 'Speaking' : 'In voice'}><Mic className={`w-3.5 h-3.5 ${isSpeaking ? 'text-emerald-400 animate-pulse' : 'text-sky-400'}`} /></span>
                      )
                    )}
                    {p.isBot && (
                      <span className="flex items-center space-x-1 text-[10px] bg-sky-500/20 text-sky-300 border border-sky-400/50 font-black px-1.5 py-0.5 rounded">
                        <Bot className="w-3 h-3" />
                        <span>BOT</span>
                      </span>
                    )}
                    {p.isHost && (
                      <span className="flex items-center space-x-1 text-[10px] bg-amber-500 text-slate-950 font-black px-1.5 py-0.5 rounded">
                        <Crown className="w-3 h-3" />
                        <span>HOST</span>
                      </span>
                    )}
                    {p.isSpectator && (
                      <span className="text-[10px] bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded">
                        Spectator
                      </span>
                    )}

                    {/* Speech / Message Bubble in Lobby */}
                    {chatBubbles && chatBubbles[p.id] && (
                      <div className="flex items-center space-x-1 bg-white text-slate-950 font-bold text-[11px] px-2 py-0.5 rounded-full shadow border border-indigo-400 animate-in zoom-in-95 fade-in duration-150">
                        <span>💬</span>
                        <span className="truncate max-w-[130px]">{chatBubbles[p.id].message}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center space-x-1 flex-shrink-0">
                    {onQuickAddFriend && p.userId && !p.isBot && !isMe && (
                      <button
                        type="button"
                        onClick={() => onQuickAddFriend(p.userId!, p.name)}
                        className="text-slate-400 hover:text-emerald-300 p-1 rounded hover:bg-emerald-950/60 transition cursor-pointer"
                        title={`Add ${p.name} as friend`}
                      >
                        <UserPlus className="w-4 h-4" />
                      </button>
                    )}
                    {isHost && !p.isHost && (
                      <button
                        onClick={() => onKickPlayer(p.id)}
                        className="text-slate-400 hover:text-red-400 p-1 rounded hover:bg-slate-700/60 transition cursor-pointer"
                        title="Kick player"
                      >
                        <UserX className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Lobby Chat Bar */}
          {onSendChat && (
            <div className="mt-2 pt-2 border-t border-slate-800 flex flex-col space-y-1.5">
              <div className="flex flex-wrap gap-1">
                {['Ready! 🔥', 'Hello! 👋', 'Let\'s play! 🃏', 'Good luck! 🍀'].map((qc) => (
                  <button
                    key={qc}
                    type="button"
                    onClick={() => onSendChat(qc)}
                    className="text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white px-2 py-0.5 rounded-lg border border-slate-700 transition active:scale-95 cursor-pointer"
                  >
                    {qc}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (lobbyChatText.trim()) {
                    onSendChat(lobbyChatText.trim());
                    setLobbyChatText('');
                  }
                }}
                className="flex items-center space-x-1.5"
              >
                <input
                  type="text"
                  maxLength={60}
                  placeholder="Say something in lobby..."
                  value={lobbyChatText}
                  onChange={(e) => setLobbyChatText(e.target.value)}
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <button
                  type="submit"
                  disabled={!lobbyChatText.trim()}
                  className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1 transition cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          )}

          {/* Start Game Action */}
          <div className="mt-4 pt-3 border-t border-slate-800">
            {isHost ? (
              <button
                onClick={onStartGame}
                disabled={!canStart}
                className={`w-full py-3 rounded-xl font-black text-sm sm:text-base flex items-center justify-center space-x-2 shadow-xl transition active:scale-98 ${canStart
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30 ring-2 ring-emerald-400 animate-pulse cursor-pointer'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                  }`}
              >
                <Play className="w-5 h-5 fill-current" />
                <span>START GAME</span>
              </button>
            ) : (
              <div className="flex items-center justify-between text-xs text-slate-400 py-2">
                <span>Waiting for host to start the game...</span>
                {onClaimHost && (
                  <button
                    onClick={onClaimHost}
                    className="text-amber-400 hover:underline font-bold"
                  >
                    Take Host Role
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: Settings Panel */}
      <div className="lg:col-span-6 bg-slate-900/90 border border-slate-700/80 rounded-2xl p-5 shadow-xl flex flex-col">
        <div className="flex items-center space-x-2 border-b border-slate-800 pb-3 mb-4">
          <SettingsIcon className="w-5 h-5 text-amber-400" />
          <h3 className="font-bold text-sm sm:text-base text-white">
            Game Rules & Settings
          </h3>
          <span className="text-xs text-emerald-400 ml-auto font-medium">
            (Live Editable)
          </span>
        </div>

        {/* Warning if single deck and >5 players */}
        {localSettings.deckMode === 'single' && activePlayers.length > 5 && (
          <div className="mb-4 p-2.5 rounded-lg bg-amber-950/60 border border-amber-500/50 text-amber-300 text-xs flex items-center space-x-2">
            <ShieldAlert className="w-4 h-4 flex-shrink-0" />
            <span>
              Recommended: Switch to Multi-Deck (104 cards) for {activePlayers.length} players.
            </span>
          </div>
        )}

        <div className="space-y-4 flex-1 overflow-y-auto pr-1">
          {/* 1. Max Players */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Max Players</label>
              <p className="text-[11px] text-slate-400">Allowed seated players (2–8)</p>
            </div>
            <select
              value={localSettings.maxPlayers}
              onChange={(e) => handleSettingChange({ maxPlayers: Number(e.target.value) })}
              className="bg-slate-800 hover:bg-slate-750 text-white border border-slate-600 rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 cursor-pointer outline-none"
            >
              {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n} className="bg-slate-900 text-white py-1.5">
                  {n} Players
                </option>
              ))}
            </select>
          </div>

          {/* 2. Deck Mode */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Deck Mode</label>
              <p className="text-[11px] text-slate-400">Single (52) or Double (104)</p>
            </div>
            <select
              value={localSettings.deckMode}
              onChange={(e) =>
                handleSettingChange({ deckMode: e.target.value as 'single' | 'double' })
              }
              className="bg-slate-800 hover:bg-slate-750 text-white border border-slate-600 rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 cursor-pointer outline-none"
            >
              <option value="single" className="bg-slate-900 text-white py-1.5">Single Deck (52)</option>
              <option value="double" className="bg-slate-900 text-white py-1.5">Double Deck (104)</option>
            </select>
          </div>

          {/* 3. Printed Jokers */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Printed Jokers</label>
              <p className="text-[11px] text-slate-400">2 clown jokers per deck (worth 0 pts)</p>
            </div>
            <button
              type="button"
              onClick={() => handleSettingChange({ printedJokers: !localSettings.printedJokers })}
              className={`w-12 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${localSettings.printedJokers ? 'bg-emerald-600 justify-end' : 'bg-slate-700 justify-start'
                }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-md block"></span>
            </button>
          </div>

          {/* 4. External Jokers (Cut Card) */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">External Jokers (Cut Card)</label>
              <p className="text-[11px] text-slate-400">Random cut card per round; all matching ranks = 0 pts & wild match</p>
            </div>
            <button
              type="button"
              onClick={() => handleSettingChange({ externalJokers: !localSettings.externalJokers })}
              className={`w-12 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${localSettings.externalJokers ? 'bg-emerald-600 justify-end' : 'bg-slate-700 justify-start'
                }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-md block"></span>
            </button>
          </div>

          {/* 5. Face Card Values */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Face Card Values</label>
              <p className="text-[11px] text-slate-400">K, Q, J count as 10 or 13, 12, 11</p>
            </div>
            <select
              value={localSettings.faceCardValue}
              onChange={(e) =>
                handleSettingChange({
                  faceCardValue: e.target.value as 'ten' | 'actual',
                })
              }
              className="bg-slate-800 hover:bg-slate-750 text-white border border-slate-600 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 cursor-pointer outline-none max-w-[165px] sm:max-w-none"
            >
              <option value="ten" className="bg-slate-900 text-white py-1.5">Standard (all 10 pts)</option>
              <option value="actual" className="bg-slate-900 text-white py-1.5">Actual (J=11, Q=12, K=13)</option>
            </select>
          </div>

          {/* 5. Ace Value */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Ace Value</label>
              <p className="text-[11px] text-slate-400">Count Ace as 1 or 14 pts</p>
            </div>
            <select
              value={localSettings.aceValue}
              onChange={(e) => handleSettingChange({ aceValue: Number(e.target.value) as 1 | 14 })}
              className="bg-slate-800 hover:bg-slate-750 text-white border border-slate-600 rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 cursor-pointer outline-none"
            >
              <option value={1} className="bg-slate-900 text-white py-1.5">1 Point</option>
              <option value={14} className="bg-slate-900 text-white py-1.5">14 Points</option>
            </select>
          </div>

          {/* 6. Show / Declare Limit */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Show Limit</label>
              <p className="text-[11px] text-slate-400">Max hand total to declare Show</p>
            </div>
            <select
              value={localSettings.showLimit}
              onChange={(e) => handleSettingChange({ showLimit: Number(e.target.value) })}
              className="bg-slate-800 hover:bg-slate-750 text-white border border-slate-600 rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 cursor-pointer outline-none"
            >
              <option value={0} className="bg-slate-900 text-amber-300 font-bold py-1.5">
                No Limit (Any Hand) (Default)
              </option>
              <option value={5} className="bg-slate-900 text-white py-1.5">≤ 5 Points</option>
              <option value={7} className="bg-slate-900 text-white py-1.5">≤ 7 Points</option>
              <option value={10} className="bg-slate-900 text-white py-1.5">≤ 10 Points</option>
              <option value={12} className="bg-slate-900 text-white py-1.5">≤ 12 Points</option>
              <option value={15} className="bg-slate-900 text-white py-1.5">≤ 15 Points</option>
              <option value={20} className="bg-slate-900 text-white py-1.5">≤ 20 Points</option>
              <option value={25} className="bg-slate-900 text-white py-1.5">≤ 25 Points</option>
              <option value={30} className="bg-slate-900 text-white py-1.5">≤ 30 Points</option>
            </select>
          </div>

          {/* 7. Wrong Show Penalty */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Wrong Show Penalty</label>
              <p className="text-[11px] text-slate-400">Penalty added if show is tied or beaten</p>
            </div>
            <select
              value={localSettings.wrongShowPenalty}
              onChange={(e) => handleSettingChange({ wrongShowPenalty: Number(e.target.value) })}
              className="bg-slate-800 hover:bg-slate-750 text-white border border-slate-600 rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 cursor-pointer outline-none"
            >
              {[20, 30, 40, 50, 60, 80].map((p) => (
                <option key={p} value={p} className="bg-slate-900 text-white py-1.5">
                  +{p} Points
                </option>
              ))}
            </select>
          </div>

          {/* 8. Target Score & Single Round Mode */}
          <div className="p-2.5 rounded-xl bg-slate-800/40 border border-slate-700/50 space-y-2">
            <div className="flex items-center justify-between gap-4">
              <div>
                <label className="text-xs font-semibold text-slate-200">Game Mode / Target</label>
                <p className="text-[11px] text-slate-400">Elimination target or single round</p>
              </div>
              <select
                value={
                  localSettings.singleRoundMode
                    ? 'single'
                    : isCustomTarget
                      ? 'custom'
                      : String(localSettings.gameTargetScore)
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'single') {
                    setIsCustomTarget(false);
                    handleSettingChange({ singleRoundMode: true });
                  } else if (val === 'custom') {
                    setIsCustomTarget(true);
                    handleSettingChange({
                      singleRoundMode: false,
                      gameTargetScore: localSettings.gameTargetScore || 75,
                    });
                  } else {
                    setIsCustomTarget(false);
                    handleSettingChange({
                      singleRoundMode: false,
                      gameTargetScore: Number(val),
                    });
                  }
                }}
                className="bg-slate-800 hover:bg-slate-750 text-white border border-slate-600 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 cursor-pointer outline-none max-w-[165px] sm:max-w-none"
              >
                <option value="50" className="bg-slate-900 text-white py-1.5">Target 50 Pts</option>
                <option value="100" className="bg-slate-900 text-white py-1.5">Target 100 Pts</option>
                <option value="150" className="bg-slate-900 text-white py-1.5">Target 150 Pts</option>
                <option value="200" className="bg-slate-900 text-white py-1.5">Target 200 Pts (Default)</option>
                <option value="custom" className="bg-slate-900 text-emerald-400 font-semibold py-1.5">Custom Target...</option>
                <option value="single" className="bg-slate-900 text-white py-1.5">Single Round Mode</option>
              </select>
            </div>

            {/* Custom Target Score Input */}
            {!localSettings.singleRoundMode && (isCustomTarget || !presetTargets.includes(localSettings.gameTargetScore)) && (
              <div className="flex items-center justify-between pt-1 border-t border-slate-700/60 animate-in fade-in duration-200">
                <span className="text-xs text-slate-300 font-medium">Custom Elimination Target:</span>
                <div className="flex items-center space-x-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.max(10, (localSettings.gameTargetScore || 100) - 10);
                      handleSettingChange({ gameTargetScore: next });
                    }}
                    className="w-6 h-6 rounded bg-slate-700 hover:bg-slate-600 text-white font-bold text-xs flex items-center justify-center transition cursor-pointer"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={10}
                    max={1000}
                    step={5}
                    value={localSettings.gameTargetScore}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!isNaN(val)) {
                        handleSettingChange({ gameTargetScore: Math.max(1, Math.min(1000, val)) });
                      }
                    }}
                    className="w-20 bg-slate-900 border border-emerald-500/80 rounded px-2 py-1 text-xs text-center font-mono font-bold text-white focus:ring-2 focus:ring-emerald-400 outline-none"
                    placeholder="e.g. 75"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.min(1000, (localSettings.gameTargetScore || 100) + 10);
                      handleSettingChange({ gameTargetScore: next });
                    }}
                    className="w-6 h-6 rounded bg-slate-700 hover:bg-slate-600 text-white font-bold text-xs flex items-center justify-center transition cursor-pointer"
                  >
                    +
                  </button>
                  <span className="text-xs text-slate-400 font-semibold">pts</span>
                </div>
              </div>
            )}
          </div>

          {/* 9. Quick Match / Slap Bonus */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Quick Match (Slap)</label>
              <p className="text-[11px] text-slate-400">Discard matching rank out of turn</p>
            </div>
            <button
              type="button"
              onClick={() => handleSettingChange({ quickMatch: !localSettings.quickMatch })}
              className={`w-12 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${localSettings.quickMatch ? 'bg-amber-500 justify-end' : 'bg-slate-700 justify-start'
                }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-md block"></span>
            </button>
          </div>

          {/* 10. Rejoin on Elimination */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Rejoin on Elimination</label>
              <p className="text-[11px] text-slate-400">
                Allow eliminated players to rejoin once with highest running score (choice to play or spectate)
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSettingChange({ allowRejoin: !localSettings.allowRejoin })}
              className={`w-12 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer flex-shrink-0 ${localSettings.allowRejoin ? 'bg-emerald-600 justify-end' : 'bg-slate-700 justify-start'
                }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-md block"></span>
            </button>
          </div>

          {/* 11. Turn Timer */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <label className="text-xs font-semibold text-slate-200">Turn Timer</label>
              <p className="text-[11px] text-slate-400">Auto-plays move on timeout</p>
            </div>
            <select
              value={localSettings.turnTimerSeconds}
              onChange={(e) => handleSettingChange({ turnTimerSeconds: Number(e.target.value) })}
              className="bg-slate-800 hover:bg-slate-750 text-white border border-slate-600 rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 cursor-pointer outline-none"
            >
              <option value={0} className="bg-slate-900 text-white py-1.5">Disabled</option>
              <option value={15} className="bg-slate-900 text-white py-1.5">15 Seconds</option>
              <option value={30} className="bg-slate-900 text-white py-1.5">30 Seconds</option>
              <option value={45} className="bg-slate-900 text-white py-1.5">45 Seconds</option>
              <option value={60} className="bg-slate-900 text-white py-1.5">60 Seconds</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
};
