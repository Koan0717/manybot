'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Backpack, LayoutGrid, List, Loader2, Sparkles, X } from 'lucide-react';
import GearUpgradeModal from '@/components/rpg/GearUpgradeModal';
import RpgItemIcon from '@/components/RpgItemIcon';
import { memberFetch } from '@/lib/memberClient';
import { ENCHANT_DEFS, gearLevelCap, isEnchantId, resolveGearLevelState, totalGearBonus } from '@/lib/rpg/enchant';
import type { RpgOwnedItem, EquipSlot } from '@/lib/rpg/inventory';
import { RPG_ITEM_TYPES, RPG_ITEM_TYPE_LABELS, RPG_RANK_LABELS, consumableSummary, isGearType, isStackableType } from '@/lib/rpg/items';
import type { RpgProfileView } from '@/lib/rpg/server';

const gearBadgeText = (o: RpgOwnedItem) => {
  if (!isGearType(o.item.type)) return null;
  const gl = resolveGearLevelState(o);
  const stars = gl.gear_asc > 0 ? '★'.repeat(gl.gear_asc) : '';
  return `Lv.${gl.gear_lv}/${gearLevelCap(gl.gear_asc)}${stars}`;
};

const itemStatText = (o: RpgOwnedItem) => {
  const it = o.item;
  if (it.type === 'consumable' && it.effect) return consumableSummary(it.effect);
  const b = isGearType(it.type)
    ? totalGearBonus([
        {
          ...it,
          enhance_lv: o.enhance_lv ?? 0,
          enchant_id: o.enchant_id ?? null,
          gear_lv: o.gear_lv,
          gear_exp: o.gear_exp,
          gear_asc: o.gear_asc,
        },
      ])
    : { stats: it.stats, spd: it.spd ?? 0, heal_rate: 0 };
  return (
    [
      ['体', b.stats.hp],
      ['攻', b.stats.atk],
      ['魔', b.stats.mag],
      ['防', b.stats.def],
      ['速', b.spd],
    ] as [string, number][]
  )
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}${v > 0 ? '+' : ''}${v}`)
    .join(' ');
};

/**
 * RPG の「持ち物」。サーバー側の品物（武器・防具・魔装具・消耗品・素材・魔導書・称号）の
 * 一覧表示／マス目表示の切り替えと、装備する／はずす・詳細モーダル・装備レベルアップ／限界突破。
 * reloadKey が変わったら読み直す（ショップで買った・強化した・報酬を受け取ったとき）。
 */
export default function RpgItems({
  guildId,
  currencyName = '通貨',
  reloadKey,
  onProfile,
}: {
  guildId: string;
  currencyName?: string;
  reloadKey?: number;
  onProfile?: (p: RpgProfileView) => void;
}) {
  const [items, setItems] = useState<RpgOwnedItem[] | null>(null);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<RpgProfileView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [upgradeId, setUpgradeId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/inventory`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setItems(data.items);
      setProfile(data.profile);
    } catch (e: any) {
      const msg = e?.message || '通信に失敗しました';
      setError(msg);
      toast.error(`持ち物を読み込めませんでした: ${msg}`);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const equip = async (slot: EquipSlot, invId: string | null) => {
    setBusy(invId ?? `off:${slot}`);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/inventory`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot, inv_id: invId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setProfile(data.profile);
      onProfile?.(data.profile);
      setItems((list) => (list ?? []).map((o) => (o.item.type === slot ? { ...o, equipped: o.inv_id === invId } : o)));
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  /** 魔導書を使って魔法を覚える（魔導書は消える） */
  const learn = async (o: RpgOwnedItem) => {
    if (!confirm(`${o.item.name}を使って、魔法「${o.item.spell?.name ?? ''}」を覚えますか？\n（魔導書はなくなります）`)) return;
    setBusy(o.inv_id);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/learn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inv_id: o.inv_id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      toast.success(`魔法「${data.spell?.name}」を覚えました`);
      setProfile(data.profile);
      onProfile?.(data.profile);
      setItems((list) => (list ?? []).filter((x) => x.inv_id !== o.inv_id));
      setDetailId((cur) => (cur === o.inv_id ? null : cur));
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  const g = profile?.gear_bonus;
  const gSpd = profile?.gear_spd ?? 0;
  const learned = profile?.spells ?? [];
  const detail = detailId ? items?.find((o) => o.inv_id === detailId) ?? null : null;
  const detailSlot =
    detail && detail.item.type !== 'material' && detail.item.type !== 'tome' && detail.item.type !== 'consumable'
      ? (detail.item.type as EquipSlot)
      : null;

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Backpack className="w-4 h-4 text-amber-300" /> 持ち物（サーバー）
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {((g && (g.hp || g.atk || g.mag || g.def)) || gSpd) ? (
            <div className="text-[11px] text-sky-300">
              装備の上乗せ 体+{g?.hp ?? 0} 攻+{g?.atk ?? 0} 魔+{g?.mag ?? 0} 防+{g?.def ?? 0}
              {gSpd ? ` 速+${gSpd}` : ''}
            </div>
          ) : null}
          {items && items.length > 0 && (
            <div className="inline-flex rounded-lg bg-zinc-950 border border-zinc-800 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                  viewMode === 'list' ? 'bg-amber-500/20 text-amber-200' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" /> 一覧表示
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                  viewMode === 'grid' ? 'bg-amber-500/20 text-amber-200' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" /> マス目表示
              </button>
            </div>
          )}
        </div>
      </div>

      {error && !items ? (
        <div className="flex items-center justify-between gap-2 text-xs text-rose-300 py-2">
          <span>読み込めませんでした: {error}</span>
          <button type="button" onClick={load} className="shrink-0 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-bold">
            再読み込み
          </button>
        </div>
      ) : !items ? (
        <div className="flex justify-center py-4 text-zinc-500">
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <p className="text-xs text-zinc-400">まだ何も持っていません。サーバーショップ・イベント報酬・ゲームの戦闘や採集で手に入ります。</p>
      ) : viewMode === 'list' ? (
        RPG_ITEM_TYPES.map((type) => {
          const list = items.filter((o) => o.item.type === type);
          if (!list.length) return null;
          const slot = type === 'material' || type === 'tome' || type === 'consumable' ? null : (type as EquipSlot);
          return (
            <div key={type}>
              <div className="text-[11px] text-zinc-500 mb-1">{RPG_ITEM_TYPE_LABELS[type]}</div>
              <ul className="space-y-1">
                {list.map((o) => (
                  <li key={o.inv_id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: o.item.color }} />
                      <span className={`truncate ${o.item.is_active ? '' : 'text-zinc-500'}`}>{o.item.name}</span>
                      {gearBadgeText(o) && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[10px] font-bold">
                          {gearBadgeText(o)}
                        </span>
                      )}
                      {o.enhance_lv ? (
                        <span className="px-1 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px] font-bold">+{o.enhance_lv}</span>
                      ) : null}
                      {isEnchantId(o.enchant_id) && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px]">
                          {ENCHANT_DEFS[o.enchant_id].name}
                        </span>
                      )}
                      {isStackableType(type) && <span className="text-xs text-zinc-400">×{o.qty}</span>}
                      <span className="text-[11px] text-sky-300">{itemStatText(o)}</span>
                      {o.item.min_rank !== 'none' && <span className="text-[10px] text-zinc-500">{RPG_RANK_LABELS[o.item.min_rank]}以上</span>}
                      {o.equipped && slot && profile?.gear_blocked?.includes(slot) && <span className="text-[10px] text-red-300">ランク不足で無効</span>}
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {type === 'tome' && (
                        <button
                          onClick={() => learn(o)}
                          disabled={busy !== null}
                          className="shrink-0 px-2.5 py-1 rounded-lg text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-40"
                        >
                          使って覚える
                        </button>
                      )}
                      {isGearType(type) && (
                        <button
                          type="button"
                          onClick={() => setUpgradeId(o.inv_id)}
                          disabled={busy !== null}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-sky-600/25 text-sky-200 hover:bg-sky-600/40 border border-sky-500/30 disabled:opacity-40"
                        >
                          <Sparkles className="w-3 h-3" /> レベルアップ / 突破
                        </button>
                      )}
                      {slot && (
                        <button
                          onClick={() => equip(slot, o.equipped ? null : o.inv_id)}
                          disabled={busy !== null}
                          className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-bold disabled:opacity-40 ${
                            o.equipped ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30' : 'bg-zinc-800 hover:bg-zinc-700'
                          }`}
                        >
                          {o.equipped ? 'はずす' : '装備する'}
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      ) : (
        <div className="space-y-3">
          {RPG_ITEM_TYPES.map((type) => {
            const list = items.filter((o) => o.item.type === type);
            if (!list.length) return null;
            const slot = type === 'material' || type === 'tome' || type === 'consumable' ? null : (type as EquipSlot);
            return (
              <div key={type}>
                <div className="text-[11px] text-zinc-500 mb-1.5">{RPG_ITEM_TYPE_LABELS[type]}</div>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {list.map((o) => {
                    const blocked = !!(o.equipped && slot && profile?.gear_blocked?.includes(slot));
                    return (
                      <button
                        key={o.inv_id}
                        type="button"
                        onClick={() => setDetailId(o.inv_id)}
                        className={`relative flex flex-col items-center gap-1.5 p-2.5 rounded-xl border text-center transition ${
                          o.equipped
                            ? 'bg-amber-500/10 border-amber-400/60 hover:border-amber-300'
                            : 'bg-zinc-950/80 border-zinc-800 hover:border-zinc-600'
                        }`}
                      >
                        {o.equipped && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 text-[9px] font-black">
                            装備中
                          </span>
                        )}
                        {isStackableType(type) && (
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200 text-[10px] font-bold">
                            ×{o.qty}
                          </span>
                        )}
                        <RpgItemIcon item={o.item} size="md" />
                        <div className={`text-xs font-bold leading-tight line-clamp-2 ${o.item.is_active ? 'text-white' : 'text-zinc-500'}`}>
                          {o.item.name}
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          {gearBadgeText(o) && (
                            <span className="px-1 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[9px] font-bold">{gearBadgeText(o)}</span>
                          )}
                          {o.enhance_lv ? (
                            <span className="px-1 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[9px] font-bold">+{o.enhance_lv}</span>
                          ) : null}
                          {isEnchantId(o.enchant_id) && (
                            <span className="px-1 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[9px]">
                              {ENCHANT_DEFS[o.enchant_id].name}
                            </span>
                          )}
                          {blocked && <span className="text-[9px] text-red-300 font-bold">無効</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {learned.length > 0 && (
        <div className="pt-2 border-t border-zinc-800 text-xs text-zinc-300">
          <span className="text-zinc-500">覚えた魔法: </span>
          {learned.map((sp) => `${sp.name}（MP${sp.mp}）`).join('・')}
        </div>
      )}

      {/* マス目表示から開く詳細モーダル */}
      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setDetailId(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-zinc-700 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <RpgItemIcon item={detail.item} size="lg" />
                <div className="min-w-0">
                  <div className="text-[11px] text-zinc-400">{RPG_ITEM_TYPE_LABELS[detail.item.type]}</div>
                  <div className="text-base font-black text-white truncate">{detail.item.name}</div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {detail.equipped && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px] font-bold">装備中</span>
                    )}
                    {gearBadgeText(detail) && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[10px] font-bold">{gearBadgeText(detail)}</span>
                    )}
                    {detail.enhance_lv ? (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px] font-bold">+{detail.enhance_lv}</span>
                    ) : null}
                    {isEnchantId(detail.enchant_id) && (
                      <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px]">
                        {ENCHANT_DEFS[detail.enchant_id].name}
                      </span>
                    )}
                    {isStackableType(detail.item.type) && (
                      <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200 text-[10px] font-bold">所持 ×{detail.qty}</span>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailId(null)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                aria-label="閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detail.item.desc && <p className="text-xs text-zinc-300 leading-relaxed">{detail.item.desc}</p>}

            <div className="space-y-1 text-xs">
              {itemStatText(detail) && (
                <div className="text-sky-300 font-bold">{itemStatText(detail)}</div>
              )}
              {detail.item.min_rank !== 'none' && (
                <div className="text-zinc-400">必要ランク: {RPG_RANK_LABELS[detail.item.min_rank]}以上</div>
              )}
              {detail.equipped && detailSlot && profile?.gear_blocked?.includes(detailSlot) && (
                <div className="text-red-300 font-bold">※ ランク不足のため装備効果は無効です</div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDetailId(null)}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
              >
                閉じる
              </button>
              {detail.item.type === 'tome' && (
                <button
                  type="button"
                  onClick={() => learn(detail)}
                  disabled={busy !== null}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-40"
                >
                  使って覚える
                </button>
              )}
              {isGearType(detail.item.type) && (
                <button
                  type="button"
                  onClick={() => {
                    setUpgradeId(detail.inv_id);
                    setDetailId(null);
                  }}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-xl text-xs font-black bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5" /> レベルアップ / 突破
                </button>
              )}
              {detailSlot && (
                <button
                  type="button"
                  onClick={() => equip(detailSlot, detail.equipped ? null : detail.inv_id)}
                  disabled={busy !== null}
                  className={`px-4 py-2 rounded-xl text-xs font-black disabled:opacity-40 ${
                    detail.equipped ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30' : 'bg-amber-600 hover:bg-amber-500 text-white'
                  }`}
                >
                  {detail.equipped ? 'はずす' : '装備する'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {upgradeId && items && (() => {
        const gear = items.find((x) => x.inv_id === upgradeId);
        if (!gear) return null;
        return (
          <GearUpgradeModal
            guildId={guildId}
            currencyName={currencyName}
            gear={gear}
            allItems={items}
            onUpdated={(res) => {
              setItems(res.items);
              setProfile(res.profile);
              onProfile?.(res.profile);
            }}
            onClose={() => setUpgradeId(null)}
          />
        );
      })()}
    </div>
  );
}
