import { StatusData } from './types';
import { Database, Server, Radio, CheckCircle2, XCircle, AlertTriangle, Loader2 } from 'lucide-react';

/** コアシステム稼働状況（Supabase・VPS・Discord の3枚のカード） */
export default function CoreServices({ data, loading }: { data: StatusData | null; loading: boolean }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-mecha text-sm font-bold tracking-wider text-cyan-400 uppercase flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse"></span>
          コアシステム稼働状況 (Core Services)
        </h2>
        {data?.checkedAt && (
          <span className="font-tech text-xs text-zinc-500">
            最終診断: {new Date(data.checkedAt).toLocaleTimeString()}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {/* Supabase (Database) */}
        <div className="mecha-clip-sm bg-black/40 border border-zinc-800 p-4 flex items-center gap-3.5 relative overflow-hidden">
          <div className="w-10 h-10 rounded-full bg-zinc-900 flex items-center justify-center flex-shrink-0 border border-zinc-800">
            <Database className="w-4 h-4 text-zinc-300" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-tech text-xs text-zinc-500 flex items-center gap-1.5">
              {data?.db.isDedicated ? 'Supabase (サーバー専用DB)' : 'Supabase (共有DB)'}
              {data?.db.isDedicated && (
                <span className="text-[10px] bg-cyan-950/80 text-cyan-300 border border-cyan-800 px-1.5 py-0.2 rounded font-bold">専用</span>
              )}
            </div>
            {loading ? (
              <div className="text-sm text-zinc-500 flex items-center gap-1.5 font-tech">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> 診断中...
              </div>
            ) : data?.db.ok ? (
              <div className="text-sm text-green-400 font-semibold flex items-center gap-1.5 font-tech">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                接続中 <span className="text-zinc-500 font-normal">({data.db.latencyMs}ms)</span>
              </div>
            ) : (
              <div className="text-sm text-red-400 font-semibold flex items-center gap-1.5 font-tech" title={data?.db.error || ''}>
                <XCircle className="w-4 h-4 text-red-400 flex-shrink-0" /> 接続失敗
              </div>
            )}
          </div>
        </div>

        {/* VPS (Bot本体) */}
        <div className="mecha-clip-sm bg-black/40 border border-zinc-800 p-4 flex items-center gap-3.5 relative overflow-hidden">
          <div className="w-10 h-10 rounded-full bg-zinc-900 flex items-center justify-center flex-shrink-0 border border-zinc-800">
            <Server className="w-4 h-4 text-zinc-300" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-tech text-xs text-zinc-500">VPS接続状況（本体）</div>
            {loading ? (
              <div className="text-sm text-zinc-500 flex items-center gap-1.5 font-tech">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> 診断中...
              </div>
            ) : data?.bot.ok ? (
              <div className="text-sm text-green-400 font-semibold flex items-center gap-1.5 font-tech">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                稼働中{' '}
                {data.bot.latencyMs !== null ? (
                  <span className="text-zinc-500 font-normal">({data.bot.latencyMs}ms)</span>
                ) : data.bot.secondsAgo !== null ? (
                  <span className="text-zinc-500 font-normal">({data.bot.secondsAgo}秒前)</span>
                ) : null}
              </div>
            ) : (
              <div className="text-sm text-red-400 font-semibold flex items-center gap-1.5 font-tech">
                <XCircle className="w-4 h-4 text-red-400 flex-shrink-0" /> 停止中 (オフライン)
              </div>
            )}
          </div>
        </div>

        {/* Discord Bot連携 */}
        <div className="mecha-clip-sm bg-black/40 border border-zinc-800 p-4 flex items-center gap-3.5 relative overflow-hidden">
          <div className="w-10 h-10 rounded-full bg-zinc-900 flex items-center justify-center flex-shrink-0 border border-zinc-800">
            <Radio className="w-4 h-4 text-zinc-300" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-tech text-xs text-zinc-500">Discord サーバー連携</div>
            {loading ? (
              <div className="text-sm text-zinc-500 flex items-center gap-1.5 font-tech">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> 診断中...
              </div>
            ) : data?.discord.ok ? (
              <div className="text-sm text-green-400 font-semibold flex items-center gap-1.5 font-tech">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                連携正常 <span className="text-zinc-500 font-normal">({data.discord.latencyMs}ms)</span>
              </div>
            ) : (
              <div className="text-sm text-amber-400 font-semibold flex items-center gap-1.5 font-tech" title={data?.discord.error || ''}>
                <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" /> 連携エラー
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
