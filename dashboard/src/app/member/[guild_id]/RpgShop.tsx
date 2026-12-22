'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Loader2, Store } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import { RPG_RANK_LABELS, rankAtLeast, type RpgRank } from '@/lib/rpg/items';
import type { RpgShopListing } from '@/lib/rpg/shop';

/** RPG の「サーバーショップ」。運営が並べた品物を鯖内通貨で買う */
/** reloadKey が変わったら読み直す（報酬で通貨が増えたとき） */
export default function RpgShop({ guildId, reloadKey, onBought }: { guildId: string; reloadKey?: number; onBought?: () => void }) {
  const [data, setData] = useState<{ listings: RpgShopListing[]; rank: RpgRank; balance: number; currency_name: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/shop`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setData(d);
    } catch (e: any) {
      const msg = e?.message || '通信に失敗しました';
      setError(msg);
      toast.error(`ショップを読み込めませんでした: ${msg}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const buy = async (l: RpgShopListing) => {
    if (!data || !confirm(`${l.item.name}を ${l.price.toLocaleString('ja-JP')} ${data.currency_name} で買いますか？`)) return;
    setBusy(l.id);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/shop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listing_id: l.id }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      toast.success(`${l.item.name}を買いました`);
      setData((cur) =>
        cur ? { ...cur, balance: d.balance, listings: cur.listings.map((x) => (x.id === l.id && x.stock !== null ? { ...x, stock: x.stock - 1 } : x)) } : cur
      );
      onBought?.();
    } catch (e: any) {
      toast.error(e.message);
      load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Store className="w-4 h-4 text-emerald-300" /> サーバーショップ
        </div>
        {data && (
          <div className="text-xs text-zinc-400">
            所持 <span className="text-white font-bold">{data.balance.toLocaleString('ja-JP')}</span> {data.currency_name}　・　ランク{' '}
            {RPG_RANK_LABELS[data.rank]}
          </div>
        )}
      </div>
      {error && !data ? (
        <div className="flex items-center justify-between gap-2 text-xs text-rose-300 py-2">
          <span>読み込めませんでした: {error}</span>
          <button type="button" onClick={load} className="shrink-0 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold">
            再読み込み
          </button>
        </div>
      ) : !data ? (
        <div className="flex justify-center py-4 text-zinc-500">
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
      ) : data.listings.length === 0 ? (
        <p className="text-xs text-zinc-400">まだ何も並んでいません。</p>
      ) : (
        <ul className="space-y-1.5">
          {data.listings.map((l) => {
            const sold = l.stock !== null && l.stock <= 0;
            const rankOk = rankAtLeast(data.rank, l.min_rank);
            const reason = sold ? '売り切れ' : !rankOk ? `${RPG_RANK_LABELS[l.min_rank]}以上で買えます` : data.balance < l.price ? '通貨が足りません' : '';
            return (
              <li key={l.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: l.item.color }} />
                    <span className="truncate">{l.item.name}</span>
                    {l.stock !== null && !sold && <span className="text-[10px] text-zinc-500">残り{l.stock}</span>}
                  </span>
                  <span className="block text-[11px] text-zinc-500 truncate">{reason || l.item.desc}</span>
                </span>
                <button
                  onClick={() => buy(l)}
                  disabled={!!reason || busy !== null}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-bold text-white"
                >
                  {busy === l.id && <Loader2 className="w-3 h-3 animate-spin" />}
                  {l.price.toLocaleString('ja-JP')} {data.currency_name}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
