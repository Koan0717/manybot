'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Backpack, Loader2 } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import { ENCHANT_DEFS, isEnchantId, totalGearBonus } from '@/lib/rpg/enchant';
import type { RpgOwnedItem, EquipSlot } from '@/lib/rpg/inventory';
import { RPG_ITEM_TYPES, RPG_ITEM_TYPE_LABELS, RPG_RANK_LABELS, consumableSummary, isGearType, isStackableType } from '@/lib/rpg/items';
import type { RpgProfileView } from '@/lib/rpg/server';

const itemStatText = (o: RpgOwnedItem) => {
  const it = o.item;
  if (it.type === 'consumable' && it.effect) return consumableSummary(it.effect);
  const b = isGearType(it.type)
    ? totalGearBonus([{ ...it, enhance_lv: o.enhance_lv ?? 0, enchant_id: o.enchant_id ?? null }])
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
 * RPG の「持ち物」。サーバー側の品物（武器・防具・魔装具・消耗品・素材・魔導書・称号）の一覧と、装備する／はずす。
 * reloadKey が変わったら読み直す（ショップで買った・強化した・報酬を受け取ったとき）。
 */
export default function RpgItems({ guildId, reloadKey, onProfile }: { guildId: string; reloadKey?: number; onProfile?: (p: RpgProfileView) => void }) {
  const [items, setItems] = useState<RpgOwnedItem[] | null>(null);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<RpgProfileView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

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
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  const g = profile?.gear_bonus;
  const gSpd = profile?.gear_spd ?? 0;
  const learned = profile?.spells ?? [];
  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Backpack className="w-4 h-4 text-amber-300" /> 持ち物（サーバー）
        </div>
        {(g && (g.hp || g.atk || g.mag || g.def)) || gSpd ? (
          <div className="text-[11px] text-sky-300">
            装備の上乗せ 体+{g?.hp ?? 0} 攻+{g?.atk ?? 0} 魔+{g?.mag ?? 0} 防+{g?.def ?? 0}
            {gSpd ? ` 速+${gSpd}` : ''}
          </div>
        ) : null}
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
      ) : (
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
                    {type === 'tome' && (
                      <button
                        onClick={() => learn(o)}
                        disabled={busy !== null}
                        className="shrink-0 px-2.5 py-1 rounded-lg text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-40"
                      >
                        使って覚える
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
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      )}
      {learned.length > 0 && (
        <div className="pt-2 border-t border-zinc-800 text-xs text-zinc-300">
          <span className="text-zinc-500">覚えた魔法: </span>
          {learned.map((sp) => `${sp.name}（MP${sp.mp}）`).join('・')}
        </div>
      )}
    </div>
  );
}
