export interface FunnySticker {
  id: string;
  emoji: string;
  label: string;
  token: string; // Sent via existing chat_bubble (looks great in Activity Log & Lobby too)
  bg: string;
  anim: string;
}

export const FUNNY_STICKERS: FunnySticker[] = [
  { id: 'dead', emoji: '🤣', label: 'DEAD', token: '🤣 [DEAD]', bg: 'from-amber-400 to-yellow-300', anim: 'animate-bounce' },
  { id: 'clown', emoji: '🤡', label: 'CLOWN', token: '🤡 [CLOWN]', bg: 'from-rose-400 to-pink-300', anim: 'sticker-wiggle' },
  { id: 'cry', emoji: '😭', label: 'NOOO!', token: '😭 [NOOO!]', bg: 'from-sky-400 to-cyan-300', anim: 'sticker-wiggle' },
  { id: 'rip', emoji: '💀', label: 'R.I.P.', token: '💀 [R.I.P.]', bg: 'from-slate-300 to-slate-100', anim: 'animate-pulse' },
  { id: 'shock', emoji: '😱', label: 'OMG!', token: '😱 [OMG!]', bg: 'from-violet-400 to-fuchsia-300', anim: 'animate-bounce' },
  { id: 'boss', emoji: '😎', label: 'BOSS', token: '😎 [BOSS]', bg: 'from-emerald-400 to-teal-300', anim: 'sticker-pop' },
  { id: 'mercy', emoji: '🙏', label: 'MERCY', token: '🙏 [MERCY]', bg: 'from-orange-300 to-amber-200', anim: 'animate-pulse' },
  { id: 'zzz', emoji: '😴', label: 'ZZZ...', token: '😴 [ZZZ...]', bg: 'from-indigo-400 to-blue-300', anim: 'animate-pulse' },
  { id: 'rigged', emoji: '😤', label: 'RIGGED!', token: '😤 [RIGGED!]', bg: 'from-red-500 to-orange-400', anim: 'sticker-wiggle' },
  { id: 'jackpot', emoji: '🤑', label: 'LUCKY!', token: '🤑 [LUCKY!]', bg: 'from-lime-400 to-emerald-300', anim: 'animate-bounce' },
  { id: 'cold', emoji: '🥶', label: 'COLD', token: '🥶 [COLD]', bg: 'from-cyan-400 to-sky-300', anim: 'sticker-wiggle' },
  { id: 'party', emoji: '🥳', label: 'GG EZ', token: '🥳 [GG EZ]', bg: 'from-yellow-300 to-emerald-300', anim: 'animate-bounce' },
];

export const FUNNY_LINES: string[] = [
  'My cards are trash 🗑️',
  'Deck hates me 😭',
  'Wrong show incoming 🤡',
  'Hurry up turtle 🐢',
  'Pure skill, zero luck 😎',
  "I'm sweating rn 😅",
  'Stop taking my cards 😤',
  'Show if you dare 😏',
  'Please spare me 🙏',
  'Brain loading... ⏳',
  'Karma is coming 😈',
  'GG! 👏',
  'Nice play! 🔥',
  'Show time! 🏆',
];

export const QUICK_EMOJIS: string[] = [
  '😂', '🤣', '😅', '😭', '🤡', '💀', '😱', '😎',
  '🔥', '👏', '🤞', '🙏', '😈', '🫡', '🐢', '🍀',
  '👀', '😤', '🥳', '🍕', '💤', '⚡', '🏆', '💣',
];

const STICKER_BY_TOKEN = new Map<string, FunnySticker>(
  FUNNY_STICKERS.map((s) => [s.token, s])
);

export function findStickerByMessage(message?: string): FunnySticker | null {
  if (!message) return null;
  return STICKER_BY_TOKEN.get(message.trim()) || null;
}
