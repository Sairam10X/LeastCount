import React, { useEffect, useState } from 'react';
import { MatchHistoryEntry, RelationshipStatus, UserProfile, UserStats } from 'shared';
import {
  ApiError,
  fetchPlayerStats,
  removeFriend,
  respondFriendRequest,
  sendFriendRequest,
  sendGameInvite,
} from '../utils/api';
import { Award, Check, Send, Trophy, UserCheck, UserMinus, UserPlus, X } from 'lucide-react';

interface PlayerStatsModalProps {
  userId: string | null;
  currentRoomCode?: string | null;
  onClose: () => void;
}

export const PlayerStatsModal: React.FC<PlayerStatsModalProps> = ({
  userId,
  currentRoomCode = null,
  onClose,
}) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [rank, setRank] = useState<number | null>(null);
  const [relationship, setRelationship] = useState<RelationshipStatus>('none');
  const [recentMatches, setRecentMatches] = useState<MatchHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [invited, setInvited] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    setInvited(false);
    setProfile(null);
    setStats(null);
    setRank(null);
    setRelationship('none');
    setRecentMatches([]);

    fetchPlayerStats(userId)
      .then((res) => {
        if (!active) return;
        setProfile(res.user);
        setStats(res.stats);
        setRank(res.rank);
        setRelationship(res.relationship || 'none');
        setRecentMatches(res.recentMatches);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Could not load player stats.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  if (!userId) return null;

  const roundWinRate =
    stats && stats.roundsPlayed > 0
      ? Math.round((stats.roundsWon / stats.roundsPlayed) * 100)
      : 0;
  const avgRoundScore =
    stats && stats.roundsPlayed > 0
      ? Math.round((stats.totalPoints / stats.roundsPlayed) * 10) / 10
      : 0;
  const showAccuracy =
    stats && stats.showsCalled > 0
      ? Math.round((stats.successfulShows / stats.showsCalled) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 sm:p-5 flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-slate-800 border border-slate-600 flex items-center justify-center text-2xl flex-shrink-0">
              {profile?.avatarEmoji || '🃏'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-black text-base text-white truncate">
                  {profile?.displayName || 'Player'}
                </span>
                {rank !== null && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full">
                    <Trophy className="w-2.5 h-2.5" />
                    Rank #{rank}
                  </span>
                )}
              </div>
              {profile && (
                <div className="text-[11px] text-slate-400 font-mono truncate">
                  @{profile.username} · Joined{' '}
                  {new Date(profile.createdAt).toLocaleDateString(undefined, {
                    month: 'short',
                    year: 'numeric',
                  })}
                </div>
              )}
            </div>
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

        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          {/* Friend Actions Bar */}
          {!loading && !error && profile && relationship !== 'self' && (
            <div className="flex items-center flex-wrap gap-2">
              {relationship === 'none' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={async () => {
                    setActionBusy(true);
                    setStatusMsg(null);
                    try {
                      const res = await sendFriendRequest({ userId: profile.id });
                      setRelationship(res.status);
                      setStatusMsg(res.message);
                    } catch (e) {
                      setStatusMsg(e instanceof ApiError ? e.message : 'Failed.');
                    } finally {
                      setActionBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add Friend</span>
                </button>
              )}
              {relationship === 'outgoing_pending' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={async () => {
                    setActionBusy(true);
                    try {
                      await removeFriend(profile.id);
                      setRelationship('none');
                      setStatusMsg('Friend request cancelled.');
                    } finally {
                      setActionBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-950/70 text-amber-300 border border-amber-500/40 text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Request Sent (Cancel)</span>
                </button>
              )}
              {relationship === 'incoming_pending' && (
                <>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={async () => {
                      setActionBusy(true);
                      try {
                        await respondFriendRequest(profile.id, 'accept');
                        setRelationship('friends');
                        setStatusMsg(`You are now friends with ${profile.displayName}!`);
                      } finally {
                        setActionBusy(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center space-x-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept Request</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={async () => {
                      setActionBusy(true);
                      try {
                        await respondFriendRequest(profile.id, 'decline');
                        setRelationship('none');
                      } finally {
                        setActionBusy(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white text-xs font-bold cursor-pointer"
                  >
                    Decline
                  </button>
                </>
              )}
              {relationship === 'friends' && (
                <>
                  <span className="px-2.5 py-1 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-bold inline-flex items-center space-x-1">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Friends</span>
                  </span>
                  {currentRoomCode && (
                    <button
                      type="button"
                      disabled={actionBusy || invited}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          await sendGameInvite(profile.id, currentRoomCode);
                          setInvited(true);
                          setStatusMsg(`Invited to room ${currentRoomCode}!`);
                        } catch (e) {
                          setStatusMsg(e instanceof ApiError ? e.message : 'Invite failed.');
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-bold flex items-center space-x-1.5 cursor-pointer"
                    >
                      {invited ? <Check className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{invited ? 'Invited!' : `Invite to ${currentRoomCode}`}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={async () => {
                      setActionBusy(true);
                      try {
                        await removeFriend(profile.id);
                        setRelationship('none');
                        setStatusMsg('Removed from friends.');
                      } finally {
                        setActionBusy(false);
                      }
                    }}
                    className="ml-auto px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300 border border-slate-700 text-xs font-semibold flex items-center space-x-1 cursor-pointer"
                  >
                    <UserMinus className="w-3 h-3" />
                    <span>Remove</span>
                  </button>
                </>
              )}
              {statusMsg && (
                <span className="text-[11px] text-emerald-300 font-semibold w-full">
                  {statusMsg}
                </span>
              )}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading player stats...</div>
          ) : error ? (
            <div className="py-8 text-center text-xs text-rose-300 bg-rose-950/40 border border-rose-500/40 rounded-xl">
              {error}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <MiniStat label="Games Played" value={stats?.gamesPlayed ?? 0} />
                <MiniStat label="Wins" value={stats?.gamesWon ?? 0} accent="text-emerald-400" />
                <MiniStat
                  label="Round Win Rate"
                  value={`${roundWinRate}%`}
                  sub={stats && stats.roundsPlayed > 0 ? `${stats.roundsWon}/${stats.roundsPlayed} rounds` : undefined}
                  accent="text-amber-300"
                />
                <MiniStat label="Rounds Won" value={stats?.roundsWon ?? 0} />
                <MiniStat
                  label="Show Accuracy"
                  value={stats && stats.showsCalled > 0 ? `${showAccuracy}%` : '—'}
                  sub={`${stats?.successfulShows ?? 0}/${stats?.showsCalled ?? 0} OK`}
                  accent="text-sky-400"
                />
                <MiniStat label="Wrong Shows" value={stats?.wrongShows ?? 0} accent="text-rose-400" />
                <MiniStat
                  label="Avg Round Score"
                  value={stats && stats.roundsPlayed > 0 ? avgRoundScore : '—'}
                  sub={
                    stats && stats.roundsPlayed > 0
                      ? `${stats.totalPoints} pts / ${stats.roundsPlayed}R`
                      : undefined
                  }
                />
                <MiniStat
                  label="Best Match Score"
                  value={
                    stats?.bestMatchScore !== null && stats?.bestMatchScore !== undefined
                      ? stats.bestMatchScore
                      : '—'
                  }
                  sub={
                    stats?.bestRoundScore !== null && stats?.bestRoundScore !== undefined
                      ? `Best round: ${stats.bestRoundScore}`
                      : undefined
                  }
                  accent="text-emerald-300"
                />
                <MiniStat
                  label="Win Streak"
                  value={stats?.currentWinStreak ?? 0}
                  sub={`Best: ${stats?.bestWinStreak ?? 0}`}
                  accent="text-amber-400"
                />
              </div>

              {/* Recent Matches */}
              <div className="pt-2 border-t border-slate-800">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Recent Matches
                </div>
                {recentMatches.length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
                    <Award className="w-4 h-4" />
                    <span>No completed matches yet.</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {recentMatches.slice(0, 6).map((m) => (
                      <div
                        key={m.id}
                        className={`flex items-center justify-between px-2.5 py-2 rounded-lg border text-xs ${
                          m.didWin
                            ? 'bg-emerald-950/30 border-emerald-500/40'
                            : 'bg-slate-800/60 border-slate-700/60'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-[10px] font-black px-1.5 py-0.5 rounded uppercase ${
                              m.didWin
                                ? 'bg-emerald-500 text-slate-950'
                                : m.didEliminate
                                ? 'bg-rose-600/90 text-white'
                                : 'bg-slate-700 text-slate-200'
                            }`}
                          >
                            {m.didWin ? '👑 Win' : `#${m.myPlacement}`}
                          </span>
                          <span className="font-mono font-bold text-slate-300">{m.roomCode}</span>
                          <span className="text-[10px] text-slate-400 truncate">
                            · {m.roundsPlayed}R · {m.playerCount}P
                          </span>
                        </div>
                        <span className="font-mono font-bold text-amber-400 flex-shrink-0">
                          {m.myScore} pts
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

function MiniStat({
  label,
  value,
  sub,
  accent = 'text-white',
}: {
  label: string;
  value: string | number;
  sub?: string;
  accent?: string;
}) {
  return (
    <div className="bg-slate-800/70 border border-slate-700/70 rounded-xl p-2.5 text-center">
      <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`text-lg font-black font-mono mt-0.5 ${accent}`}>{value}</div>
      {sub && <div className="text-[9px] text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}
