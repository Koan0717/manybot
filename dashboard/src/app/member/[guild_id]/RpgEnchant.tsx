'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Hammer, Loader2, Sparkles } from 'lucide-react';
import RpgItemIcon from '@/components/RpgItemIcon';
import { memberFetch } from '@/lib/memberClient';
import {
  ENCHANT_DEFS,
  ENCHANT_IDS,
  ENHANCE_TABLE,
  MAX_ENHANCE_LV,
  gearLevelCap,
  isEnchantId,
  resolveGearLevelState,
  totalGearBonus,
  type RpgEnchantId,
} from '@/lib/rpg/enchant';
import type { RpgOwnedItem } from '@/lib/rpg/inventory';
import { BASE_ITEM_DEFS, isGearType } from '@/lib/rpg/items';

const itemName = (id: string) => BASE_ITEM_DEFS.find((d) => d.id === id)?.name ?? id;

const bonusText = (b: { stats: { hp: number; atk: number; mag: number; def: number }; spd: number; heal_rate?: number }) => {
  const parts = (
    [
      ['体', b.stats.hp],
      ['攻', b.stats.atk],
      ['魔', b.stats.mag],
      ['防', b.stats.def],
      ['速', b.spd],
    ] as [string, number][]
  )
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}${v > 0 ? '+' : ''}${v}`);
  if (b.heal_rate) parts.push(`回復+${Math.round(b.heal_rate * 100)}%`);
  return parts.join(' ');
};

/** 強化工房｜エンチャント（魔法陣の中央に対象装備を配置し、刻印を選んで付与） */
export default function RpgEnchant({
  guildId,
  currencyName,
  balance,
  materialCounts,
  reloadKey,
  onChanged,
}: {
  guildId: string;
  currencyName: string;
  balance: number;
  materialCounts: Record<string, number>;
  reloadKey?: number;
  onChanged?: () => void;
}) {
  const [gears, setGears] = useState<RpgOwnedItem[] | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const [selectedEnchant, setSelectedEnchant] = useState<RpgEnchantId>('flame');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/inventory`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      const list = (Array.isArray(d.items) ? (d.items as RpgOwnedItem[]) : []).filter((o) => isGearType(o.item.type));
      setGears(list);
      setSelectedId((cur) => (list.some((x) => x.inv_id === cur) ? cur : list[0]?.inv_id ?? ''));
    } catch (e: any) {
      toast.error(`装備を読み込めませんでした: ${e?.message || '通信エラー'}`);
      setGears([]);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const target = gears?.find((g) => g.inv_id === selectedId) ?? null;

  const doEnhance = async () => {
    if (!target) return;
    const lv = target.enhance_lv ?? 0;
    const step = ENHANCE_TABLE[lv + 1];
    if (!step) return;
    setBusy('enhance');
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/enchant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'enhance', inv_id: target.inv_id }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      if (d.enhanced) toast.success(`${target.item.name} が +${d.enhance_lv} になりました！`);
      else toast(`${target.item.name} の強化は失敗しました（強化値 +${d.enhance_lv} は維持されました）`, { icon: '⚒️' });
      await load();
      onChanged?.();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  const doEnchant = async (enchantId: RpgEnchantId) => {
    if (!target) return;
    const def = ENCHANT_DEFS[enchantId];
    if (
      target.enchant_id &&
      !confirm(`現在の刻印「${isEnchantId(target.enchant_id) ? ENCHANT_DEFS[target.enchant_id].name : target.enchant_id}」を「${def.name}」で上書きしますか？`)
    )
      return;
    setBusy(`enc:${enchantId}`);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/enchant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'enchant', inv_id: target.inv_id, enchant_id: enchantId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      toast.success(`${target.item.name} に「${def.name}」を付与しました！`);
      await load();
      onChanged?.();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  if (gears === null) {
    return (
      <div className="flex justify-center py-4 text-zinc-500">
        <Loader2 className="w-4 h-4 animate-spin" />
      </div>
    );
  }

  if (gears.length === 0) {
    return <p className="text-xs text-zinc-400">強化・刻印できる装備（武器・防具・魔装具）を持っていません。</p>;
  }

  const lv = target?.enhance_lv ?? 0;
  const gl = target ? resolveGearLevelState(target) : null;
  const nextStep = lv < MAX_ENHANCE_LV ? ENHANCE_TABLE[lv + 1] : null;
  const currentBonus = target
    ? totalGearBonus([
        {
          ...target.item,
          enhance_lv: lv,
          enchant_id: target.enchant_id ?? null,
          gear_lv: target.gear_lv,
          gear_exp: target.gear_exp,
          gear_asc: target.gear_asc,
        },
      ])
    : null;
  const needMatHave = nextStep ? materialCounts[nextStep.material_id] ?? 0 : 0;
  const canEnhance = !!nextStep && balance >= nextStep.cost && needMatHave >= nextStep.material_qty;

  const encDef = ENCHANT_DEFS[selectedEnchant];
  const encHave = materialCounts[encDef.material_id] ?? 0;
  const isCurrent = target?.enchant_id === selectedEnchant;
  const canApply = !!target && balance >= encDef.cost && encHave >= encDef.material_qty && !isCurrent;

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-sky-950/30 border border-sky-500/30 px-3 py-2 text-[11px] text-sky-200">
        装備のレベルアップ（最大Lv.100）と20Lvごとの限界突破は、上の「持ち物（サーバー）」から各装備の「レベルアップ / 突破」ボタンで行えます。
      </div>
      <div className="space-y-1.5">
        <label className="block text-[11px] text-zinc-400">強化・刻印する装備を選ぶ</label>
        <select
          aria-label="強化・刻印する装備"
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="w-full bg-black/50 border border-zinc-700 rounded-lg px-2.5 py-2 text-sm text-white"
        >
          {gears.map((g) => {
            const gState = resolveGearLevelState(g);
            return (
              <option key={g.inv_id} value={g.inv_id}>
                {g.item.name} Lv.{gState.gear_lv}/{gearLevelCap(gState.gear_asc)}
                {g.enhance_lv ? ` +${g.enhance_lv}` : ''}
                {isEnchantId(g.enchant_id) ? ` [${ENCHANT_DEFS[g.enchant_id].name}]` : ''}
                {g.equipped ? '（装備中）' : ''}
              </option>
            );
          })}
        </select>
        {target && currentBonus && (
          <div className="text-[11px] text-sky-300 flex flex-wrap gap-2">
            {gl && (
              <span className="font-bold text-sky-200">
                Lv.{gl.gear_lv}/{gearLevelCap(gl.gear_asc)}
              </span>
            )}
            <span>合計補正: {bonusText(currentBonus) || 'なし'}</span>
            {isEnchantId(target.enchant_id) && <span className="text-violet-300">刻印: {ENCHANT_DEFS[target.enchant_id].name}</span>}
          </div>
        )}
      </div>

      {/* 魔法陣ステージ */}
      {target && (
        <div
          className="relative h-72 rounded-2xl border border-zinc-700/70 flex flex-col items-center justify-center overflow-hidden"
          style={{
            background: `radial-gradient(circle at center, ${encDef.color}36 0%, rgba(9,9,11,0.94) 68%)`,
          }}
        >
          <span className="absolute top-2.5 left-3 text-[10px] font-bold text-zinc-400">対象装備を魔法陣の中央に配置</span>

          <svg
            viewBox="0 0 260 260"
            fill="none"
            className="absolute w-64 h-64 pointer-events-none animate-[spin_28s_linear_infinite]"
          >
            <circle cx="130" cy="130" r="120" stroke={encDef.color} strokeOpacity="0.55" strokeWidth="1.6" />
            <circle cx="130" cy="130" r="108" stroke={encDef.color} strokeOpacity="0.35" strokeWidth="1" strokeDasharray="6 6" />
            <polygon points="130,22 224,184 36,184" stroke={encDef.color} strokeOpacity="0.48" strokeWidth="1.4" />
            <polygon points="130,238 224,76 36,76" stroke={encDef.color} strokeOpacity="0.48" strokeWidth="1.4" />
            <circle cx="130" cy="22" r="4" fill={encDef.color} />
            <circle cx="224" cy="184" r="4" fill={encDef.color} />
            <circle cx="36" cy="184" r="4" fill={encDef.color} />
            <circle cx="130" cy="238" r="4" fill={encDef.color} />
            <circle cx="224" cy="76" r="4" fill={encDef.color} />
            <circle cx="36" cy="76" r="4" fill={encDef.color} />
          </svg>

          <svg
            viewBox="0 0 200 200"
            fill="none"
            className="absolute w-48 h-48 pointer-events-none animate-[spin_20s_linear_infinite_reverse]"
          >
            <circle cx="100" cy="100" r="88" stroke={encDef.color} strokeOpacity="0.45" strokeWidth="1.2" strokeDasharray="3 8" />
            <circle cx="100" cy="100" r="64" stroke={encDef.color} strokeOpacity="0.6" strokeWidth="1.4" />
          </svg>

          <div className="relative z-10 flex flex-col items-center gap-2 text-center">
            <RpgItemIcon item={target.item} size="lg" />
            <div className="text-sm font-black text-white drop-shadow">
              {target.item.name}
              {gl ? ` Lv.${gl.gear_lv}/${gearLevelCap(gl.gear_asc)}` : ''}
              {lv > 0 ? ` +${lv}` : ''}
            </div>
            <div
              className="px-2.5 py-0.5 rounded-full bg-black/70 border text-[10px] font-bold"
              style={{ borderColor: `${encDef.color}88`, color: encDef.color }}
            >
              付与予定: {encDef.name}（{encDef.summary}）
            </div>
          </div>
        </div>
      )}

      {/* 装備強化 (+1 〜 +10) */}
      <div className="rounded-xl border border-zinc-800 bg-black/30 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
            <Hammer className="w-3.5 h-3.5" /> 旧式・装備強化（+{lv} / +{MAX_ENHANCE_LV}）
          </div>
          <span className="text-[10px] text-zinc-500">失敗しても破損・強化値ダウンなし</span>
        </div>
        {!nextStep ? (
          <p className="text-xs text-emerald-300">最大段階（+{MAX_ENHANCE_LV}）まで強化済みです。</p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 text-zinc-300">
              <div>
                次段階 <span className="font-bold text-white">+{lv + 1}</span> ・ 成功率{' '}
                <span className="font-bold text-amber-300">{nextStep.rate}%</span>
              </div>
              <div className="text-[11px] text-zinc-400">
                必要素材: {itemName(nextStep.material_id)} ×{nextStep.material_qty}（所持 {needMatHave}） ／ 費用{' '}
                {nextStep.cost.toLocaleString('ja-JP')} {currencyName}
              </div>
            </div>
            <button
              type="button"
              onClick={doEnhance}
              disabled={!canEnhance || busy !== null}
              className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-900 text-xs font-black"
            >
              {busy === 'enhance' && <Loader2 className="w-3 h-3 animate-spin" />}
              +{lv + 1} に強化する
            </button>
          </div>
        )}
      </div>

      {/* 刻印（エンチャント）選択 */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-violet-300">
            <Sparkles className="w-3.5 h-3.5" /> 付与する刻印を選ぶ
          </div>
          <span className="text-[10px] text-zinc-500">100%成功・1枠上書き</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {ENCHANT_IDS.map((eid) => {
            const def = ENCHANT_DEFS[eid];
            const have = materialCounts[def.material_id] ?? 0;
            const current = target?.enchant_id === eid;
            const active = selectedEnchant === eid;
            return (
              <button
                key={eid}
                type="button"
                onClick={() => setSelectedEnchant(eid)}
                className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition ${
                  active ? 'bg-zinc-900' : 'bg-zinc-950/80 border-zinc-800 hover:bg-zinc-900/70'
                }`}
                style={active ? { borderColor: def.color, boxShadow: `0 0 14px ${def.color}33` } : undefined}
              >
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: def.color, boxShadow: `0 0 8px ${def.color}` }}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-white">{def.name}</span>
                    {current && <span className="px-1.5 py-0.5 rounded bg-violet-500/25 text-violet-300 text-[9px] font-bold">付与中</span>}
                  </div>
                  <div className="text-[10px] text-sky-300">{def.summary}</div>
                  <div className="text-[10px] text-zinc-500">
                    {itemName(def.material_id)}×{def.material_qty}（所持{have}） ／ {def.cost.toLocaleString('ja-JP')} {currencyName}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => doEnchant(selectedEnchant)}
          disabled={!canApply || busy !== null}
          className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-black flex items-center justify-center gap-1.5 transition"
        >
          {busy === `enc:${selectedEnchant}` && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {isCurrent
            ? `${encDef.name} は付与済みです`
            : encHave < encDef.material_qty
              ? `素材が足りません（${itemName(encDef.material_id)}×${encDef.material_qty}）`
              : balance < encDef.cost
                ? '通貨が足りません'
                : `${encDef.name} を刻印する（${encDef.cost.toLocaleString('ja-JP')} ${currencyName}）`}
        </button>
      </div>
    </div>
  );
}
