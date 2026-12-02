import {
  Server,
  Puzzle,
  ScrollText,
  Coins,
  Users,
  LogIn,
  LogOut,
} from 'lucide-react';
import { ago, type Level, type McData, StatusCard } from './settingsShared';

/** 接続状況: 4つの状態カード・オンラインのプレイヤー・直近の参加と退出 */
export default function StatusView({
  data,
  channels,
}: {
  data: McData | null;
  channels: { id: string; name: string }[];
}) {
  const st = data?.status;
  const online = !!st?.online;
  const addonOutdated = !!st?.addon_version && st.addon_version !== data?.latest_addon_version;
  const info = st?.addon_info ?? {};

  const serverCard: { level: Level; value: string; detail: string } = !data?.has_api_key
    ? { level: 'off', value: '未設定', detail: 'APIキーを発行してBDSに設定してください' }
    : !st?.last_heartbeat_at
      ? { level: 'warn', value: '未接続', detail: 'まだアドオンから通信がありません' }
      : online
        ? { level: 'ok', value: '接続中', detail: `${st.server_name || 'Minecraft'} ・ 最終通信 ${ago(st.last_heartbeat_at)}` }
        : { level: 'error', value: 'オフライン', detail: `最終通信 ${ago(st.last_heartbeat_at)}` };

  const addonCard: { level: Level; value: string; detail: string } = !st?.addon_version
    ? { level: 'off', value: '未検出', detail: `最新版 v${data?.latest_addon_version}` }
    : addonOutdated
      ? { level: 'warn', value: `v${st.addon_version}（更新あり）`, detail: `最新版 v${data?.latest_addon_version}` }
      : {
          level: online ? 'ok' : 'warn',
          value: `v${st.addon_version}（最新）`,
          detail: [
            info.server_net !== undefined && `server-net: ${info.server_net ? 'OK' : 'NG'}`,
            info.server_admin !== undefined && `secrets: ${info.server_admin ? 'OK' : '未使用'}`,
            info.script_api && `@minecraft/server ${info.script_api}`,
          ]
            .filter(Boolean)
            .join(' ・ '),
        };

  const logCard: { level: Level; value: string; detail: string } = data?.settings?.join_leave_channel_id
    ? {
        level: 'ok',
        value: '送信先 設定済み',
        detail: `#${channels.find((c) => c.id === data.settings!.join_leave_channel_id)?.name ?? data.settings.join_leave_channel_id}・最終イベント ${ago(st?.last_event_at ?? null)}`,
      }
    : { level: 'off', value: '未設定', detail: '下の設定で入退出ログのチャンネルを選んでください' };

  const currencyCard: { level: Level; value: string; detail: string } =
    data?.settings?.is_enabled === false
      ? { level: 'off', value: '連携OFF', detail: '' }
      : {
          level: (data?.links.length ?? 0) > 0 ? 'ok' : 'warn',
          value: `${data?.currency_name ?? 'コイン'} を共有中`,
          detail: `連携済みプレイヤー ${data?.links.length ?? 0}人`,
        };

  return (
    <>
      {/* 接続状況 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatusCard icon={Server} title="サーバー連携" {...serverCard} />
        <StatusCard icon={Puzzle} title="アドオン" {...addonCard} />
        <StatusCard icon={ScrollText} title="入退出ログ" {...logCard} />
        <StatusCard icon={Coins} title="通貨連携" {...currencyCard} />
      </div>

      {/* オンラインのプレイヤー */}
      <div className="mecha-clip bg-neutral-900/80 border border-zinc-800/80 p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-zinc-200 mb-3">
          <Users className="w-4 h-4 text-cyan-400" />
          オンラインのプレイヤー
          <span className="font-tech text-xs text-zinc-500 font-normal">
            {online ? `${st?.online_players.length ?? 0}${st?.max_players ? ` / ${st.max_players}` : ''}人` : 'サーバーがオフラインです'}
          </span>
        </div>
        {online && st && st.online_players.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {st.online_players.map((p) => {
              const linked = data?.links.find((l) => l.mc_name.toLowerCase() === p.toLowerCase());
              return (
                <span key={p} className="font-tech text-xs bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-200">
                  {p}
                  {linked && <span className="text-cyan-400 ml-1">（{linked.display_name ?? linked.user_id}）</span>}
                </span>
              );
            })}
          </div>
        ) : (
          <div className="font-tech text-xs text-zinc-500">{online ? '誰もいません' : '—'}</div>
        )}
      </div>

      <div className="mecha-clip bg-neutral-900/80 border border-zinc-800/80 p-6">
          <div className="text-sm font-bold text-zinc-200 mb-3">直近の参加・退出</div>
          {data && data.events.length > 0 ? (
            <div className="space-y-1.5">
              {data.events.map((e) => (
                <div key={e.id} className="flex items-center gap-2 text-xs">
                  {e.kind === 'join' ? <LogIn className="w-3.5 h-3.5 text-green-400" /> : <LogOut className="w-3.5 h-3.5 text-red-400" />}
                  <span className="text-zinc-200 truncate flex-1">{e.mc_name}</span>
                  <span className="font-tech text-zinc-500">{new Date(e.created_at).toLocaleString('ja-JP')}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="font-tech text-xs text-zinc-500">記録はまだありません</div>
          )}
        </div>
    </>
  );
}
