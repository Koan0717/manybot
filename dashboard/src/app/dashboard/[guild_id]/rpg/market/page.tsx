'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ClipboardList, Loader2, RefreshCw } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import type { BanEntry, LogEntry, StaffListingView } from '@/lib/rpg/staff';

interface MarketData {
  listings: StaffListingView[];
  market_log: LogEntry[];
  staff_log: LogEntry[];
  bans: BanEntry[];
}

const when = (iso: string) => new Date(iso).toLocaleString('ja-JP');
const STATUS: Record<string, string> = {
  active: '出品中',
  sold: '売れた',
  cancelled: '取り下げ（本人）',
  expired: '期限切れ',
  removed: '取り下げ（従業員）',
  reverted: '取り消し',
};
const MARKET_ACTION: Record<string, string> = {
  list: '出品',
  buy: '購入',
  cancel: '取り下げ（本人）',
  expire: '期限切れ',
  remove: '取り下げ（従業員）',
  revert: '取引の取り消し',
};
const STAFF_ACTION: Record<string, string> = {
  shop_save: '運営ショップの出品を保存',
  shop_delete: '運営ショップの出品をやめる',
  market_remove: '市場の出品を取り下げ',
  market_revert: '市場の取引を取り消し',
  ban: '市場の利用を止める',
  unban: '市場の利用停止を解除',
};
const detail = (d: Record<string, unknown>) =>
  Object.entries(d)
    .filter(([, v]) => v !== '' && v !== null && v !== undefined)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' / ');

const box = 'rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4';
const th = 'text-left text-[11px] font-tech text-zinc-500 pb-1 pr-3';
const td = 'text-xs text-zinc-300 py-1 pr-3 align-top';

/** RPG の市場（メンバー同士の売り買い）と、ショップ従業員・統括の操作の記録 */
export default function RpgMarketPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [data, setData] = useState<MarketData | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/guilds/${guildId}/rpg/market`, { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setData(d);
      setError('');
    } catch (e: any) {
      setError(`読み込みに失敗しました: ${e.message}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      <PageHeader
        icon={ClipboardList}
        title="RPG市場と従業員の記録"
        subtitle="メンバー同士の売り買いと、ショップ従業員・統括がしたこと"
        eyebrow="RPG System // Market"
        tone="cyan"
      />
      <div className="flex justify-end">
        <button onClick={load} className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white">
          <RefreshCw className="w-3.5 h-3.5" /> 読み直す
        </button>
      </div>
      {error && <div className="text-sm text-rose-300">{error}</div>}
      {!data ? (
        !error && <Loader2 className="w-5 h-5 animate-spin text-zinc-500 mx-auto" />
      ) : (
        <>
          <section className={box}>
            <h2 className="text-sm font-bold mb-1">従業員・統括の操作</h2>
            <p className="text-[11px] text-zinc-500 mb-2">
              従業員・統括のロールは「ショップ設定」の店員ロール・統括ロールです。運営管理者ロールの人は統括と同じことができます。
            </p>
            {data.staff_log.length ? (
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>日時</th>
                    <th className={th}>だれが</th>
                    <th className={th}>操作</th>
                    <th className={th}>内容</th>
                  </tr>
                </thead>
                <tbody>
                  {data.staff_log.map((g) => (
                    <tr key={g.id} className="border-t border-zinc-800/60">
                      <td className={td}>{when(g.created_at)}</td>
                      <td className={td}>
                        {g.actor_name ?? g.actor_id}
                        <span className="block text-[10px] text-zinc-500">
                          {g.role === 'manager' ? '統括' : '従業員'}・{g.actor_id}
                        </span>
                      </td>
                      <td className={td}>{STAFF_ACTION[g.action] ?? g.action}</td>
                      <td className={`${td} break-all`}>{detail(g.data)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-xs text-zinc-500">まだ操作はありません。</p>
            )}
          </section>

          <section className={box}>
            <h2 className="text-sm font-bold mb-2">市場の出品（新しい順）</h2>
            {data.listings.length ? (
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>#</th>
                    <th className={th}>品物</th>
                    <th className={th}>値段</th>
                    <th className={th}>状態</th>
                    <th className={th}>出品</th>
                    <th className={th}>購入</th>
                    <th className={th}>出した日時</th>
                  </tr>
                </thead>
                <tbody>
                  {data.listings.map((l) => (
                    <tr key={l.id} className="border-t border-zinc-800/60">
                      <td className={td}>{l.id}</td>
                      <td className={td}>
                        {l.item_name}
                        {l.qty > 1 ? ` ×${l.qty}` : ''}
                      </td>
                      <td className={td}>{l.price.toLocaleString('ja-JP')}</td>
                      <td className={td}>{STATUS[l.status] ?? l.status}</td>
                      <td className={td}>{l.seller_name}</td>
                      <td className={td}>{l.buyer_name ?? '—'}</td>
                      <td className={td}>{when(l.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-xs text-zinc-500">まだ出品はありません。</p>
            )}
          </section>

          <section className={box}>
            <h2 className="text-sm font-bold mb-2">市場の記録</h2>
            {data.market_log.length ? (
              <ul className="space-y-1">
                {data.market_log.map((g) => (
                  <li key={g.id} className="text-xs text-zinc-300">
                    <span className="text-zinc-500">{when(g.created_at)}</span> {MARKET_ACTION[g.action] ?? g.action}・#{g.listing_id}・
                    {g.actor_name ?? g.actor_id ?? '自動'}・{detail(g.data)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-zinc-500">まだ記録はありません。</p>
            )}
          </section>

          <section className={box}>
            <h2 className="text-sm font-bold mb-2">市場の利用停止</h2>
            {data.bans.length ? (
              <ul className="space-y-1">
                {data.bans.map((b) => (
                  <li key={b.user_id} className="text-xs text-zinc-300">
                    {b.name}（{b.user_id}）・{b.reason || '理由なし'}・{when(b.created_at)}・止めた人 {b.by_id ?? '—'}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-zinc-500">止めている人はいません。</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
