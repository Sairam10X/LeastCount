import React, { useEffect, useState } from 'react';
import { MatchHistoryEntry, UserProfile, UserStats } from 'shared';
import { AVATAR_OPTIONS, ApiError, fetchMyStats, updateProfile } from '../utils/api';
import {
  Award,
  BarChart3,
  ChevronDown,
  ChevronUp,
  History,
  LogOut,
  Save,
  User,
  X,
} from 'lucide-react';

interface ProfileModalProps {
  isOpen: boolean;
  user: UserProfile;
  initialStats: UserStats | null;
  onClose: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onViewPlayerStats?: (userId: string) => void;
  onLogout: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  user,
  initialStats,
  onClose,
  onUserUpdated,
  onViewPlayerStats,
  onLogout,
}) => {
  const [tab, setTab] = useState<'stats' | 'history' | 'profile'>('stats');
  const [stats, setStats] = useState<UserStats | null>(initialStats);
  const [matches, setMatches] = useState<MatchHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);

  // Profile form state
  const [displayName, setDisplayName] = useState(user.displayName);
  const [avatarEmoji, setAvatarEmoji] = useState(user.avatarEmoji);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setDisplayName(user.displayName);
    setAvatarEmoji(user.avatarEmoji);
    setProfileMsg(null);
    setCurrentPassword('');
    setNewPassword('');
    setLoading(true);
    fetchMyStats()
      .then((res) => {
        setStats(res.stats);
        setMatches(res.recentMatches);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [isOpen, user.displayName, user.avatarEmoji]);

  if (!isOpen) return null;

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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setSaving(true);
    try {
      const res = await updateProfile({
        displayName: displayName.trim(),
        avatarEmoji,
        ...(newPassword ? { currentPassword, newPassword } : {}),
      });
      onUserUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setProfileMsg({
        type: 'ok',
        text: res.passwordUpdated
          ? 'Profile and password updated! Other devices were signed out.'
          : 'Profile updated!',
      });
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to save profile.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 sm:p-5 flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-600 flex items-center justify-center text-2xl flex-shrink-0">
              {user.avatarEmoji}
            </div>
            <div className="min-w-0">
              <div className="font-black text-base text-white truncate">{user.displayName}</div>
              <div className="text-[11px] text-slate-400 font-mono truncate">@{user.username}</div>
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

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800 mb-3 flex-shrink-0">
          <button
            type="button"
            onClick={() => setTab('stats')}
            className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 transition cursor-pointer ${
              tab === 'stats' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Stats</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 transition cursor-pointer ${
              tab === 'history' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>History</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 transition cursor-pointer ${
              tab === 'profile' ? 'bg-amber-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Profile</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          {tab === 'stats' && (
            loading && !stats ? (
              <div className="py-10 text-center text-xs text-slate-400">Loading stats...</div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <StatCard label="Games Played" value={stats?.gamesPlayed ?? 0} />
                <StatCard label="Wins" value={stats?.gamesWon ?? 0} accent="text-emerald-400" />
                <StatCard
                  label="Round Win Rate"
                  value={`${roundWinRate}%`}
                  sub={stats && stats.roundsPlayed > 0 ? `${stats.roundsWon}/${stats.roundsPlayed} rounds` : undefined}
                  accent="text-amber-300"
                />
                <StatCard label="Rounds Won" value={stats?.roundsWon ?? 0} />
                <StatCard
                  label="Show Accuracy"
                  value={stats && stats.showsCalled > 0 ? `${showAccuracy}%` : '—'}
                  sub={`${stats?.successfulShows ?? 0}/${stats?.showsCalled ?? 0} OK`}
                  accent="text-sky-400"
                />
                <StatCard
                  label="Wrong Shows"
                  value={stats?.wrongShows ?? 0}
                  accent="text-rose-400"
                />
                <StatCard
                  label="Avg Round Score"
                  value={stats && stats.roundsPlayed > 0 ? avgRoundScore : '—'}
                  sub={stats && stats.roundsPlayed > 0 ? `${stats.totalPoints} pts / ${stats.roundsPlayed}R` : undefined}
                />
                <StatCard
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
                <StatCard
                  label="Win Streak"
                  value={stats?.currentWinStreak ?? 0}
                  sub={`Best: ${stats?.bestWinStreak ?? 0}`}
                  accent="text-amber-400"
                />
              </div>
            )
          )}

          {tab === 'history' && (
            loading ? (
              <div className="py-10 text-center text-xs text-slate-400">Loading match history...</div>
            ) : matches.length === 0 ? (
              <div className="py-10 text-center space-y-1">
                <Award className="w-8 h-8 text-slate-600 mx-auto" />
                <div className="text-sm font-bold text-slate-300">No matches yet</div>
                <div className="text-xs text-slate-500">Finish a game to see it recorded here.</div>
              </div>
            ) : (
              <div className="space-y-2">
                {matches.map((m) => {
                  const isExpanded = expandedMatchId === m.id;
                  const dateLabel = new Date(m.endedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl border transition ${
                        m.didWin
                          ? 'bg-emerald-950/30 border-emerald-500/40'
                          : 'bg-slate-800/60 border-slate-700/70'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedMatchId(isExpanded ? null : m.id)}
                        className="w-full p-3 flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded uppercase ${
                                m.didWin
                                  ? 'bg-emerald-500 text-slate-950'
                                  : m.didEliminate
                                  ? 'bg-rose-600/90 text-white'
                                  : 'bg-slate-700 text-slate-200'
                              }`}
                            >
                              {m.didWin ? '👑 Win' : `#${m.myPlacement}`}
                            </span>
                            <span className="font-mono text-xs text-slate-300 font-bold">
                              {m.roomCode}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              · {m.roundsPlayed}R · {m.playerCount}P
                            </span>
                            {m.endReason === 'forfeit' && (
                              <span className="text-[10px] text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded">
                                Ended early
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1">
                            {dateLabel}
                            {m.winnerName && !m.didWin ? ` · Winner: ${m.winnerName}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          <div className="text-right">
                            <div className="font-mono font-black text-sm text-amber-400">
                              {m.myScore} pts
                            </div>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-3 pb-3 pt-1 border-t border-slate-700/50 space-y-1.5">
                          {m.players.map((p) => (
                            <div
                              key={p.userId}
                              className={`flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg ${
                                p.userId === user.id
                                  ? 'bg-indigo-950/50 border border-indigo-500/40'
                                  : 'bg-slate-900/60'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-mono font-bold text-slate-400 w-5">
                                  #{p.placement}
                                </span>
                                <span>{p.avatarEmoji}</span>
                                {onViewPlayerStats && p.userId !== user.id ? (
                                  <button
                                    type="button"
                                    onClick={() => onViewPlayerStats(p.userId)}
                                    className="font-semibold text-white hover:text-emerald-300 hover:underline truncate cursor-pointer"
                                    title={`View ${p.displayName}'s stats`}
                                  >
                                    {p.displayName}
                                  </button>
                                ) : (
                                  <span className="font-semibold text-white truncate">
                                    {p.displayName}
                                  </span>
                                )}
                                {p.isWinner && <span className="text-[10px]">👑</span>}
                                {p.isEliminated && (
                                  <span className="text-[9px] font-bold bg-rose-600/80 text-white px-1 rounded">
                                    OUT
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 font-mono flex-shrink-0">
                                <span className="text-[10px] text-slate-400">
                                  {p.roundsWon}RW · {p.successfulShows}/{p.showsCalled}S
                                </span>
                                <span className="font-bold text-amber-400">{p.finalScore} pts</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}

          {tab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-3">
              {profileMsg && (
                <div
                  className={`px-3 py-2 rounded-xl text-xs border ${
                    profileMsg.type === 'ok'
                      ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
                      : 'bg-rose-950/70 border-rose-500/50 text-rose-200'
                  }`}
                >
                  {profileMsg.text}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  maxLength={20}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Avatar
                </label>
                <div className="grid grid-cols-6 gap-1.5">
                  {AVATAR_OPTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setAvatarEmoji(emoji)}
                      className={`h-9 rounded-lg text-lg flex items-center justify-center border transition cursor-pointer ${
                        avatarEmoji === emoji
                          ? 'bg-amber-500/30 border-amber-400 scale-105'
                          : 'bg-slate-800 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-800 space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Change Password (Optional)
                </div>
                <input
                  type="password"
                  placeholder="Current password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <input
                  type="password"
                  placeholder="New password (min 6 chars)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-rose-950/70 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/50 text-xs font-bold transition cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold shadow transition cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

function StatCard({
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
    <div className="bg-slate-800/70 border border-slate-700/70 rounded-xl p-3 text-center">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`text-xl font-black font-mono mt-0.5 ${accent}`}>{value}</div>
      {sub && <div className="text-[10px] text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}
