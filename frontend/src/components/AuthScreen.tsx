import React, { useState } from 'react';
import { UserProfile, UserStats } from 'shared';
import { AVATAR_OPTIONS, ApiError, loginAccount, registerAccount } from '../utils/api';
import { BrandLogo } from './BrandLogo';
import { AlertCircle, LogIn, UserPlus } from 'lucide-react';

interface AuthScreenProps {
  invitedRoomCode?: string | null;
  onAuthenticated: (user: UserProfile, stats: UserStats) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  invitedRoomCode,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatarEmoji, setAvatarEmoji] = useState('🃏');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setError('Please enter your username and password.');
      return;
    }

    if (mode === 'register') {
      if (cleanUser.length < 3) {
        setError('Username must be at least 3 characters.');
        return;
      }
      if (!/^[a-zA-Z0-9_-]+$/.test(cleanUser)) {
        setError('Username can only use letters, numbers, _ and -.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await loginAccount(cleanUser, password)
          : await registerAccount({
              username: cleanUser,
              password,
              displayName: displayName.trim() || cleanUser,
              avatarEmoji,
            });
      onAuthenticated(res.user, res.stats);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900/90 border border-slate-700/80 rounded-2xl shadow-2xl p-5 sm:p-7 backdrop-blur-md">
        <div className="text-center mb-5">
          <BrandLogo className="w-14 h-14 mx-auto shadow-xl mb-3 rounded-2xl" />
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            Least Count
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Sign in to play, track stats &amp; climb the leaderboard
          </p>
        </div>

        {/* Invite Room Banner */}
        {invitedRoomCode && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-emerald-950/70 border border-emerald-500/50 text-center">
            <div className="text-xs text-emerald-200 font-semibold">
              You were invited to room{' '}
              <span className="font-mono font-black text-emerald-300 tracking-widest text-sm">
                {invitedRoomCode}
              </span>
            </div>
            <div className="text-[11px] text-emerald-300/80 mt-0.5">
              Sign in or create an account to join immediately
            </div>
          </div>
        )}

        {/* Mode Toggle Tabs */}
        <div className="grid grid-cols-2 gap-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800 mb-4">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
              mode === 'login'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
              mode === 'register'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Create Account</span>
          </button>
        </div>

        {/* Error Message */}
        {error && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-rose-950/80 border border-rose-500/60 text-rose-200 text-xs flex items-start space-x-2">
            <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
              Username
            </label>
            <input
              type="text"
              autoComplete="username"
              maxLength={20}
              placeholder="e.g. maya_99"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {mode === 'register' && (
            <>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                  Display Name <span className="text-slate-500 font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={20}
                  placeholder="How friends see you at the table"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Pick Avatar
                </label>
                <div className="grid grid-cols-6 gap-1.5">
                  {AVATAR_OPTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setAvatarEmoji(emoji)}
                      className={`h-9 rounded-lg text-lg flex items-center justify-center border transition cursor-pointer ${
                        avatarEmoji === emoji
                          ? 'bg-indigo-600/40 border-indigo-400 scale-105 shadow'
                          : 'bg-slate-800/80 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
              Password
            </label>
            <input
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                Confirm Password
              </label>
              <input
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`w-full py-3 rounded-xl font-black text-sm text-white shadow-lg transition active:scale-98 cursor-pointer disabled:opacity-60 mt-1 ${
              mode === 'login'
                ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/30 ring-1 ring-emerald-400'
                : 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/30 ring-1 ring-indigo-400'
            }`}
          >
            {submitting
              ? mode === 'login'
                ? 'Signing in...'
                : 'Creating account...'
              : mode === 'login'
              ? invitedRoomCode
                ? `SIGN IN & JOIN ${invitedRoomCode}`
                : 'SIGN IN'
              : invitedRoomCode
              ? `CREATE ACCOUNT & JOIN ${invitedRoomCode}`
              : 'CREATE ACCOUNT'}
          </button>
        </form>
      </div>
    </div>
  );
};
