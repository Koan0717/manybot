'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Loader2, Repeat, Store } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import { FACTION_DEFS, type RpgFactionState } from '@/lib/rpg/factions';
import { BASE_ITEM_DEFS, RPG_RANK_LABELS, consumableSummary, rankAtLeast, type RpgItemDef, type RpgRank } from '@/lib/rpg/items';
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
  const [group, setGroup] = useState<RpgShopGroup | 'colorless_exchange'>('equip');
  const [shopId, setShopId] = useState<RpgShopId>('arms_forge');
  const [enchantKey, setEnchantKey] = useState(0);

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

  const selectGroup = (next: RpgShopGroup | 'colorless_exchange') => {
    setGroup(next);
    if (next !== 'colorless_exchange') {
      const first = (Object.keys(SHOP_DEFS) as RpgShopId[]).find((id) => SHOP_DEFS[id].group === next);
      if (first) setShopId(first);
    }
  };

  const buy = async (l: RpgShopListing) => {
    if (!data) return;
    const pay = l.discounted_price ?? l.price;
    const discNote = l.discount_pct ? `（派閥${l.discount_pct}%割引）` : '';
    if (!confirm(`${l.item.name}を ${pay.toLocaleString('ja-JP')} ${data.currency_name}${discNote} で買いますか？`)) return;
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
      setData((cur) => {
        if (!cur) return cur;
        const nextCounts = { ...(cur.material_counts ?? {}) };
        nextCounts[l.item.id] = (nextCounts[l.item.id] ?? 0) + 1;
        return {
          ...cur,
          balance: d.balance,
          material_counts: nextCounts,
          listings: cur.listings.map((x) => (x.id === l.id && x.stock !== null ? { ...x, stock: x.stock - 1 } : x)),
        };
      });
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
  const matCounts = data?.material_counts ?? {};
  const exchanges = data?.exchanges ?? COLORLESS_EXCHANGES;

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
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
            <ul className="space-y-2">
              {filteredListings.map((l) => {
                const sold = l.stock !== null && l.stock <= 0;
                const facOk = !l.faction_only || faction === l.faction_only;
                const rankOk = rankAtLeast(data.rank, l.min_rank);
                const pay = l.discounted_price ?? l.price;
                const reason = sold
                  ? '売り切れ'
                  : !facOk
                    ? `${FACTION_DEFS[l.faction_only!].name}限定`
                    : !rankOk
                      ? `${RPG_RANK_LABELS[l.min_rank]}以上で買えます`
                      : data.balance < pay
                        ? '通貨が足りません'
                        : '';
                const stat = statSummary(l.item);
                return (
                  <li key={l.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 flex-wrap">
                        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: l.item.color }} />
                        <span className="truncate font-medium">{l.item.name}</span>
                        {stat && <span className="text-[11px] text-sky-300">{stat}</span>}
                        {l.faction_only && (
                          <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px]">
                            {FACTION_DEFS[l.faction_only].shortName}限定
                          </span>
                        )}
                        {l.discount_pct ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                            {l.discount_pct}%OFF
                          </span>
                        ) : null}
                        {l.stock !== null && !sold && <span className="text-[10px] text-zinc-500">残り{l.stock}</span>}
                      </span>
                      <span className="block text-[11px] text-zinc-500 truncate">{reason || l.item.desc}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => buy(l)}
                      disabled={!!reason || busy !== null}
                      className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-bold text-white"
                    >
                      {busy === l.id && <Loader2 className="w-3 h-3 animate-spin" />}
                      {l.discount_pct ? (
                        <span className="line-through opacity-60 text-[10px] mr-0.5">{l.price.toLocaleString('ja-JP')}</span>
                      ) : null}
                      {pay.toLocaleString('ja-JP')} {data.currency_name}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
