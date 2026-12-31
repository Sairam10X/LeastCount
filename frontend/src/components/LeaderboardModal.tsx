import React, { useEffect, useState } from 'react';
import { LeaderboardEntry } from 'shared';
import { fetchFriendsLeaderboard, fetchLeaderboard } from '../utils/api';
import { Globe, Trophy, Users, X } from 'lucide-react';

interface LeaderboardModalProps {
  isOpen: boolean;
  currentUserId: string;
  onClose: () => void;
  onViewPlayerStats?: (userId: string) => void;
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  isOpen,
  currentUserId,
  onClose,
  onViewPlayerStats,
}) => {
  const [scope, setScope] = useState<'global' | 'friends'>('global');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [myRank, setMyRank] = useState<LeaderboardEntry | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    const req = scope === 'friends' ? fetchFriendsLeaderboard() : fetchLeaderboard();
    req
      .then((res) => {
        setEntries(res.entries);
        setMyRank(res.myRank);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [isOpen, scope]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 sm:p-5 flex flex-col max-h-[90dvh]">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
          <div className="flex items-center space-x-2">
            <Trophy className="w-5 h-5 text-amber-400" />
            <h3 className="font-black text-base sm:text-lg text-white">Leaderboard</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Global / Friends Toggle */}
        <div className="grid grid-cols-2 gap-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800 mb-3 flex-shrink-0">
          <button
            type="button"
            onClick={() => setScope('global')}
            className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
              scope === 'global' ? 'bg-amber-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Global</span>
          </button>
          <button
            type="button"
            onClick={() => setScope('friends')}
            className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
              scope === 'friends' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Friends</span>
          </button>
        </div>

        {/* My Rank Banner */}
        {myRank && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-indigo-950/60 border border-indigo-400/50 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono font-black text-indigo-300">#{myRank.rank}</span>
              <span>{myRank.avatarEmoji}</span>
              <span className="font-bold text-white">Your Rank</span>
            </div>
            <div className="font-mono text-slate-200 flex items-center gap-3">
              <span>
                <strong className="text-emerald-400">{myRank.gamesWon}</strong>W / {myRank.gamesPlayed}G
              </span>
              <span className="text-amber-300 font-bold">
                {myRank.roundWinRate ?? myRank.winRate}% R
              </span>
              <span className="hidden sm:inline text-slate-400">
                Avg/R {myRank.avgRoundScore ?? myRank.avgMatchScore}
              </span>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto pr-1">
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">Loading leaderboard...</div>
          ) : entries.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <Trophy className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-bold text-slate-300">No rankings yet</div>
              <div className="text-xs text-slate-500">Complete a match to claim #1!</div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="grid grid-cols-12 text-[10px] font-bold uppercase tracking-wider text-slate-500 px-2.5 pb-1">
                <span className="col-span-1">#</span>
                <span className="col-span-5">Player</span>
                <span className="col-span-2 text-right">Wins</span>
                <span className="col-span-2 text-right">Rnd %</span>
                <span className="col-span-2 text-right">Avg/Rnd</span>
              </div>
              {entries.map((entry) => {
                const isMe = entry.userId === currentUserId;
                const medal =
                  entry.rank === 1
                    ? '🥇'
                    : entry.rank === 2
                    ? '🥈'
                    : entry.rank === 3
                    ? '🥉'
                    : `#${entry.rank}`;
                return (
                  <button
                    key={entry.userId}
                    type="button"
                    onClick={() => onViewPlayerStats?.(entry.userId)}
                    className={`w-full text-left grid grid-cols-12 items-center px-2.5 py-2 rounded-xl border text-xs transition hover:border-emerald-400/70 cursor-pointer ${
                      isMe
                        ? 'bg-indigo-950/60 border-indigo-400/60'
                        : entry.rank === 1
                        ? 'bg-amber-500/10 border-amber-500/40'
                        : 'bg-slate-800/60 border-slate-700/60 hover:bg-slate-800'
                    }`}
                    title={`View ${entry.displayName}'s stats`}
                  >
                    <span className="col-span-1 font-mono font-black text-slate-300">{medal}</span>
                    <div className="col-span-5 flex items-center gap-2 min-w-0">
                      <span className="text-base flex-shrink-0">{entry.avatarEmoji}</span>
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {entry.displayName} {isMe && <span className="text-indigo-300 text-[10px]">(You)</span>}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          @{entry.username} · {entry.gamesPlayed}G
                          {entry.bestWinStreak > 1 ? ` · 🔥${entry.bestWinStreak}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="col-span-2 text-right font-mono font-black text-emerald-400">
                      {entry.gamesWon}
                    </span>
                    <span className="col-span-2 text-right font-mono font-bold text-amber-300">
                      {entry.roundWinRate ?? entry.winRate}%
                    </span>
                    <span className="col-span-2 text-right font-mono text-slate-300">
                      {entry.avgRoundScore ?? entry.avgMatchScore}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
