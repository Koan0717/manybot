'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Loader2, Store } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import type { RpgOwnedItem } from '@/lib/rpg/inventory';
import { RPG_ITEM_TYPE_LABELS, isStackableType } from '@/lib/rpg/items';
import type { MarketListingView, MarketOverview } from '@/lib/rpg/market';

const yen = (n: number) => n.toLocaleString('ja-JP');
const dateText = (iso: string) => new Date(iso).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });

/**
 * RPG の「市場」。メンバー同士で持ち物を売り買いする（値段は文字入力なのでゲームの中ではなくここで）。
 * 出品した品物は売れるか取り下げるか期限が来るまで預かり。onChanged は持ち物や残高が変わったとき。
 */
export default function RpgMarket({
  guildId,
  currencyName,
  reloadKey,
  onChanged,
}: {
  guildId: string;
  currencyName: string;
  reloadKey?: number;
  onChanged?: () => void;
}) {
  const [market, setMarket] = useState<MarketOverview | null>(null);
  const [error, setError] = useState('');
  const [items, setItems] = useState<RpgOwnedItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [invId, setInvId] = useState('');
  const [qty, setQty] = useState('1');
  const [price, setPrice] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [m, inv] = await Promise.all([memberFetch(`/api/member/guilds/${guildId}/rpg/market`), memberFetch(`/api/member/guilds/${guildId}/rpg/inventory`)]);
      const md = await m.json().catch(() => ({}));
      if (!m.ok) throw new Error(md.error || `HTTP ${m.status}`);
      const id = await inv.json().catch(() => ({}));
      setMarket({
        listings: Array.isArray(md.listings) ? md.listings : [],
        mine: Array.isArray(md.mine) ? md.mine : [],
        banned: md.banned === true,
        fee_pct: Number(md.fee_pct) || 0,
        days: Number(md.days) || 0,
      });
      setItems(inv.ok && Array.isArray(id.items) ? id.items : []);
    } catch (e: any) {
      const msg = e?.message || '通信に失敗しました';
      setError(msg);
      toast.error(`市場を読み込めませんでした: ${msg}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const post = async (key: string, path: string, body: unknown, done: string) => {
    setBusy(key);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      toast.success(done);
      onChanged?.();
      await load();
      return true;
    } catch (e: any) {
      toast.error(e.message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const sellable = items.filter((it) => it.item.type !== 'title' && !it.equipped && !(it.enhance_lv && it.enhance_lv > 0) && !it.enchant_id);
  const chosen = sellable.find((it) => it.inv_id === invId);
  const submit = async () => {
    if (!chosen) return toast.error('出品する品物を選んでください');
    const q = Number(qty);
    const p = Number(price);
    if (!Number.isInteger(q) || q < 1 || q > chosen.qty) return toast.error(`数は 1〜${chosen.qty} で決めてください`);
    if (!Number.isInteger(p) || p < 1) return toast.error('値段は 1 以上の整数で決めてください');
    if (await post('new', 'market', { inv_id: chosen.inv_id, qty: q, price: p }, `${chosen.item.name} を出品しました`)) {
      setInvId('');
      setQty('1');
      setPrice('');
    }
  };

  const row = (l: MarketListingView, mine: boolean) => (
    <li key={l.id} className="flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0">
        <span className="font-bold text-white">{l.item.name}</span>
        {l.qty > 1 && <span className="text-zinc-400"> ×{l.qty}</span>}
        <span className="block text-[11px] text-zinc-500">
          {RPG_ITEM_TYPE_LABELS[l.item.type]}・{mine ? '自分の出品' : `出品: ${l.seller_name}`}・{dateText(l.expires_at)} まで
        </span>
      </span>
      <span className="flex items-center gap-2 whitespace-nowrap">
        <span className="font-bold text-amber-300">
          {yen(l.price)} {currencyName}
        </span>
        {mine ? (
          <button
            disabled={!!busy}
            onClick={() => post(`c${l.id}`, 'market/cancel', { id: l.id }, '取り下げました（品物は持ち物に戻りました）')}
            className="px-2 py-1 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-xs disabled:opacity-50"
          >
            {busy === `c${l.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : '取り下げ'}
          </button>
        ) : (
          !market?.banned && (
            <button
              disabled={!!busy}
              onClick={() => post(`b${l.id}`, 'market/buy', { id: l.id }, `${l.item.name} を買いました`)}
              className="px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-900 text-xs font-bold disabled:opacity-50"
            >
              {busy === `b${l.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : '買う'}
            </button>
          )
        )}
      </span>
    </li>
  );

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center gap-1.5 text-sm font-bold">
        <Store className="w-4 h-4 text-amber-300" /> 市場
      </div>
      {error && !market ? (
        <div className="flex items-center justify-between gap-2 text-xs text-rose-300 py-2">
          <span>読み込めませんでした: {error}</span>
          <button type="button" onClick={load} className="shrink-0 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold">
            再読み込み
          </button>
        </div>
      ) : !market ? (
        <Loader2 className="w-4 h-4 animate-spin text-zinc-500" />
      ) : (
        <>
          <p className="text-[11px] text-zinc-500">
            メンバー同士で品物を売り買いできます。売れると代金から手数料 {market.fee_pct}% を引いた分が入ります。出品は {market.days} 日で持ち物に戻ります。
          </p>
          {market.banned && <p className="text-xs text-rose-300">市場の利用が止められています（見ることだけできます）。</p>}
          {market.listings.length ? (
            <ul className="space-y-2">{market.listings.map((l) => row(l, false))}</ul>
          ) : (
            <p className="text-xs text-zinc-500">いまは出品がありません。</p>
          )}
          {market.mine.length > 0 && (
            <div className="space-y-2 border-t border-zinc-800 pt-3">
              <div className="text-xs text-zinc-400">自分の出品</div>
              <ul className="space-y-2">{market.mine.map((l) => row(l, true))}</ul>
            </div>
          )}
          {!market.banned && (
            <div className="space-y-2 border-t border-zinc-800 pt-3">
              <div className="text-xs text-zinc-400">出品する（称号・装備中・強化や刻印済みの品物は出せません）</div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="出品する品物"
                  value={invId}
                  onChange={(e) => {
                    setInvId(e.target.value);
                    setQty('1');
                  }}
                  className="bg-black/50 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white"
                >
                  <option value="">品物を選ぶ</option>
                  {sellable.map((it) => (
                    <option key={it.inv_id} value={it.inv_id}>
                      {it.item.name}
                      {it.qty > 1 ? ` ×${it.qty}` : ''}
                    </option>
                  ))}
                </select>
                {chosen && isStackableType(chosen.item.type) && chosen.qty > 1 && (
                  <input
                    aria-label="数"
                    type="number"
                    min={1}
                    max={chosen.qty}
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="w-16 bg-black/50 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white"
                  />
                )}
                <input
                  aria-label="値段"
                  type="number"
                  min={1}
                  placeholder="値段"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-28 bg-black/50 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white"
                />
                <button
                  disabled={!!busy}
                  onClick={submit}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-bold disabled:opacity-50"
                >
                  {busy === 'new' ? <Loader2 className="w-4 h-4 animate-spin" /> : '出品する'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
