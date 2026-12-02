import { ConnStatus } from './types';
import { Loader2, Database, Server, CheckCircle2, XCircle, PlusCircle } from 'lucide-react';

const clientId = process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID || '';

/** Supabase・VPS の接続状況と、Bot の招待リンク */
export default function ConnectionStatus({ status, statusLoading }: {
  status: { supabase: ConnStatus; render: ConnStatus; clientId: string | null } | null;
  statusLoading: boolean;
}) {
  const inviteClientId = status?.clientId || clientId;

  return (
    <>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-6">
      {/* Supabase */}
      <div className="mecha-clip-sm bg-black/40 border border-zinc-800 p-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-zinc-900 flex items-center justify-center flex-shrink-0">
          <Database className="w-4 h-4 text-zinc-400" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-tech text-xs text-zinc-500">Supabase (Database)</div>
          {statusLoading ? (
            <div className="text-sm text-zinc-500 flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> 確認中...</div>
          ) : status?.supabase.ok ? (
            <div className="text-sm text-green-400 font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> 接続中 {status.supabase.latencyMs !== undefined && <span className="text-zinc-500 font-normal">({status.supabase.latencyMs}ms)</span>}
            </div>
          ) : (
            <div className="text-sm text-red-400 font-semibold flex items-center gap-1.5" title={status?.supabase.error}>
              <XCircle className="w-4 h-4" /> 接続エラー
            </div>
          )}
        </div>
      </div>

      {/* VPS / Bot */}
      <div className="mecha-clip-sm bg-black/40 border border-zinc-800 p-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-zinc-900 flex items-center justify-center flex-shrink-0">
          <Server className="w-4 h-4 text-zinc-400" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-tech text-xs text-zinc-500">VPS接続状況（本体）</div>
          {statusLoading ? (
            <div className="text-sm text-zinc-500 flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> 確認中...</div>
          ) : !status?.render.configured ? (
            <div className="text-sm text-zinc-500" title="Vercelの環境変数 VPS_BOT_HEALTH_URL または RENDER_BOT_HEALTH_URL が未設定です">未設定</div>
          ) : status.render.ok ? (
            <div className="text-sm text-green-400 font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> 稼働中 {status.render.latencyMs !== undefined && <span className="text-zinc-500 font-normal">({status.render.latencyMs}ms)</span>}
            </div>
          ) : (
            <div className="text-sm text-red-400 font-semibold flex items-center gap-1.5" title={status.render.error}>
              <XCircle className="w-4 h-4" /> 接続エラー
            </div>
          )}
        </div>
      </div>
    </div>

    {/* Invite Bot */}
    {inviteClientId ? (
      <a
        href={`https://discord.com/oauth2/authorize?client_id=${inviteClientId}&permissions=8&scope=bot%20applications.commands`}
        target="_blank"
        rel="noopener noreferrer"
        className="mecha-clip-sm mb-6 flex items-center justify-center gap-2 bg-gradient-to-r from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 transition-all text-white font-mecha font-bold py-3 px-4 border border-red-500/30 shadow-lg shadow-red-900/30"
      >
        <PlusCircle className="w-4 h-4" />
        新しいサーバーにBotを招待する
      </a>
    ) : !statusLoading && (
      <div className="mecha-clip-sm mb-6 flex items-center justify-center gap-2 bg-zinc-900 text-zinc-500 font-tech text-sm py-3 px-4 border border-zinc-800">
        招待リンクを取得できませんでした(DISCORD_BOT_TOKENを確認してください)
      </div>
    )}
    </>
  );
}
