import React, { useState } from 'react';
import { Card as CardType, GameSettings, PlayerPublic } from 'shared';
import { Card } from './Card';
import { ChatReactionTray } from './ChatReactionTray';
import { findStickerByMessage } from '../utils/reactions';
import { Eye, EyeOff, Lock, MessageSquare, Skull } from 'lucide-react';

interface EliminatedSpectateViewProps {
  isEliminated: boolean;
  isSpectator: boolean;
  myScore: number;
  settings: GameSettings;
  activeOpponents: PlayerPublic[];
  spectatingPlayerId: string | null;
  spectatedHand: CardType[] | null;
  spectatedHandTotal: number | null;
  cutJoker?: CardType | null;
  chatMessage?: string;
  onSendChat?: (message: string) => void;
  onSpectatePlayer: (targetPlayerId: string | null) => void;
}

export const EliminatedSpectateView: React.FC<EliminatedSpectateViewProps> = ({
  isEliminated,
  isSpectator,
  myScore,
  settings,
  activeOpponents,
  spectatingPlayerId,
  spectatedHand,
  spectatedHandTotal,
  cutJoker,
  chatMessage,
  onSendChat,
  onSpectatePlayer,
}) => {
  const [showChatInput, setShowChatInput] = useState(false);
  const selfSticker = findStickerByMessage(chatMessage);

  const humanOpponents = activeOpponents.filter((o) => !o.isBot);
  const spectatedPlayer = humanOpponents.find((p) => p.id === spectatingPlayerId) || null;
  const isLocked = Boolean(spectatingPlayerId && spectatedPlayer);
  const allPrivate = humanOpponents.length > 0 && humanOpponents.every((o) => o.allowSpectate === false);
  const onlyBotsRemain = activeOpponents.length > 0 && humanOpponents.length === 0;

  return (
    <div className="w-full flex flex-col items-center pb-1 pt-0 select-none relative flex-shrink-0">
      {/* Real-time Message / Animated Sticker Bubble for Self */}
      {chatMessage && (
        selfSticker ? (
          <div className="absolute -top-20 left-1/2 -translate-x-1/2 z-[70] pointer-events-none flex flex-col items-center sticker-pop">
            <span className={`text-5xl drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)] leading-none ${selfSticker.anim}`}>
              {selfSticker.emoji}
            </span>
            <span className={`mt-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r ${selfSticker.bg} text-slate-950 font-black text-[10px] tracking-wider shadow-lg border border-white/70`}>
              {selfSticker.label}
            </span>
          </div>
        ) : (
          <div className="absolute -top-11 left-1/2 -translate-x-1/2 z-[70] max-w-[230px] bg-white text-slate-950 font-bold text-xs px-3.5 py-1 rounded-2xl shadow-2xl border-2 border-indigo-500 animate-in zoom-in-95 fade-in duration-200 pointer-events-none whitespace-normal text-center leading-tight">
            <div>{chatMessage}</div>
            <div className="absolute left-1/2 -bottom-2 -translate-x-1/2 w-0 h-0 border-x-[6px] border-x-transparent border-t-[8px] border-t-white"></div>
          </div>
        )
      )}

      {/* Spectator / Eliminated Status + Player Picker Bar */}
      <div className="relative z-30 w-full max-w-2xl px-2 sm:px-4 flex flex-wrap items-center justify-between gap-1.5 mb-2 flex-shrink-0">
        <div className="flex items-center flex-wrap gap-1.5">
          {isEliminated ? (
            <div className="flex items-center space-x-1 px-2.5 py-0.5 rounded-full border border-rose-500/50 bg-rose-950/70 text-rose-300 text-xs font-bold shadow whitespace-nowrap">
              <Skull className="w-3.5 h-3.5 text-rose-400" />
              <span>Eliminated</span>
              {!settings.singleRoundMode && (
                <span className="font-mono text-white ml-0.5">({myScore}/{settings.gameTargetScore})</span>
              )}
            </div>
          ) : isSpectator ? (
            <div className="flex items-center space-x-1 px-2.5 py-0.5 rounded-full border border-sky-500/50 bg-sky-950/70 text-sky-300 text-xs font-bold shadow whitespace-nowrap">
              <Eye className="w-3.5 h-3.5 text-sky-400" />
              <span>Spectator</span>
            </div>
          ) : null}

          {spectatedPlayer && spectatedHandTotal !== null && (
            <div className="flex items-center space-x-1 px-2.5 py-0.5 rounded-full border border-indigo-400/50 bg-indigo-950/80 text-indigo-200 text-xs font-bold shadow whitespace-nowrap">
              <Lock className="w-3 h-3 text-amber-300" />
              <span className="truncate max-w-[90px]">{spectatedPlayer.name}</span>
              <span className="font-mono text-amber-300">({spectatedHandTotal} pts)</span>
            </div>
          )}
        </div>

        {/* Player Selection Pills + Chat */}
        <div className="flex items-center flex-wrap gap-1 relative">
          {!isLocked &&
            humanOpponents.map((opp) => {
              const isPrivate = opp.allowSpectate === false;
              return (
                <button
                  key={opp.id}
                  type="button"
                  disabled={isPrivate}
                  onClick={() => {
                    if (!isPrivate) onSpectatePlayer(opp.id);
                  }}
                  className={`flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition border ${
                    isPrivate
                      ? 'bg-slate-900/60 text-slate-500 border-slate-800 cursor-not-allowed'
                      : 'bg-slate-800/90 hover:bg-indigo-600 text-slate-200 hover:text-white border-slate-700 hover:border-indigo-400 cursor-pointer'
                  }`}
                  title={
                    isPrivate
                      ? `${opp.name} has disabled spectating`
                      : `Watch ${opp.name}'s hand for this round (1 player per round)`
                  }
                >
                  {isPrivate ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  <span className="truncate max-w-[75px]">{opp.name}</span>
                </button>
              );
            })}

          {isLocked && (
            <span
              className="flex items-center space-x-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-slate-800/80 text-amber-300 border border-amber-500/30 whitespace-nowrap"
              title="You can choose a different player when the next round begins"
            >
              <Lock className="w-3 h-3" />
              <span>1 per round</span>
            </span>
          )}

          {onSendChat && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowChatInput(!showChatInput)}
                className={`p-1.5 rounded-lg border transition shadow cursor-pointer ${
                  showChatInput
                    ? 'bg-indigo-600 text-white border-indigo-400'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                }`}
                title="Send Chat Message"
              >
                <MessageSquare className="w-4 h-4" />
              </button>

              {showChatInput && (
                <div className="absolute right-0 bottom-full mb-2 z-50 animate-in zoom-in-95 fade-in duration-150">
                  <ChatReactionTray
                    compact
                    onSendChat={onSendChat}
                    onClose={() => setShowChatInput(false)}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Spectated Hand Display (or Prompt) */}
      {spectatedPlayer && spectatedHand ? (
        <div className="relative w-full max-w-xl px-2 flex items-center justify-center pt-0.5 pb-1 overflow-visible flex-shrink-0">
          <div className="flex items-center -space-x-3 sm:-space-x-4 md:-space-x-5 hover:space-x-1 transition-all duration-200">
            {spectatedHand.map((card, idx) => {
              const isWild = Boolean(
                (cutJoker && card.rank === cutJoker.rank) ||
                card.isJoker ||
                card.rank === 'JOKER'
              );
              return (
                <div
                  key={card.id}
                  style={{ zIndex: idx + 10 }}
                  className="transition-all duration-150"
                >
                  <Card
                    card={card}
                    isPlayable={false}
                    isWildcardJoker={isWild}
                    size="md"
                    className="ring-1 ring-indigo-400/50"
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="w-full max-w-md mx-auto py-3 px-4 rounded-xl bg-slate-900/60 border border-slate-700/60 text-center text-xs text-slate-300">
          {onlyBotsRemain ? (
            <>🤖 Only bot players remain — bot hands cannot be spectated.</>
          ) : allPrivate ? (
            <>🔒 All active players have disabled spectating for their hands.</>
          ) : (
            <>👁️ Pick <strong>1 active player</strong> above (or tap their avatar) to view their cards for this round. Locked until the next round!</>
          )}
        </div>
      )}
    </div>
  );
};
