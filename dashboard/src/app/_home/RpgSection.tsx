import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Guild } from './types';
import { ChevronRight, Loader2, Sparkles } from 'lucide-react';

/**
 * RPG設定（ELYSIA — エリシア魔法学院）。サーバーを選んで /dashboard/[guild_id]/rpg へ。
 * マイクラシステム・大学サークル用と同じく、メインのダッシュボードとは別の画面として入る。
 */
export default function RpgSection({ guilds, loading }: { guilds: Guild[]; loading: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-8">
      <div className="mb-4">
        <div className="font-tech text-[10px] tracking-[0.2em] text-violet-300/80 uppercase mb-0.5">RPG System // ELYSIA</div>
        <h2 className="font-mecha text-base font-bold text-white flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-violet-400"></span>
          RPG設定
        </h2>
      </div>

      <button
        onClick={() => setOpen((v) => !v)}
        className={`w-full mecha-clip-sm flex items-center gap-4 p-4 text-left border transition-all ${
          open ? 'bg-violet-950/30 border-violet-700/60' : 'bg-black/40 border-zinc-800 hover:border-violet-800/60 hover:bg-violet-950/20'
        }`}
      >
        <div className="w-11 h-11 rounded-lg bg-gradient-to-br from-violet-600/60 to-indigo-900/60 border border-violet-700/40 flex items-center justify-center flex-shrink-0">
          <Sparkles className="w-5 h-5 text-amber-200" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-mecha font-bold text-sm text-white">ELYSIA — エリシア魔法学院（ドット絵RPG）</div>
          <div className="font-tech text-[11px] text-zinc-500">
            公開ON/OFF・物語の文言・難易度 / 節目の報酬（鯖内通貨）/ プレイヤー一覧
          </div>
        </div>
        <ChevronRight className={`w-4 h-4 text-zinc-500 transition-transform flex-shrink-0 ${open ? 'rotate-90' : ''}`} />
      </button>

      {open && (
        <div className="mt-3 bg-neutral-900/80 border border-violet-900/30 mecha-clip shadow-[0_0_25px_-10px_rgba(139,92,246,0.3)] p-5">
          <div className="font-tech text-[11px] text-zinc-500 mb-3">RPGを設定するサーバーを選んでください</div>
          {loading ? (
            <div className="text-center py-6 text-zinc-500 flex items-center justify-center gap-2 font-tech text-sm">
              <Loader2 className="w-4 h-4 animate-spin text-violet-500" /> 読み込み中...
            </div>
          ) : guilds.length === 0 ? (
            <div className="font-tech text-sm text-zinc-500 text-center py-4">参加しているサーバーが見つかりません。</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {guilds.map((g) => (
                <button
                  key={g.id}
                  onClick={() => router.push(`/dashboard/${g.id}/rpg`)}
                  className="group flex items-center gap-3 rounded-lg bg-black/40 hover:bg-violet-950/30 border border-zinc-800 hover:border-violet-700/50 px-3 py-2.5 text-left transition-all"
                >
                  {g.icon ? (
                    <img src={`https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png`} alt="" className="w-8 h-8 rounded-full flex-shrink-0" />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center text-sm font-bold flex-shrink-0">{g.name.charAt(0)}</div>
                  )}
                  <span className="font-mecha text-sm font-bold text-zinc-200 group-hover:text-white truncate flex-1">{g.name}</span>
                  <ChevronRight className="w-4 h-4 text-zinc-600 group-hover:text-violet-400 flex-shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
