'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ChevronLeft, ChevronRight, Loader2, Minus, Plus, Repeat, ShoppingCart, Store, X } from 'lucide-react';
import RpgItemIcon from '@/components/RpgItemIcon';
import { memberFetch } from '@/lib/memberClient';
import { FACTION_DEFS, type RpgFactionState } from '@/lib/rpg/factions';
import { BASE_ITEM_DEFS, RPG_ITEM_TYPE_LABELS, RPG_RANK_LABELS, consumableSummary, rankAtLeast, type RpgItemDef, type RpgRank } from '@/lib/rpg/items';
import type { RpgShopListing } from '@/lib/rpg/shop';
import {
  COLORLESS_EXCHANGES,
  RPG_SHOP_GROUPS,
  RPG_SHOP_GROUP_LABELS,
  SHOP_DEFS,
  type ColorlessExchangeRecipe,
  type RpgShopGroup,
  type RpgShopId,
} from '@/lib/rpg/shops';
import RpgEnchant from './RpgEnchant';
import RpgMarket from './RpgMarket';

const PAGE_SIZE = 12;

const statSummary = (it: RpgItemDef) => {
  if (it.type === 'consumable' && it.effect) return consumableSummary(it.effect);
  return (
    [
      ['体', it.stats.hp],
      ['攻', it.stats.atk],
      ['魔', it.stats.mag],
      ['防', it.stats.def],
      ['速', it.spd ?? 0],
    ] as [string, number][]
  )
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}${v > 0 ? '+' : ''}${v}`)
    .join(' ');
};

const itemName = (id: string) => BASE_ITEM_DEFS.find((d) => d.id === id)?.name ?? id;

interface ShopData {
  listings: RpgShopListing[];
  rank: RpgRank;
  faction?: RpgFactionState;
  balance: number;
  currency_name: string;
  exchanges?: ColorlessExchangeRecipe[];
  material_counts?: Record<string, number>;
}

/** RPG の「サーバーショップ」（3系統9店舗＋無色の庭 専用交換所＋強化工房） */
export default function RpgShop({ guildId, reloadKey, onBought }: { guildId: string; reloadKey?: number; onBought?: () => void }) {
  const [data, setData] = useState<ShopData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [shopKind, setShopKind] = useState<'server' | 'player'>('server');
  const [group, setGroup] = useState<RpgShopGroup | 'colorless_exchange'>('equip');
  const [shopId, setShopId] = useState<RpgShopId>('arms_forge');
  const [enchantKey, setEnchantKey] = useState(0);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<RpgShopListing | null>(null);
  const [qty, setQty] = useState(1);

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

  const faction: RpgFactionState = data?.faction ?? 'none';

  useEffect(() => {
    if (group === 'colorless_exchange' && faction !== 'colorless') {
      setGroup('equip');
      setShopId('arms_forge');
    }
  }, [group, faction]);

  useEffect(() => {
    setPage(0);
  }, [group, shopId]);

  const selectGroup = (next: RpgShopGroup | 'colorless_exchange') => {
    setGroup(next);
    if (next !== 'colorless_exchange') {
      const first = (Object.keys(SHOP_DEFS) as RpgShopId[]).find((id) => SHOP_DEFS[id].group === next);
      if (first) setShopId(first);
    }
  };

  const openDetail = (l: RpgShopListing) => {
    setSelected(l);
    setQty(1);
  };

  const buy = async (l: RpgShopListing, buyQty: number) => {
    if (!data) return;
    setBusy(l.id);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/shop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listing_id: l.id, qty: buyQty }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      const boughtQty = Number(d.qty ?? buyQty);
      toast.success(boughtQty > 1 ? `${l.item.name}を ${boughtQty} 個買いました` : `${l.item.name}を買いました`);
      setData((cur) => {
        if (!cur) return cur;
        const nextCounts = { ...(cur.material_counts ?? {}) };
        nextCounts[l.item.id] = (nextCounts[l.item.id] ?? 0) + boughtQty;
        return {
          ...cur,
          balance: d.balance,
          material_counts: nextCounts,
          listings: cur.listings.map((x) => (x.id === l.id && x.stock !== null ? { ...x, stock: x.stock - boughtQty } : x)),
        };
      });
      setSelected(null);
      setEnchantKey((k) => k + 1);
      onBought?.();
    } catch (e: any) {
      toast.error(e.message);
      load();
    } finally {
      setBusy(null);
    }
  };

  const exchange = async (rec: ColorlessExchangeRecipe) => {
    if (!confirm(`素材を消費して「${rec.name}」と交換しますか？`)) return;
    setBusy(`ex:${rec.id}`);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exchange_id: rec.id }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      toast.success(`${d.item?.name ?? rec.name} を手に入れました！`);
      await load();
      setEnchantKey((k) => k + 1);
      onBought?.();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  const shopsInGroup =
    group === 'colorless_exchange' ? [] : (Object.keys(SHOP_DEFS) as RpgShopId[]).filter((id) => SHOP_DEFS[id].group === group);
  const filteredListings = data ? data.listings.filter((l) => (l.shop_id ?? 'arms_forge') === shopId) : [];
  const totalPages = Math.max(1, Math.ceil(filteredListings.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageListings = filteredListings.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const matCounts = data?.material_counts ?? {};
  const exchanges = data?.exchanges ?? COLORLESS_EXCHANGES;

  const getBuyState = (l: RpgShopListing, q: number) => {
    const sold = l.stock !== null && l.stock <= 0;
    const facOk = !l.faction_only || faction === l.faction_only;
    const rankOk = data ? rankAtLeast(data.rank, l.min_rank) : true;
    const unitPay = l.discounted_price ?? l.price;
    const totalPay = unitPay * q;
    const stockShort = l.stock !== null && l.stock < q;
    const reason = sold
      ? '売り切れ'
      : !facOk
        ? `${FACTION_DEFS[l.faction_only!].name}限定`
        : !rankOk
          ? `${RPG_RANK_LABELS[l.min_rank]}以上で買えます`
          : stockShort
            ? `在庫が足りません（残り ${l.stock} 個）`
            : data && data.balance < totalPay
              ? '通貨が足りません'
              : '';
    return { sold, facOk, rankOk, unitPay, totalPay, reason };
  };

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Store className="w-4 h-4 text-emerald-300" /> {shopKind === 'server' ? 'サーバーショップ' : 'プレイヤーショップ'}
        </div>
        {data && (
          <div className="text-xs text-zinc-400">
            所持 <span className="text-white font-bold">{data.balance.toLocaleString('ja-JP')}</span> {data.currency_name}　・　ランク{' '}
            {RPG_RANK_LABELS[data.rank]}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-950 border border-zinc-800 p-1">
        <button
          type="button"
          onClick={() => setShopKind('server')}
          className={`py-2 rounded-lg text-xs font-black transition ${
            shopKind === 'server' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
          }`}
        >
          サーバーショップ
        </button>
        <button
          type="button"
          onClick={() => setShopKind('player')}
          className={`py-2 rounded-lg text-xs font-black transition ${
            shopKind === 'player' ? 'bg-amber-500 text-zinc-900' : 'text-zinc-400 hover:text-white'
          }`}
        >
          プレイヤーショップ
        </button>
      </div>

      {shopKind === 'player' ? (
        <RpgMarket
          guildId={guildId}
          currencyName={data?.currency_name ?? 'コイン'}
          reloadKey={reloadKey}
          embedded
          onChanged={() => {
            load();
            onBought?.();
          }}
        />
      ) : error && !data ? (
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
      ) : (
        <>
          {/* 系統タブ */}
          <div className="flex flex-wrap gap-1.5">
            {RPG_SHOP_GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => selectGroup(g)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  group === g ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                }`}
              >
                {RPG_SHOP_GROUP_LABELS[g]}
              </button>
            ))}
            {faction === 'colorless' && (
              <button
                type="button"
                onClick={() => selectGroup('colorless_exchange')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  group === 'colorless_exchange' ? 'bg-zinc-200 text-zinc-900' : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700 border border-zinc-600'
                }`}
              >
                <Repeat className="w-3 h-3" /> 無色の庭 専用交換所
              </button>
            )}
          </div>

          {/* 店舗サブタブ */}
          {group !== 'colorless_exchange' && (
            <div className="flex flex-wrap gap-1.5 border-b border-zinc-800 pb-2">
              {shopsInGroup.map((sid) => (
                <button
                  key={sid}
                  type="button"
                  onClick={() => setShopId(sid)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                    shopId === sid ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40' : 'bg-black/40 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {SHOP_DEFS[sid].name}
                </button>
              ))}
            </div>
          )}

          {group === 'colorless_exchange' ? (
            <div className="space-y-2">
              <p className="text-[11px] text-zinc-400">無色の庭の派閥特典：採集・ドロップ素材を特別な品物と交換できます。</p>
              <ul className="space-y-2">
                {exchanges.map((rec) => {
                  const ok = rec.materials.every((m) => (matCounts[m.item_id] ?? 0) >= m.qty);
                  return (
                    <li key={rec.id} className="flex items-center justify-between gap-2 text-sm border-t border-zinc-800/70 pt-2 first:border-t-0 first:pt-0">
                      <span className="min-w-0">
                        <span className="font-bold text-white">{rec.name}</span>
                        {rec.cost > 0 && <span className="block text-[11px] text-amber-300">費用 {rec.cost.toLocaleString('ja-JP')} {data.currency_name}</span>}
                        <span className="block text-[11px] text-zinc-500">
                          必要: {rec.materials.map((m) => `${itemName(m.item_id)}×${m.qty}（所持${matCounts[m.item_id] ?? 0}）`).join(' + ')}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => exchange(rec)}
                        disabled={!ok || busy !== null}
                        className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-200 hover:bg-white disabled:opacity-40 text-zinc-900 text-xs font-black"
                      >
                        {busy === `ex:${rec.id}` && <Loader2 className="w-3 h-3 animate-spin" />}
                        交換する
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : shopId === 'enchant_workshop' ? (
            <RpgEnchant
              guildId={guildId}
              currencyName={data.currency_name}
              balance={data.balance}
              materialCounts={matCounts}
              reloadKey={enchantKey + (reloadKey ?? 0)}
              onChanged={() => {
                load();
                onBought?.();
              }}
            />
          ) : filteredListings.length === 0 ? (
            <p className="text-xs text-zinc-400">この店舗にはまだ何も並んでいません。</p>
          ) : (
            <div className="space-y-3">
              {/* マス目表示（3列×最大4行＝12件/ページ） */}
              <div className="grid grid-cols-3 gap-2.5">
                {pageListings.map((l) => {
                  const st = getBuyState(l, 1);
                  const unavailable = st.sold || !st.facOk || !st.rankOk;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => openDetail(l)}
                      className={`group relative flex flex-col items-center gap-1.5 p-2.5 rounded-2xl border text-center transition active:scale-95 ${
                        unavailable
                          ? 'bg-zinc-950/60 border-zinc-800 opacity-55'
                          : 'bg-zinc-950/80 border-zinc-700/80 hover:border-emerald-500/70 hover:bg-zinc-900'
                      }`}
                    >
                      {l.discount_pct ? (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300 text-[9px] font-black">
                          -{l.discount_pct}%
                        </span>
                      ) : l.faction_only ? (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-violet-500/25 text-violet-300 text-[9px] font-bold">
                          {FACTION_DEFS[l.faction_only].shortName}
                        </span>
                      ) : null}
                      <RpgItemIcon item={l.item} size="md" />
                      <span className="text-xs font-bold text-white leading-tight line-clamp-2 min-h-[2rem] flex items-center">
                        {l.item.name}
                      </span>
                      <span className="text-[11px] font-bold text-emerald-300">
                        {st.sold ? '売り切れ' : `${st.unitPay.toLocaleString('ja-JP')} ${data.currency_name}`}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 前のページ / 次のページ */}
              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={safePage === 0}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
                  >
                    <ChevronLeft className="w-4 h-4" /> 前のページ
                  </button>
                  <span className="text-xs font-bold text-zinc-400">
                    {safePage + 1} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    disabled={safePage >= totalPages - 1}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-bold text-white border border-zinc-700"
                  >
                    次のページ <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* アイテム詳細・購入モーダル */}
      {selected && data && (() => {
        const st = getBuyState(selected, qty);
        const stat = statSummary(selected.item);
        const maxQty = selected.stock === null ? 99 : Math.max(1, Math.min(99, selected.stock));
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setSelected(null)}>
            <div
              className="w-full max-w-sm rounded-3xl bg-zinc-900 border border-zinc-700 p-5 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* 上部: アイコン */}
              <div className="relative flex flex-col items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="absolute top-0 right-0 p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                  aria-label="閉じる"
                >
                  <X className="w-5 h-5" />
                </button>
                <RpgItemIcon item={selected.item} size="lg" />
                <div className="text-lg font-black text-white text-center">{selected.item.name}</div>
                <div className="flex flex-wrap justify-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 text-[10px] font-bold">
                    {RPG_ITEM_TYPE_LABELS[selected.item.type]}
                  </span>
                  {selected.shop_id && SHOP_DEFS[selected.shop_id] && (
                    <span className="px-2 py-0.5 rounded-full bg-cyan-950/80 text-cyan-300 text-[10px] font-bold">
                      {SHOP_DEFS[selected.shop_id].name}
                    </span>
                  )}
                  {selected.faction_only && (
                    <span className="px-2 py-0.5 rounded-full bg-violet-500/25 text-violet-300 text-[10px] font-bold">
                      {FACTION_DEFS[selected.faction_only].name}限定
                    </span>
                  )}
                  {selected.discount_pct ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-300 text-[10px] font-bold">
                      派閥{selected.discount_pct}%OFF
                    </span>
                  ) : null}
                </div>
              </div>

              {/* 中部: 説明・内容 */}
              <div className="rounded-2xl bg-zinc-950/80 border border-zinc-800 p-3.5 space-y-2 text-xs">
                {stat && <div className="font-bold text-sky-300">{stat}</div>}
                <p className="text-zinc-300 leading-relaxed">{selected.item.desc || '説明はありません。'}</p>
                <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-zinc-800/80 text-zinc-400">
                  <span>
                    価格:{' '}
                    {selected.discount_pct ? (
                      <span className="line-through opacity-60 mr-1">{selected.price.toLocaleString('ja-JP')}</span>
                    ) : null}
                    <strong className="text-emerald-300">{st.unitPay.toLocaleString('ja-JP')} {data.currency_name}</strong>
                  </span>
                  <span>在庫: {selected.stock === null ? '無制限' : `残り ${selected.stock}`}</span>
                </div>
                {selected.min_rank !== 'none' && (
                  <div className="text-amber-300 font-bold">条件: {RPG_RANK_LABELS[selected.min_rank]}以上</div>
                )}
              </div>

              {/* 下部: 個数選択・購入ボタン */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between rounded-2xl bg-zinc-950/80 border border-zinc-800 px-3 py-2">
                  <span className="text-xs font-bold text-zinc-400">個数</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      disabled={qty <= 1 || st.sold}
                      className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 flex items-center justify-center text-white"
                      aria-label="減らす"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-8 text-center text-sm font-black text-white">{qty}</span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
                      disabled={qty >= maxQty || st.sold}
                      className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 flex items-center justify-center text-white"
                      aria-label="増やす"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {st.reason && <p className="text-center text-xs font-bold text-rose-300">{st.reason}</p>}

                <button
                  type="button"
                  onClick={() => buy(selected, qty)}
                  disabled={!!st.reason || busy !== null}
                  className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-black text-sm flex items-center justify-center gap-2 transition"
                >
                  {busy === selected.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />}
                  合計 {st.totalPay.toLocaleString('ja-JP')} {data.currency_name} で購入
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
