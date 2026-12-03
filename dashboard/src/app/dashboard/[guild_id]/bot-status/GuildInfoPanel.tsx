import { StatusData } from './types';
import { Loader2, Check, RotateCw } from 'lucide-react';

/** 対象サーバーの情報・DB種別・Heartbeat・IPC 同期キューと、強制再同期のボタン */
export default function GuildInfoPanel({ guildId, data, reloadingBot, onForceReload: handleForceReload }: {
  guildId: string;
  data: StatusData | null;
  reloadingBot: boolean;
  onForceReload: () => void;
}) {
  return (
    <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-800">
        <div>
          <h3 className="font-mecha text-base font-bold text-white flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-500"></span>
            対象Discordサーバー情報
          </h3>
          <p className="font-tech text-xs text-zinc-400 mt-1">
            ID: <span className="text-zinc-200 font-mono">{guildId}</span>
            {data?.discord.guildName && (
              <span className="ml-2">/ 名前: <strong className="text-white">{data.discord.guildName}</strong></span>
            )}
          </p>
        </div>

        {/* 強制再同期ボタン */}
        <button
          onClick={handleForceReload}
          disabled={reloadingBot}
          className="font-tech flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-300 hover:text-white px-4 py-2 rounded-lg text-xs font-bold border border-zinc-700 transition-colors self-start sm:self-auto"
          title="Bot本体のキャッシュを強制的に再読み込みします"
        >
          <RotateCw className={`w-3.5 h-3.5 text-cyan-400 ${reloadingBot ? 'animate-spin' : ''}`} />
          {reloadingBot ? '再同期中...' : 'Botへ全設定の強制再同期を要求'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-black/30 border border-zinc-800/80 p-3.5 rounded-lg">
          <div className="font-tech text-xs text-zinc-500 mb-1">データベース種別</div>
          <div className="font-mecha text-sm font-bold text-white">
            {data?.db.isDedicated ? (
              <span className="text-cyan-300 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" /> 専用 Supabase (独立運用)
              </span>
            ) : (
              <span className="text-amber-300">共有マスターDB (標準)</span>
            )}
          </div>
        </div>

        <div className="bg-black/30 border border-zinc-800/80 p-3.5 rounded-lg">
          <div className="font-tech text-xs text-zinc-500 mb-1">Bot生存確認 (Heartbeat)</div>
          <div className="font-mecha text-sm font-bold text-white">
            {data?.bot.ok ? (
              <span className="text-green-400 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" /> 正常受信中 ({data.bot.secondsAgo ?? 0}秒前)
              </span>
            ) : (
              <span className="text-red-400">応答なし (オフライン)</span>
            )}
          </div>
        </div>

        <div className="bg-black/30 border border-zinc-800/80 p-3.5 rounded-lg">
          <div className="font-tech text-xs text-zinc-500 mb-1">IPC 同期キュー</div>
          <div className="font-mecha text-sm font-bold text-white">
            {data?.ipc.synchronized ? (
              <span className="text-green-400 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" /> すべての設定が反映済み
              </span>
            ) : (
              <span className="text-amber-400 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> {data?.ipc.pendingCount}件の同期処理待機中
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
