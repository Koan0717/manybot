'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeft, ChevronLeft, ChevronRight, LayoutGrid, List, Loader2, Pencil, Search, ShoppingCart, Store, Trash2, Users, X } from 'lucide-react';
import RpgItemIcon from '@/components/RpgItemIcon';
import { memberFetch } from '@/lib/memberClient';
import type { RpgOwnedItem } from '@/lib/rpg/inventory';
import { RPG_ITEM_TYPE_LABELS, isStackableType } from '@/lib/rpg/items';
import type { MarketListingView, MarketOverview } from '@/lib/rpg/market';

const PAGE_SIZE = 12;
const yen = (n: number) => n.toLocaleString('ja-JP');
const dateText = (iso: string) => new Date(iso).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });

interface SellerGroup {
  seller_id: string;
  seller_name: string;
  listings: MarketListingView[];
}

/**
 * RPG の「プレイヤーショップ（市場）」。
 * 販売中のプレイヤー一覧（ID・名前検索付き）→ プレイヤーを選ぶとマス目で一覧表示＆購入モーダル。
 * 下に「自分の出品」（行表示 / マス目表示の切替＋編集・取り下げモーダル）と新規出品フォームを配置。
 */
export default function RpgMarket({
  guildId,
  currencyName,
  reloadKey,
  onChanged,
  embedded = false,
}: {
  guildId: string;
  currencyName: string;
  reloadKey?: number;
  onChanged?: () => void;
  embedded?: boolean;
}) {
  const [market, setMarket] = useState<MarketOverview | null>(null);
  const [error, setError] = useState('');
  const [items, setItems] = useState<RpgOwnedItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [invId, setInvId] = useState('');
  const [qty, setQty] = useState('1');
  const [price, setPrice] = useState('');

  const [query, setQuery] = useState('');
  const [selectedSellerId, setSelectedSellerId] = useState<string | null>(null);
  const [sellerPage, setSellerPage] = useState(0);
  const [myViewMode, setMyViewMode] = useState<'grid' | 'list'>('grid');
  const [buying, setBuying] = useState<MarketListingView | null>(null);
  const [editing, setEditing] = useState<MarketListingView | null>(null);
  const [editPrice, setEditPrice] = useState('');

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

  const sellers = useMemo<SellerGroup[]>(() => {
    if (!market) return [];
    const map = new Map<string, SellerGroup>();
    for (const l of market.listings) {
      const cur = map.get(l.seller_id);
      if (cur) cur.listings.push(l);
      else map.set(l.seller_id, { seller_id: l.seller_id, seller_name: l.seller_name, listings: [l] });
    }
    return Array.from(map.values());
  }, [market]);

  const q = query.trim().toLowerCase();
  const filteredSellers = sellers.filter((s) => !q || s.seller_name.toLowerCase().includes(q) || s.seller_id.includes(q));
  const activeSeller = selectedSellerId ? sellers.find((s) => s.seller_id === selectedSellerId) ?? null : null;

  const sellerTotalPages = activeSeller ? Math.max(1, Math.ceil(activeSeller.listings.length / PAGE_SIZE)) : 1;
  const safeSellerPage = Math.min(sellerPage, sellerTotalPages - 1);
  const pageListings = activeSeller ? activeSeller.listings.slice(safeSellerPage * PAGE_SIZE, (safeSellerPage + 1) * PAGE_SIZE) : [];

  const sellable = items.filter((it) => it.item.type !== 'title' && !it.equipped && !(it.enhance_lv && it.enhance_lv > 0) && !it.enchant_id);
  const chosen = sellable.find((it) => it.inv_id === invId);
  const submit = async () => {
    if (!chosen) return toast.error('出品する品物を選んでください');
    const qNum = Number(qty);
    const p = Number(price);
    if (!Number.isInteger(qNum) || qNum < 1 || qNum > chosen.qty) return toast.error(`数は 1〜${chosen.qty} で決めてください`);
    if (!Number.isInteger(p) || p < 1) return toast.error('値段は 1 以上の整数で決めてください');
    if (await post('new', 'market', { inv_id: chosen.inv_id, qty: qNum, price: p }, `${chosen.item.name} を出品しました`)) {
      setInvId('');
      setQty('1');
      setPrice('');
    }
  };

  const openEdit = (l: MarketListingView) => {
    setEditing(l);
    setEditPrice(String(l.price));
  };

  const containerCls = embedded ? 'space-y-4' : 'rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-4';

  return (
    <div className={containerCls}>
      {!embedded && (
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Store className="w-4 h-4 text-amber-300" /> 市場
        </div>
      )}

      {error && !market ? (
        <div className="flex items-center justify-between gap-2 text-xs text-rose-300 py-2">
          <span>読み込めませんでした: {error}</span>
          <button type="button" onClick={load} className="shrink-0 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold">
            再読み込み
          </button>
        </div>
      ) : !market ? (
        <div className="flex justify-center py-4 text-zinc-500">
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
      ) : (
        <>
          <p className="text-[11px] text-zinc-500">
            メンバー同士で品物を売り買いできます。売れると代金から手数料 {market.fee_pct}% を引いた分が入ります。出品は {market.days} 日で持ち物に戻ります。
          </p>
          {market.banned && <p className="text-xs text-rose-300">市場の利用が止められています（見ることだけできます）。</p>}

          {/* プレイヤーショップ（出品者一覧 → ショップ内マス目） */}
          <div className="space-y-3">
            {activeSeller ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSellerId(null);
                        setSellerPage(0);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> 戻る
                    </button>
                    <span className="text-sm font-black text-white">{activeSeller.seller_name} のショップ</span>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500">ID: {activeSeller.seller_id}</span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {pageListings.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setBuying(l)}
                      className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl border bg-zinc-950/80 border-zinc-700/80 hover:border-amber-400/70 hover:bg-zinc-900 text-center transition active:scale-95"
                    >
                      <RpgItemIcon item={l.item} size="md" />
                      <span className="text-xs font-bold text-white leading-tight line-clamp-2 min-h-[2rem] flex items-center">
                        {l.item.name}
                      </span>
                      <span className="text-[11px] font-bold text-amber-300">
                        {yen(l.price)} {currencyName}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        {l.qty > 1 ? `×${l.qty}・` : ''}
                        {dateText(l.expires_at)} まで
                      </span>
                    </button>
                  ))}
                </div>

                {sellerTotalPages > 1 && (
                  <div className="flex items-center justify-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setSellerPage((p) => Math.max(0, p - 1))}
                      disabled={safeSellerPage === 0}
                      className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
                    >
                      <ChevronLeft className="w-4 h-4" /> 前のページ
                    </button>
                    <span className="text-xs font-bold text-zinc-400">
                      {safeSellerPage + 1} / {sellerTotalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSellerPage((p) => Math.min(sellerTotalPages - 1, p + 1))}
                      disabled={safeSellerPage >= sellerTotalPages - 1}
                      className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
                    >
                      次のページ <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-300">
                    <Users className="w-3.5 h-3.5 text-amber-300" /> 販売中のプレイヤー
                  </div>
                  <span className="text-[11px] text-zinc-500">{filteredSellers.length} 人</span>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    aria-label="プレイヤー検索"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="プレイヤー名 または Discord ID で検索"
                    className="w-full bg-black/50 border border-zinc-700 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder:text-zinc-500"
                  />
                </div>

                {filteredSellers.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-2">いまは出品がありません。</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {filteredSellers.map((s) => (
                      <button
                        key={s.seller_id}
                        type="button"
                        onClick={() => {
                          setSelectedSellerId(s.seller_id);
                          setSellerPage(0);
                        }}
                        className="flex items-center gap-3 p-3 rounded-2xl border bg-zinc-950/80 border-zinc-700/80 hover:border-amber-400/70 hover:bg-zinc-900 text-left transition"
                      >
                        <div className="w-10 h-10 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-sm font-black text-amber-200 shrink-0">
                          {s.seller_name.slice(0, 1)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-white truncate">{s.seller_name}</div>
                          <div className="text-[10px] font-mono text-zinc-500 truncate">ID: {s.seller_id}</div>
                          <div className="text-[11px] font-bold text-amber-300 mt-0.5">出品中 {s.listings.length} 件 →</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 自分の出品（ショップ統括風に行/マス目切替＋編集・取り下げ） */}
          <div className="space-y-3 border-t border-zinc-800 pt-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-xs font-bold text-zinc-300">自分の出品（{market.mine.length} 件）</div>
              {market.mine.length > 0 && (
                <div className="inline-flex rounded-xl bg-zinc-950 border border-zinc-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setMyViewMode('list')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      myViewMode === 'list' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <List className="w-3 h-3" /> 行表示
                  </button>
                  <button
                    type="button"
                    onClick={() => setMyViewMode('grid')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      myViewMode === 'grid' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="w-3 h-3" /> マス目表示
                  </button>
                </div>
              )}
            </div>

            {market.mine.length > 0 &&
              (myViewMode === 'grid' ? (
                <div className="grid grid-cols-3 gap-2.5">
                  {market.mine.map((l) => (
                    <div
                      key={l.id}
                      className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl border bg-zinc-950/80 border-zinc-700/80 text-center"
                    >
                      <RpgItemIcon item={l.item} size="md" />
                      <span className="text-xs font-bold text-white leading-tight line-clamp-2 min-h-[2rem] flex items-center">
                        {l.item.name}
                      </span>
                      <span className="text-[11px] font-bold text-amber-300">
                        {yen(l.price)} {currencyName}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        {l.qty > 1 ? `×${l.qty}・` : ''}
                        {dateText(l.expires_at)} まで
                      </span>
                      <button
                        type="button"
                        onClick={() => openEdit(l)}
                        className="mt-0.5 w-full inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-bold text-white"
                      >
                        <Pencil className="w-3 h-3" /> 編集
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <ul className="divide-y divide-zinc-800">
                  {market.mine.map((l) => (
                    <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <RpgItemIcon item={l.item} size="sm" />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">
                            {l.item.name}
                            {l.qty > 1 && <span className="text-zinc-400"> ×{l.qty}</span>}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {RPG_ITEM_TYPE_LABELS[l.item.type]}・自分の出品・{dateText(l.expires_at)} まで
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs font-bold text-amber-300 mr-1">
                          {yen(l.price)} {currencyName}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEdit(l)}
                          disabled={!!busy}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white disabled:opacity-50"
                        >
                          <Pencil className="w-3 h-3" /> 編集
                        </button>
                        <button
                          type="button"
                          disabled={!!busy}
                          onClick={() => post(`c${l.id}`, 'market/cancel', { id: l.id }, '取り下げました（品物は持ち物に戻りました）')}
                          className="p-1.5 rounded-lg bg-zinc-800 hover:bg-rose-800 text-zinc-300 hover:text-white disabled:opacity-50"
                          title="取り下げ"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ))}
          </div>

          {/* 出品フォーム */}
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
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white disabled:opacity-50"
                >
                  {busy === 'new' ? <Loader2 className="w-4 h-4 animate-spin" /> : '出品する'}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* 購入詳細モーダル */}
      {buying && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setBuying(null)}>
          <div className="w-full max-w-sm rounded-3xl bg-zinc-900 border border-zinc-700 p-5 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="relative flex flex-col items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBuying(null)}
                className="absolute top-0 right-0 p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                aria-label="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
              <RpgItemIcon item={buying.item} size="lg" />
              <div className="text-lg font-black text-white text-center">
                {buying.item.name}
                {buying.qty > 1 ? ` ×${buying.qty}` : ''}
              </div>
              <div className="flex flex-wrap justify-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 text-[10px] font-bold">
                  {RPG_ITEM_TYPE_LABELS[buying.item.type]}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                  出品: {buying.seller_name}
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-zinc-950/80 border border-zinc-800 p-3.5 space-y-2 text-xs">
              <p className="text-zinc-300 leading-relaxed">{buying.item.desc || '説明はありません。'}</p>
              <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-zinc-800/80 text-zinc-400">
                <span>
                  価格: <strong className="text-amber-300">{yen(buying.price)} {currencyName}</strong>
                </span>
                <span>期限: {dateText(buying.expires_at)} まで</span>
              </div>
            </div>

            {!market?.banned && (
              <button
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  const ok = await post(`b${buying.id}`, 'market/buy', { id: buying.id }, `${buying.item.name} を買いました`);
                  if (ok) setBuying(null);
                }}
                className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-900 font-black text-sm flex items-center justify-center gap-2 transition"
              >
                {busy === `b${buying.id}` ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />}
                {yen(buying.price)} {currencyName} で買う
              </button>
            )}
          </div>
        </div>
      )}

      {/* 自分の出品 編集モーダル */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setEditing(null)}>
          <div className="w-full max-w-sm rounded-3xl bg-zinc-900 border border-zinc-700 p-5 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="relative flex flex-col items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="absolute top-0 right-0 p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                aria-label="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
              <RpgItemIcon item={editing.item} size="lg" />
              <div className="text-lg font-black text-white text-center">
                {editing.item.name}
                {editing.qty > 1 ? ` ×${editing.qty}` : ''}
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 text-xs text-zinc-300">
              <span>値段（{currencyName}）</span>
              <input
                aria-label={`${editing.item.name} の出品価格`}
                type="number"
                min={1}
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
                className="w-32 bg-black/50 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-sm text-white text-right"
              />
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  const p = Number(editPrice);
                  if (!Number.isInteger(p) || p < 1) return toast.error('値段は 1 以上の整数にしてください');
                  const ok = await post(`u${editing.id}`, 'market/update', { id: editing.id, price: p }, `${editing.item.name} の値段を変更しました`);
                  if (ok) setEditing(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-black text-white"
              >
                保存
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  const ok = await post(`c${editing.id}`, 'market/cancel', { id: editing.id }, '取り下げました（品物は持ち物に戻りました）');
                  if (ok) setEditing(null);
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-50 text-xs font-black text-white"
              >
                取り下げ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
