import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Guild, McOverview } from './types';
import { ChevronRight, Loader2, CheckCircle2, XCircle, RefreshCw, Pickaxe } from 'lucide-react';

/** マイクラシステム（選択すると全サーバーの接続状況を表示。開いている間は 30 秒ごとに取り直す） */
export default function MinecraftSection({ guilds }: { guilds: Guild[] }) {
  const router = useRouter();
  const [mcOpen, setMcOpen] = useState(false);
  const [mcOverview, setMcOverview] = useState<McOverview | null>(null);
  const [mcLoading, setMcLoading] = useState(false);
  const [mcError, setMcError] = useState('');

  const fetchMcOverview = useCallback(async () => {
    setMcLoading(true);
    try {
      const res = await fetch('/api/minecraft-overview', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setMcOverview(data);
      setMcError('');
    } catch (e: any) {
      setMcError(`接続状況を取得できませんでした: ${e.message}`);
    } finally {
      setMcLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!mcOpen) return;
    fetchMcOverview();
    const t = setInterval(fetchMcOverview, 30_000);
    return () => clearInterval(t);
  }, [mcOpen, fetchMcOverview]);

  return (
    <div className="mt-8">
      <div className="flex items-center justify-between mb-4">
        <div>
          <div className="font-tech text-[10px] tracking-[0.2em] text-emerald-400/80 uppercase mb-0.5">
            Minecraft System // Bridge
          </div>
          <h2 className="font-mecha text-base font-bold text-white flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
            マイクラシステム
          </h2>
        </div>
        {mcOpen && (
          <button
            onClick={fetchMcOverview}
            className="font-tech text-xs text-zinc-500 hover:text-white flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 transition-colors"
            title="更新"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${mcLoading ? 'animate-spin' : ''}`} /> 更新
          </button>
        )}
      </div>

      <button
        onClick={() => setMcOpen((v) => !v)}
        className={`w-full mecha-clip-sm flex items-center gap-4 p-4 text-left border transition-all ${
          mcOpen
            ? 'bg-emerald-950/30 border-emerald-700/60'
            : 'bg-black/40 border-zinc-800 hover:border-emerald-800/60 hover:bg-emerald-950/20'
        }`}
      >
        <div className="w-11 h-11 rounded-lg bg-gradient-to-br from-emerald-600/60 to-emerald-900/60 border border-emerald-700/40 flex items-center justify-center flex-shrink-0">
          <Pickaxe className="w-5 h-5 text-emerald-200" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-mecha font-bold text-sm text-white">マイクラシステム（統合版 BDS 連携）</div>
          <div className="font-tech text-[11px] text-zinc-500">
            サーバー・アドオンの接続状況 / 入退出ログ / マイクラ内通貨 ＝ 鯖内通貨
          </div>
        </div>
        {mcOverview && (
          <div className="hidden sm:flex items-center gap-2 font-tech text-[11px]">
            <span className="text-green-400">接続中 {mcOverview.servers.filter((s) => s.online).length}</span>
            <span className="text-zinc-600">/</span>
            <span className="text-zinc-400">連携 {mcOverview.servers.length}</span>
          </div>
        )}
        <ChevronRight className={`w-4 h-4 text-zinc-500 transition-transform flex-shrink-0 ${mcOpen ? 'rotate-90' : ''}`} />
      </button>

      {mcOpen && (
        <div className="mt-3 mecha-corners bg-neutral-900/80 border border-emerald-900/30 mecha-clip shadow-[0_0_25px_-10px_rgba(16,185,129,0.3)] p-5">
          {mcLoading && !mcOverview ? (
            <div className="text-center py-10 text-zinc-500 flex flex-col items-center gap-3 font-tech text-sm">
              <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
              接続状況を確認中...
            </div>
          ) : mcError ? (
            <div className="font-tech text-sm text-red-300">{mcError}</div>
          ) : (
            <div className="space-y-3">
              {(mcOverview?.servers ?? []).length === 0 && (
                <div className="font-tech text-sm text-zinc-500 text-center py-4">
                  まだマイクラ連携しているサーバーはありません。下からサーバーを選んで設定してください。
                </div>
              )}
              {(mcOverview?.servers ?? []).map((s) => {
                const guild = guilds.find((g) => String(g.id) === s.guild_id);
                const outdated = !!s.addon_version && s.addon_version !== mcOverview?.latest_addon_version;
                return (
                  <button
                    key={s.guild_id}
                    onClick={() => router.push(`/dashboard/${s.guild_id}/minecraft`)}
                    className="w-full mecha-clip-sm bg-black/40 border border-zinc-800 hover:border-emerald-700/50 p-4 text-left transition-all group"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <div className="font-mecha font-bold text-sm text-white truncate">{guild?.name ?? s.guild_id}</div>
                        <div className="font-tech text-[10px] text-zinc-600 truncate">{s.server_name || 'Minecraft'}</div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-zinc-600 group-hover:text-emerald-400 flex-shrink-0" />
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 font-tech text-[11px]">
                      <div>
                        <div className="text-zinc-600">サーバー連携</div>
                        {!s.is_enabled ? (
                          <span className="text-zinc-500">OFF</span>
                        ) : !s.has_api_key ? (
                          <span className="text-zinc-500">APIキー未発行</span>
                        ) : s.online ? (
                          <span className="text-green-400 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> 接続中</span>
                        ) : (
                          <span className="text-red-400 flex items-center gap-1"><XCircle className="w-3 h-3" /> オフライン</span>
                        )}
                      </div>
                      <div>
                        <div className="text-zinc-600">アドオン</div>
                        {s.addon_version ? (
                          <span className={outdated ? 'text-amber-400' : 'text-zinc-300'}>
                            v{s.addon_version}{outdated ? '（更新あり）' : ''}
                          </span>
                        ) : (
                          <span className="text-zinc-500">未検出</span>
                        )}
                      </div>
                      <div>
                        <div className="text-zinc-600">プレイヤー</div>
                        <span className="text-zinc-300">
                          {s.online ? `${s.online_players.length}${s.max_players ? ` / ${s.max_players}` : ''}人` : '—'}
                        </span>
                      </div>
                      <div>
                        <div className="text-zinc-600">入退出ログ</div>
                        <span className={s.join_leave_log ? 'text-zinc-300' : 'text-zinc-500'}>{s.join_leave_log ? '設定済み' : '未設定'}</span>
                      </div>
                    </div>
                  </button>
                );
              })}

              {guilds.some((g) => !mcOverview?.servers.some((s) => s.guild_id === String(g.id))) && (
                <div className="pt-2">
                  <div className="font-tech text-[11px] text-zinc-500 mb-2">マイクラ連携を設定するサーバー</div>
                  <div className="flex flex-wrap gap-2">
                    {guilds
                      .filter((g) => !mcOverview?.servers.some((s) => s.guild_id === String(g.id)))
                      .map((g) => (
                        <button
                          key={g.id}
                          onClick={() => router.push(`/dashboard/${g.id}/minecraft`)}
                          className="font-tech text-xs text-emerald-300 hover:text-white bg-emerald-950/30 hover:bg-emerald-900/40 border border-emerald-900/50 rounded-lg px-3 py-1.5 transition-colors"
                        >
                          + {g.name}
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
