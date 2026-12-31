import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FriendProfile,
  FriendRequestEntry,
  GameInviteEntry,
  LeaderboardEntry,
  UserSearchResult,
} from 'shared';
import {
  ApiError,
  dismissGameInvite,
  fetchFriendsData,
  fetchFriendsLeaderboard,
  removeFriend,
  respondFriendRequest,
  searchUsersForFriends,
  sendFriendRequest,
  sendGameInvite,
} from '../utils/api';
import {
  Check,
  Search,
  Send,
  Trophy,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

interface FriendsModalProps {
  isOpen: boolean;
  currentUserId: string;
  currentRoomCode: string | null;
  onClose: () => void;
  onJoinRoom: (roomCode: string) => void;
  onViewPlayerStats: (userId: string) => void;
  onBadgeChange?: (incomingCount: number, invites: GameInviteEntry[]) => void;
}

export const FriendsModal: React.FC<FriendsModalProps> = ({
  isOpen,
  currentUserId,
  currentRoomCode,
  onClose,
  onJoinRoom,
  onViewPlayerStats,
  onBadgeChange,
}) => {
  const [tab, setTab] = useState<'friends' | 'requests' | 'leaderboard'>('friends');
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [incoming, setIncoming] = useState<FriendRequestEntry[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequestEntry[]>([]);
  const [invites, setInvites] = useState<GameInviteEntry[]>([]);
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UserSearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invitedIds, setInvitedIds] = useState<Record<string, boolean>>({});
  const onBadgeChangeRef = useRef(onBadgeChange);
  useEffect(() => {
    onBadgeChangeRef.current = onBadgeChange;
  }, [onBadgeChange]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [fData, lbData] = await Promise.all([
        fetchFriendsData(),
        fetchFriendsLeaderboard(),
      ]);
      setFriends(fData.friends);
      setIncoming(fData.incoming);
      setOutgoing(fData.outgoing);
      setInvites(fData.invites);
      setLbEntries(lbData.entries);
      onBadgeChangeRef.current?.(fData.incoming.length, fData.invites);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to load friends.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setInvitedIds({});
    setSearchQuery('');
    setSearchOpen(false);
    loadAll();
    // Only reset & load when modal opens — never on parent re-renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Close search dropdown when clicking outside
  useEffect(() => {
    if (!searchOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [searchOpen]);

  // Debounced live search of available user accounts
  useEffect(() => {
    if (!isOpen || !searchOpen) return;
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchUsersForFriends(searchQuery)
        .then((res) => {
          if (active) setSearchResults(res.users);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, searchOpen, searchQuery]);

  if (!isOpen) return null;

  const handleSendRequestToUser = async (target: UserSearchResult) => {
    setFeedback(null);
    setBusyId(target.userId);
    try {
      const res = await sendFriendRequest({ userId: target.userId });
      setSearchResults((prev) =>
        prev.map((u) => (u.userId === target.userId ? { ...u, relationship: res.status } : u))
      );
      setFeedback({ type: 'ok', text: res.message });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Could not send friend request.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelFromSearch = async (target: UserSearchResult) => {
    setBusyId(target.userId);
    setFeedback(null);
    try {
      await removeFriend(target.userId);
      setSearchResults((prev) =>
        prev.map((u) => (u.userId === target.userId ? { ...u, relationship: 'none' } : u))
      );
      setFeedback({ type: 'ok', text: `Cancelled request to ${target.displayName}.` });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to cancel.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptFromSearch = async (target: UserSearchResult) => {
    setBusyId(target.userId);
    setFeedback(null);
    try {
      const res = await respondFriendRequest(target.userId, 'accept');
      setSearchResults((prev) =>
        prev.map((u) => (u.userId === target.userId ? { ...u, relationship: res.status } : u))
      );
      setFeedback({ type: 'ok', text: `You are now friends with ${target.displayName}!` });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Action failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRespond = async (userId: string, action: 'accept' | 'decline') => {
    setBusyId(userId);
    setFeedback(null);
    try {
      const res = await respondFriendRequest(userId, action);
      setFeedback({ type: 'ok', text: res.message });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Action failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (userId: string, label: string) => {
    setBusyId(userId);
    setFeedback(null);
    try {
      await removeFriend(userId);
      setFeedback({ type: 'ok', text: label });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to remove.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleInvite = async (friend: FriendProfile) => {
    if (!currentRoomCode) return;
    setBusyId(friend.userId);
    setFeedback(null);
    try {
      await sendGameInvite(friend.userId, currentRoomCode);
      setInvitedIds((prev) => ({ ...prev, [friend.userId]: true }));
      setFeedback({
        type: 'ok',
        text: `Invited ${friend.displayName} to room ${currentRoomCode}!`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Could not send invite.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleJoinInvite = async (inv: GameInviteEntry) => {
    try {
      await dismissGameInvite(inv.id);
    } catch {}
    onClose();
    onJoinRoom(inv.roomCode);
  };

  const handleDismissInvite = async (inviteId: string) => {
    try {
      await dismissGameInvite(inviteId);
    } catch {}
    await loadAll();
  };

  const onlineCount = friends.filter((f) => f.online).length;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 sm:p-5 flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
          <div className="flex items-center space-x-2">
            <Users className="w-5 h-5 text-emerald-400" />
            <h3 className="font-black text-base sm:text-lg text-white">Friends</h3>
            <span className="text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full">
              {onlineCount} online
            </span>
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

        {/* Live Search Bar of Available User Accounts */}
        <div className="relative mb-3" ref={searchBoxRef}>
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              maxLength={30}
              placeholder="Search players by name or @username..."
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearchOpen(false);
              }}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-8 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {(searchQuery || searchOpen) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSearchOpen(false);
                }}
                className="p-1 absolute right-2 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {searchOpen && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-slate-950 border border-slate-700 rounded-xl shadow-2xl max-h-60 overflow-y-auto divide-y divide-slate-800/80">
              {searching && searchResults.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400">Searching players...</div>
              ) : searchResults.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-500">
                  {searchQuery.trim()
                    ? `No players found matching "${searchQuery.trim()}"`
                    : 'No other accounts registered yet.'}
                </div>
              ) : (
                searchResults.map((u) => (
                  <div
                    key={u.userId}
                    className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-900/90 transition"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        onViewPlayerStats(u.userId);
                      }}
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                      title={`View ${u.displayName}'s stats`}
                    >
                      <div className="relative flex-shrink-0">
                        <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-600 flex items-center justify-center text-lg">
                          {u.avatarEmoji}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-slate-950 ${
                            u.online ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white group-hover:text-emerald-300 group-hover:underline truncate">
                          {u.displayName}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono truncate">
                          @{u.username} · {u.gamesWon}W / {u.gamesPlayed}G
                        </div>
                      </div>
                    </button>

                    <div className="flex-shrink-0">
                      {u.relationship === 'none' && (
                        <button
                          type="button"
                          disabled={busyId === u.userId}
                          onClick={() => handleSendRequestToUser(u)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold flex items-center space-x-1 cursor-pointer"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>Add</span>
                        </button>
                      )}
                      {u.relationship === 'outgoing_pending' && (
                        <button
                          type="button"
                          disabled={busyId === u.userId}
                          onClick={() => handleCancelFromSearch(u)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-950/80 text-amber-300 border border-amber-500/40 text-[11px] font-bold cursor-pointer"
                          title="Click to cancel request"
                        >
                          Sent
                        </button>
                      )}
                      {u.relationship === 'incoming_pending' && (
                        <button
                          type="button"
                          disabled={busyId === u.userId}
                          onClick={() => handleAcceptFromSearch(u)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center space-x-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>Accept</span>
                        </button>
                      )}
                      {u.relationship === 'friends' && (
                        <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold inline-flex items-center space-x-1">
                          <UserCheck className="w-3 h-3" />
                          <span>Friends</span>
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`mb-2.5 px-3 py-1.5 rounded-xl text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
                : 'bg-rose-950/70 border-rose-500/50 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800 mb-3 flex-shrink-0">
          <button
            type="button"
            onClick={() => setTab('friends')}
            className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 transition cursor-pointer ${
              tab === 'friends' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <span>Friends ({friends.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 transition cursor-pointer ${
              tab === 'requests' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <span>Requests</span>
            {incoming.length > 0 && (
              <span className="bg-rose-500 text-white text-[10px] font-black px-1.5 rounded-full">
                {incoming.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 transition cursor-pointer ${
              tab === 'leaderboard' ? 'bg-amber-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Rankings</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-2">
          {loading && friends.length === 0 && incoming.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">Loading friends...</div>
          ) : tab === 'friends' ? (
            <>
              {/* Active Game Invites */}
              {invites.length > 0 && (
                <div className="space-y-1.5 mb-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    Game Invites
                  </div>
                  {invites.map((inv) => (
                    <div
                      key={inv.id}
                      className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/50 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xl">{inv.fromAvatarEmoji}</span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">
                            {inv.fromDisplayName} invited you!
                          </div>
                          <div className="text-[11px] font-mono text-amber-300 font-bold">
                            Room {inv.roomCode}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => handleJoinInvite(inv)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                        >
                          Join
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDismissInvite(inv.id)}
                          className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white cursor-pointer"
                          title="Dismiss invite"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {friends.length === 0 ? (
                <div className="py-10 text-center space-y-1">
                  <Users className="w-8 h-8 text-slate-600 mx-auto" />
                  <div className="text-sm font-bold text-slate-300">No friends yet</div>
                  <div className="text-xs text-slate-500">
                    Add friends by username above, or click any player's name during a game!
                  </div>
                </div>
              ) : (
                friends.map((f) => (
                  <div
                    key={f.userId}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                      f.online
                        ? 'bg-slate-800/80 border-emerald-500/35'
                        : 'bg-slate-800/50 border-slate-700/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onViewPlayerStats(f.userId)}
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                      title={`View ${f.displayName}'s stats`}
                    >
                      <div className="relative flex-shrink-0">
                        <div className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-600 flex items-center justify-center text-xl">
                          {f.avatarEmoji}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-slate-900 ${
                            f.online ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                          title={f.online ? 'Online' : 'Offline'}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-sm text-white group-hover:text-emerald-300 group-hover:underline truncate max-w-[130px]">
                            {f.displayName}
                          </span>
                          {f.online && f.currentRoomCode && (
                            <span className="text-[10px] font-mono font-bold bg-indigo-500/25 text-indigo-200 border border-indigo-400/50 px-1.5 py-0.2 rounded">
                              In {f.currentRoomCode}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          @{f.username} · {f.gamesWon}W · {f.roundWinRate}% R · Avg {f.avgRoundScore}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {f.online && f.currentRoomCode && f.currentRoomCode !== currentRoomCode && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onJoinRoom(f.currentRoomCode!);
                          }}
                          className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold transition cursor-pointer"
                          title={`Join room ${f.currentRoomCode}`}
                        >
                          Join
                        </button>
                      )}
                      {currentRoomCode && f.currentRoomCode !== currentRoomCode && (
                        <button
                          type="button"
                          disabled={busyId === f.userId || invitedIds[f.userId]}
                          onClick={() => handleInvite(f)}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center space-x-1 border transition cursor-pointer ${
                            invitedIds[f.userId]
                              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                              : 'bg-emerald-600/25 hover:bg-emerald-600 text-emerald-200 hover:text-white border-emerald-500/50'
                          }`}
                          title={`Invite ${f.displayName} to room ${currentRoomCode}`}
                        >
                          {invitedIds[f.userId] ? <Check className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                          <span>{invitedIds[f.userId] ? 'Sent' : 'Invite'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === f.userId}
                        onClick={() => handleRemove(f.userId, `Removed ${f.displayName} from friends.`)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 transition cursor-pointer"
                        title="Remove friend"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </>
          ) : tab === 'requests' ? (
            <div className="space-y-3">
              {/* Incoming */}
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Incoming ({incoming.length})
                </div>
                {incoming.length === 0 ? (
                  <div className="text-xs text-slate-500 py-2">No incoming friend requests.</div>
                ) : (
                  <div className="space-y-1.5">
                    {incoming.map((r) => (
                      <div
                        key={r.userId}
                        className="p-2.5 rounded-xl bg-slate-800/70 border border-indigo-500/40 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xl">{r.avatarEmoji}</span>
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-white truncate">{r.displayName}</div>
                            <div className="text-[10px] text-slate-400 font-mono truncate">@{r.username}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            type="button"
                            disabled={busyId === r.userId}
                            onClick={() => handleRespond(r.userId, 'accept')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            disabled={busyId === r.userId}
                            onClick={() => handleRespond(r.userId, 'decline')}
                            className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-rose-600 text-slate-200 hover:text-white text-xs font-bold cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Outgoing */}
              <div className="pt-2 border-t border-slate-800">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Sent ({outgoing.length})
                </div>
                {outgoing.length === 0 ? (
                  <div className="text-xs text-slate-500 py-2">No outgoing requests.</div>
                ) : (
                  <div className="space-y-1.5">
                    {outgoing.map((r) => (
                      <div
                        key={r.userId}
                        className="p-2.5 rounded-xl bg-slate-800/50 border border-slate-700/60 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xl">{r.avatarEmoji}</span>
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-white truncate">{r.displayName}</div>
                            <div className="text-[10px] text-slate-400 font-mono truncate">@{r.username} · Pending</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === r.userId}
                          onClick={() => handleRemove(r.userId, `Cancelled request to ${r.displayName}.`)}
                          className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-rose-600 text-slate-200 hover:text-white text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Friends Leaderboard Tab */
            lbEntries.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Add friends and finish matches to see your friends rankings!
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
                {lbEntries.map((entry) => {
                  const isMe = entry.userId === currentUserId;
                  const medal =
                    entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : `#${entry.rank}`;
                  return (
                    <button
                      key={entry.userId}
                      type="button"
                      onClick={() => onViewPlayerStats(entry.userId)}
                      className={`w-full text-left grid grid-cols-12 items-center px-2.5 py-2 rounded-xl border text-xs transition hover:border-emerald-400/70 cursor-pointer ${
                        isMe
                          ? 'bg-indigo-950/60 border-indigo-400/60'
                          : entry.rank === 1
                          ? 'bg-amber-500/10 border-amber-500/40'
                          : 'bg-slate-800/60 border-slate-700/60 hover:bg-slate-800'
                      }`}
                    >
                      <span className="col-span-1 font-mono font-black text-slate-300">{medal}</span>
                      <div className="col-span-5 flex items-center gap-2 min-w-0">
                        <span className="text-base flex-shrink-0">{entry.avatarEmoji}</span>
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {entry.displayName}{' '}
                            {isMe && <span className="text-indigo-300 text-[10px]">(You)</span>}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            @{entry.username} · {entry.gamesPlayed}G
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
            )
          )}
        </div>
      </div>
    </div>
  );
};
