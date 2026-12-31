import React, { useState } from 'react';
import { FUNNY_LINES, FUNNY_STICKERS, QUICK_EMOJIS } from '../utils/reactions';
import { Send, Smile, Sparkles, X } from 'lucide-react';

interface ChatReactionTrayProps {
  onSendChat: (message: string) => void;
  onClose: () => void;
  compact?: boolean;
}

export const ChatReactionTray: React.FC<ChatReactionTrayProps> = ({
  onSendChat,
  onClose,
  compact = false,
}) => {
  const [tab, setTab] = useState<'stickers' | 'funny' | 'emojis'>('stickers');
  const [customText, setCustomText] = useState('');

  const handleSend = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    onSendChat(clean);
    onClose();
  };

  return (
    <div
      className={`bg-slate-900/95 border border-indigo-500/60 rounded-2xl p-2.5 shadow-2xl backdrop-blur flex flex-col space-y-2 ${
        compact ? 'w-72 sm:w-80' : 'w-full'
      }`}
    >
      {/* Tabs + Close */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-0.5 sm:gap-1 bg-slate-950/70 p-0.5 rounded-lg border border-slate-800 min-w-0">
          <button
            type="button"
            onClick={() => setTab('stickers')}
            className={`px-2 py-1 rounded-md text-[10px] sm:text-[11px] font-bold flex items-center space-x-1 transition cursor-pointer whitespace-nowrap ${
              tab === 'stickers' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>Stickers</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('funny')}
            className={`px-2 py-1 rounded-md text-[10px] sm:text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
              tab === 'funny' ? 'bg-amber-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            Funny
          </button>
          <button
            type="button"
            onClick={() => setTab('emojis')}
            className={`px-2 py-1 rounded-md text-[10px] sm:text-[11px] font-bold flex items-center space-x-1 transition cursor-pointer whitespace-nowrap ${
              tab === 'emojis' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Smile className="w-3 h-3" />
            <span>Emojis</span>
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          aria-label="Close reactions"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tab Content */}
      {tab === 'stickers' && (
        <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
          {FUNNY_STICKERS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSend(s.token)}
              className="flex flex-col items-center justify-center p-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 hover:border-indigo-400 transition active:scale-90 cursor-pointer"
              title={`Send ${s.label} sticker`}
            >
              <span className="text-2xl leading-none">{s.emoji}</span>
              <span className="text-[9px] font-black tracking-wide text-slate-200 mt-1 leading-none">
                {s.label}
              </span>
            </button>
          ))}
        </div>
      )}

      {tab === 'funny' && (
        <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-0.5">
          {FUNNY_LINES.map((line) => (
            <button
              key={line}
              type="button"
              onClick={() => handleSend(line)}
              className="bg-slate-800 hover:bg-indigo-600 text-white text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-slate-700 hover:border-indigo-400 transition active:scale-95 cursor-pointer"
            >
              {line}
            </button>
          ))}
        </div>
      )}

      {tab === 'emojis' && (
        <div className="grid grid-cols-8 gap-1 max-h-36 overflow-y-auto pr-0.5">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleSend(emoji)}
              className="h-8 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700/60 hover:border-emerald-400 text-lg flex items-center justify-center transition active:scale-90 cursor-pointer"
              title={`Send ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Custom Message Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (customText.trim()) {
            handleSend(customText);
            setCustomText('');
          }
        }}
        className="flex space-x-1.5 pt-1.5 border-t border-slate-800"
      >
        <input
          type="text"
          maxLength={60}
          placeholder="Type a message..."
          value={customText}
          onChange={(e) => setCustomText(e.target.value)}
          className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={!customText.trim()}
          className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1 transition cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Send</span>
        </button>
      </form>
    </div>
  );
};
