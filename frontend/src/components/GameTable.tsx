import React from 'react';
import { Card as CardType, LastAction, LastDiscard, TurnPhase } from 'shared';
import { Card } from './Card';
import { ArrowDownToLine, History, RotateCcw, Zap } from 'lucide-react';

interface GameTableProps {
  stockCount: number;
  cutJoker?: CardType | null;
  discardTop: CardType | null;
  lastDiscard: LastDiscard | null;
  lastAction?: LastAction | null;
  availablePickupCards: CardType[] | null;
  turnPhase: TurnPhase;
  isMyTurn: boolean;
  currentTurnPlayerName: string;
  turnTimeRemaining: number | null;
  turnProgress?: number | null;
  quickMatchEnabled: boolean;
  selectedCardIds: string[];
  onDrawStock: () => void;
  onDrawDiscard: (cardId?: string) => void;
  onQuickMatch: () => void;
  isActionDisabled?: boolean;
}

export const GameTable: React.FC<GameTableProps> = ({
  stockCount,
  cutJoker,
  discardTop,
  lastDiscard,
  lastAction,
  availablePickupCards,
  turnPhase,
  isMyTurn,
  currentTurnPlayerName,
  turnTimeRemaining,
  turnProgress = null,
  quickMatchEnabled,
  selectedCardIds,
  onDrawStock,
  onDrawDiscard,
  onQuickMatch,
  isActionDisabled = false,
}) => {
  const isDrawPhase = isMyTurn && turnPhase === 'draw';

  const formatSuit = (suit: CardType['suit']) => {
    switch (suit) {
      case 'H': return '♥';
      case 'D': return '♦';
      case 'C': return '♣';
      case 'S': return '♠';
      default: return '★';
    }
  };

  const renderCardTag = (c: CardType, idx?: number) => {
    const isRed = c.suit === 'H' || c.suit === 'D';
    const isJoker = c.suit === 'JOKER' || c.rank === 'JOKER' || c.isJoker;
    return (
      <span
        key={c.id || idx}
        className={`inline-flex items-center font-mono font-bold px-1 py-0.2 rounded bg-slate-950/80 border border-slate-700/80 text-[10px] leading-tight ${
          isJoker ? 'text-amber-300' : isRed ? 'text-rose-400' : 'text-slate-100'
        }`}
      >
        {c.rank === 'JOKER' ? 'JK' : c.rank}
        {formatSuit(c.suit)}
      </span>
    );
  };

  const renderLastActionText = () => {
    if (!lastAction) return null;

    const discardedTags = lastAction.discardedCards && lastAction.discardedCards.length > 0 && (
      <span className="inline-flex items-center gap-0.5 mx-0.5">
        {lastAction.discardedCards.map((c, i) => renderCardTag(c, i))}
      </span>
    );

    switch (lastAction.type) {
      case 'draw_stock':
        return (
          <>
            <strong className="text-white">{lastAction.playerName}</strong>{' '}
            {discardedTags && <>threw {discardedTags} &amp; </>}
            picked from <span className="text-emerald-300 font-bold">Stock Deck</span>
          </>
        );
      case 'draw_discard':
        return (
          <>
            <strong className="text-white">{lastAction.playerName}</strong>{' '}
            {discardedTags && <>threw {discardedTags} &amp; </>}
            picked {lastAction.pickedCard ? renderCardTag(lastAction.pickedCard) : 'a card'} from{' '}
            <span className="text-blue-300 font-bold">Discard Deck</span>
          </>
        );
      case 'match_discard':
        return (
          <>
            <strong className="text-white">{lastAction.playerName}</strong> matched {discardedTags}{' '}
            <span className="text-amber-300 font-bold">(No draw)</span>
          </>
        );
      case 'discard':
        return (
          <>
            <strong className="text-white">{lastAction.playerName}</strong> discarded {discardedTags}{' '}
            <span className="text-slate-400">(picking...)</span>
          </>
        );
      case 'quick_match':
        return (
          <>
            <strong className="text-white">{lastAction.playerName}</strong> slapped {discardedTags}{' '}
            <span className="text-amber-300 font-bold">(Quick Match)</span>
          </>
        );
      case 'timeout':
        return (
          <>
            <strong className="text-white">{lastAction.playerName}</strong> timed out:{' '}
            {discardedTags && <>threw {discardedTags} &amp; </>}
            auto-picked from <span className="text-emerald-300 font-bold">Stock</span>
          </>
        );
      case 'round_start':
        return <span className="text-slate-300">Round started — fresh cards dealt</span>;
      default:
        return null;
    }
  };

  return (
    <div className="relative w-full max-w-2xl mx-auto px-2 my-0.5 sm:my-1 flex flex-col items-center select-none flex-shrink-0">
      {/* Turn & Phase Status Banner */}
      <div className="relative mb-1 sm:mb-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-slate-900/90 backdrop-blur border border-slate-700/80 shadow-md flex items-center space-x-1.5 sm:space-x-2 text-[11px] sm:text-xs max-w-full overflow-hidden">
        {isMyTurn ? (
          <span className="flex items-center space-x-1.5 text-emerald-400 font-bold min-w-0">
            <span className="relative flex h-2 w-2 flex-shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <span className="flex-shrink-0 whitespace-nowrap">YOUR TURN:</span>
            <span className="text-white font-normal truncate">
              {turnPhase === 'action'
                ? 'Select card(s) or Show'
                : 'Level mismatch — Pick 1 card'}
            </span>
          </span>
        ) : (
          <span className="flex items-center space-x-1.5 text-slate-300 min-w-0">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse flex-shrink-0"></span>
            <span className="truncate">
              <strong className="text-amber-400">{currentTurnPlayerName}</strong>'s turn
              ({turnPhase === 'action' ? 'discarding' : 'picking'})
            </span>
          </span>
        )}

        {turnTimeRemaining !== null && (
          <span
            className={`text-[11px] sm:text-xs font-mono font-bold px-1.5 py-0.5 rounded border flex-shrink-0 tabular-nums ${
              turnTimeRemaining <= 5
                ? 'text-rose-200 bg-rose-950/90 border-rose-500 animate-pulse'
                : 'text-amber-300 bg-amber-950/80 border-amber-500/50'
            }`}
          >
            {turnTimeRemaining > 0 ? `${turnTimeRemaining}s` : '0s'}
          </span>
        )}

        {/* Smooth Live Turn Timer Progress Bar */}
        {turnProgress !== null && (
          <div className="absolute left-0 right-0 bottom-0 h-[3px] bg-slate-800/80 pointer-events-none">
            <div
              className={`h-full transition-[width] duration-100 ease-linear ${
                turnProgress <= 0.2
                  ? 'bg-rose-500'
                  : turnProgress <= 0.45
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.round(turnProgress * 1000) / 10}%` }}
            />
          </div>
        )}
      </div>

      {/* Draw Instruction Highlight Banner */}
      {isDrawPhase && (
        <div className="w-full max-w-lg mb-1 sm:mb-1.5 px-2 py-1 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[11px] sm:text-xs text-center font-bold animate-pulse">
          👉 Level didn't match. Pick 1 card from Stock or Discard deck:
        </div>
      )}

      {/* Table Felt Card Center (Stock, Cut Joker & Discard) */}
      <div className="lc-felt-box w-full max-w-lg bg-emerald-950/40 border border-emerald-800/40 rounded-2xl p-2 sm:p-3.5 shadow-inner flex flex-row items-start justify-center gap-5 sm:gap-10 backdrop-blur-sm">
        {/* 1. PICKING DECK (STOCK PILE) */}
        <div className="flex flex-col items-center">
          <div className="relative group">
            {stockCount > 0 ? (
              <div
                onClick={() => {
                  if (isDrawPhase && !isActionDisabled) onDrawStock();
                }}
                className={`relative cursor-pointer transition-transform ${
                  isDrawPhase
                    ? 'ring-4 ring-emerald-400 rounded-lg scale-105 shadow-xl shadow-emerald-500/40 animate-bounce'
                    : ''
                }`}
                title={isDrawPhase ? 'Click to draw a card from the stock deck' : 'Stock deck'}
              >
                {/* 3D stacked deck effect */}
                <div className="absolute -top-1 -left-1 w-full h-full bg-indigo-950 rounded-lg border border-indigo-700/50"></div>
                <div className="relative">
                  <Card faceDown size="sm" />
                </div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="bg-slate-900/90 text-white font-black text-xs px-2 py-0.5 rounded-full shadow border border-slate-700">
                    {stockCount}
                  </span>
                </div>
              </div>
            ) : (
              <div className="w-12 h-18 sm:w-16 sm:h-24 rounded-lg border-2 border-dashed border-emerald-800/60 flex items-center justify-center text-xs text-emerald-600">
                Empty
              </div>
            )}
          </div>
          <span className="mt-1 text-[10px] sm:text-[11px] font-semibold text-slate-200 whitespace-nowrap leading-tight">
            Stock ({stockCount})
          </span>

          {isDrawPhase && (
            <button
              onClick={onDrawStock}
              disabled={isActionDisabled || stockCount <= 0}
              className="mt-1 flex items-center space-x-1 text-[11px] bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold px-2.5 py-1 rounded-lg shadow-lg ring-2 ring-emerald-400 transition cursor-pointer"
            >
              <ArrowDownToLine className="w-3 h-3" />
              <span>Draw Stock</span>
            </button>
          )}
        </div>

        {/* 2. EXTERNAL CUT JOKER (If active) */}
        {cutJoker && (
          <div className="flex flex-col items-center animate-in zoom-in-95 duration-300">
            <div className="relative group ring-2 ring-amber-400/80 rounded-md shadow-lg shadow-amber-500/20">
              <Card card={cutJoker} size="sm" isWildcardJoker />
            </div>
            <span className="mt-1 text-[10px] sm:text-[11px] font-bold text-amber-300 whitespace-nowrap leading-tight">
              ★ Joker: {cutJoker.rank} = 0
            </span>
          </div>
        )}

        {/* 3. DISCARD DECK */}
        <div className="flex flex-col items-center">
          <div className="relative">
            {discardTop ? (
              <div className="relative">
                <Card
                  card={discardTop}
                  size="sm"
                  isWildcardJoker={Boolean(
                    (cutJoker && discardTop.rank === cutJoker.rank) ||
                    discardTop.isJoker ||
                    discardTop.rank === 'JOKER'
                  )}
                />
              </div>
            ) : (
              <div className="w-12 h-18 sm:w-16 sm:h-24 rounded-lg border-2 border-dashed border-slate-700 flex items-center justify-center text-xs text-slate-500">
                Empty
              </div>
            )}
          </div>

          <span className="mt-1 text-[10px] sm:text-[11px] font-semibold text-slate-200 whitespace-nowrap leading-tight">
            Discard {lastDiscard && `(Top: ${discardTop ? discardTop.rank : 'Empty'})`}
          </span>

          {/* If in draw phase: offer picking the card that was on top of discard deck before */}
          {isDrawPhase && (
            <div className="mt-1 flex flex-col items-center">
              {availablePickupCards && availablePickupCards.length > 0 ? (
                <div className="flex flex-col items-center space-y-1">
                  {availablePickupCards.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => onDrawDiscard(c.id)}
                      disabled={isActionDisabled}
                      className="flex items-center space-x-1 text-[11px] bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-bold px-2.5 py-1 rounded-lg shadow-lg ring-2 ring-blue-400 transition cursor-pointer"
                      title={`Pick up ${c.rank} from discard deck`}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>
                        Pick {c.rank}
                        {c.suit === 'JOKER' ? '★' : c.suit}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-[10px] text-slate-400 italic">
                  (None to pick)
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Previous Step / Last Move Indicator */}
      {lastAction && (
        <div className="mt-1.5 px-3 py-1 rounded-full bg-slate-900/85 border border-slate-700/70 shadow text-[11px] text-slate-300 flex items-center space-x-1.5 max-w-full overflow-hidden">
          <History className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
          <span className="text-slate-400 font-semibold flex-shrink-0">Prev:</span>
          <span className="truncate">{renderLastActionText()}</span>
        </div>
      )}

      {/* Quick Match / Slap Bonus Action Button */}
      {quickMatchEnabled && discardTop && (
        <div className="mt-2 flex items-center space-x-2">
          <button
            onClick={onQuickMatch}
            disabled={selectedCardIds.length === 0}
            className="flex items-center space-x-1.5 text-xs bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:hover:bg-amber-600 text-slate-950 font-black px-3 py-1.5 rounded-full shadow-lg transition active:scale-95"
            title="Slap: Discard matching rank card out of turn without drawing"
          >
            <Zap className="w-3.5 h-3.5 fill-current" />
            <span>SLAP MATCH (Rank: {discardTop.rank})</span>
          </button>
        </div>
      )}
    </div>
  );
};
