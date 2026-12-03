import { useState } from 'react';
import { Guild } from './types';
import { ChevronRight, ServerCrash, Loader2, Search } from 'lucide-react';

/** 本体 Bot のサーバー一覧（名前・ID で絞り込める） */
export default function GuildList({ guilds, loading, error, onSelect: handleSelectGuild }: {
  guilds: Guild[];
  loading: boolean;
  error: string;
  onSelect: (guildId: string) => void;
}) {
  const [guildSearchTerm, setGuildSearchTerm] = useState('');

  const filteredGuilds = guilds.filter((g) => {
    if (!guildSearchTerm.trim()) return true;
    const term = guildSearchTerm.toLowerCase();
    return (
      (g.name && g.name.toLowerCase().includes(term)) ||
      (g.id && String(g.id).includes(term))
    );
  });

  return (
    <div className="mecha-corners mecha-scan-wrap mecha-grid-bg bg-neutral-900/80 border border-red-900/40 mecha-clip shadow-[0_0_35px_-10px_rgba(255,43,61,0.35)] p-6 md:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-3 border-b border-red-900/30">
        <h2 className="font-mecha text-lg font-bold flex items-center gap-2 text-zinc-200">
          <span className="mecha-led w-1.5 h-1.5 rounded-full bg-red-500 text-red-500" />
          サーバー一覧 ({filteredGuilds.length}/{guilds.length})
        </h2>

        {/* リアルタイムサーバー検索バー */}
        <div className="relative min-w-[240px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="text"
            placeholder="🔍 サーバー名 / IDで検索..."
            value={guildSearchTerm}
            onChange={(e) => setGuildSearchTerm(e.target.value)}
            className="w-full bg-black/60 border border-zinc-700 rounded-lg pl-9 pr-10 py-1.5 text-xs text-white focus:outline-none focus:border-red-500 transition-colors font-tech placeholder:text-zinc-500"
          />
          {guildSearchTerm && (
            <button
              onClick={() => setGuildSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-500 hover:text-zinc-300 font-tech"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mecha-clip-sm bg-red-950/50 text-red-200 p-4 mb-4 border border-red-900/60 flex items-start gap-3">
          <ServerCrash className="w-5 h-5 flex-shrink-0 mt-0.5 text-red-400" />
          <div className="font-tech text-sm">
            {error}
            <div className="mt-2 opacity-80">
              Vercelの環境変数に「DISCORD_BOT_TOKEN」が正しく設定されているか確認してください。
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center py-14 text-zinc-500 flex flex-col items-center gap-3 font-tech text-sm">
          <Loader2 className="w-6 h-6 animate-spin text-red-500" />
          読み込み中...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredGuilds.map((guild) => (
            <button
              key={guild.id}
              onClick={() => handleSelectGuild(guild.id)}
              className="mecha-clip-sm group flex items-center gap-4 bg-black/40 hover:bg-red-950/20 transition-all p-4 border border-zinc-800 hover:border-red-800/60 text-left"
            >
              {guild.icon ? (
                <img
                  src={`https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png`}
                  alt={guild.name}
                  className="w-12 h-12 rounded-full ring-2 ring-zinc-800 group-hover:ring-red-900/60 transition-all flex-shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-zinc-700 to-zinc-800 flex items-center justify-center text-lg font-bold flex-shrink-0 ring-2 ring-zinc-800 group-hover:ring-red-900/60 transition-all">
                  {guild.name.charAt(0)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-mecha font-bold text-base truncate group-hover:text-white transition-colors">{guild.name}</div>
                <div className="font-tech text-xs text-zinc-500 truncate">ID: {guild.id}</div>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-600 group-hover:text-red-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
            </button>
          ))}

          {filteredGuilds.length === 0 && !error && (
            <div className="col-span-full text-center py-14 text-zinc-500 font-tech text-sm">
              {guildSearchTerm ? `「${guildSearchTerm}」に一致するサーバーは見つかりませんでした。` : '参加しているサーバーが見つかりません。'}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
