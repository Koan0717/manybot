'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Loader2, Sparkles, Star, X } from 'lucide-react';
import RpgItemIcon from '@/components/RpgItemIcon';
import { memberFetch } from '@/lib/memberClient';
import {
  GEAR_ASCENSION_SPECS,
  GEAR_EXP_MATERIALS,
  MAX_GEAR_ASC,
  gearExpToNext,
  gearLevelCap,
  gearLevelStatBonus,
  resolveGearLevelState,
  simulateGearLevelUp,
} from '@/lib/rpg/enchant';
import type { RpgOwnedItem } from '@/lib/rpg/inventory';
import { BASE_ITEM_DEFS } from '@/lib/rpg/items';
import type { RpgProfileView } from '@/lib/rpg/server';

const itemName = (id: string) => BASE_ITEM_DEFS.find((d) => d.id === id)?.name ?? id;

const formatBonus = (b: { hp: number; atk: number; mag: number; def: number }) =>
  (
    [
      ['HP', b.hp],
      ['ATK', b.atk],
      ['MAG', b.mag],
      ['DEF', b.def],
    ] as [string, number][]
  )
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k}+${v}`)
    .join(' / ');

type AnimState = {
  mode: 'levelup' | 'ascend';
  startedAt: number;
  label: string;
  sub: string;
};

/** 装備レベルアップ（最大Lv.100）・20Lvごとの限界突破モーダル（Canvas演出付き） */
export default function GearUpgradeModal({
  guildId,
  currencyName,
  gear,
  allItems,
  onUpdated,
  onClose,
}: {
  guildId: string;
  currencyName: string;
  gear: RpgOwnedItem;
  allItems: RpgOwnedItem[];
  onUpdated: (res: { profile: RpgProfileView; items: RpgOwnedItem[] }) => void;
  onClose: () => void;
}) {
  const gl = resolveGearLevelState(gear);
  const cap = gearLevelCap(gl.gear_asc);
  const atCap = gl.gear_lv >= cap;
  const canAscend = atCap && gl.gear_asc < MAX_GEAR_ASC;
  const ascSpec = canAscend ? GEAR_ASCENSION_SPECS[gl.gear_asc] : null;
  const needToNext = atCap ? 0 : gearExpToNext(gl.gear_lv);

  const [picked, setPicked] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const id of Object.keys(GEAR_EXP_MATERIALS)) init[id] = 0;
    return init;
  });
  const [busy, setBusy] = useState(false);
  const [anim, setAnim] = useState<AnimState | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const matCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const it of allItems) {
      if (it.item.type === 'material') counts[it.item.id] = (counts[it.item.id] ?? 0) + it.qty;
    }
    return counts;
  }, [allItems]);

  const totalExp = useMemo(
    () =>
      Object.entries(GEAR_EXP_MATERIALS).reduce((s, [id, spec]) => s + (picked[id] ?? 0) * spec.exp, 0),
    [picked]
  );
  const totalCost = useMemo(
    () =>
      Object.entries(GEAR_EXP_MATERIALS).reduce((s, [id, spec]) => s + (picked[id] ?? 0) * spec.cost, 0),
    [picked]
  );
  const preview = useMemo(
    () => simulateGearLevelUp(gl.gear_lv, gl.gear_exp, gl.gear_asc, totalExp),
    [gl.gear_lv, gl.gear_exp, gl.gear_asc, totalExp]
  );

  const curBonus = useMemo(() => gearLevelStatBonus(gear.item, gl.gear_lv, gl.gear_asc), [gear.item, gl.gear_lv, gl.gear_asc]);
  const nextBonus = useMemo(
    () =>
      canAscend
        ? gearLevelStatBonus(gear.item, gl.gear_lv, gl.gear_asc + 1)
        : gearLevelStatBonus(gear.item, preview.lv, gl.gear_asc),
    [canAscend, gear.item, gl.gear_lv, gl.gear_asc, preview.lv]
  );

  // Canvas アニメーション（待機中は魔法陣が緩やかに回転、強化時はオーブ吸収→フラッシュ→火花バースト）
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const sparks: { x: number; y: number; vx: number; vy: number; life: number; color: string }[] = [];
    let bursted = false;
    let prev = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(50, now - prev);
      prev = now;
      const w = cv.width;
      const h = cv.height;
      const cx = w / 2;
      const cy = h / 2;

      ctx.clearRect(0, 0, w, h);
      const isAsc = anim?.mode === 'ascend';
      const elapsed = anim ? now - anim.startedAt : 0;
      const ringCol = isAsc ? '#facc15' : '#38bdf8';

      const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, 110);
      bg.addColorStop(0, isAsc ? 'rgba(250,204,21,0.22)' : 'rgba(56,189,248,0.20)');
      bg.addColorStop(1, 'rgba(9,9,11,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // 魔法陣
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(now * (anim ? 0.004 : 0.0009));
      ctx.strokeStyle = ringCol;
      ctx.globalAlpha = anim ? 0.85 : 0.35;
      ctx.lineWidth = anim ? 2 : 1.2;
      const r = anim && elapsed < 750 ? 48 + Math.sin(elapsed / 70) * 5 : 54;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      if (anim) {
        if (elapsed < 750) {
          const p = elapsed / 750;
          for (let i = 0; i < 8; i++) {
            const a = (Math.PI * 2 * i) / 8 + p * 3.5;
            const d = (1 - p) * 90;
            ctx.fillStyle = i % 2 ? '#fde047' : '#7dd3fc';
            ctx.beginPath();
            ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 4.5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (!bursted) {
          bursted = true;
          for (let i = 0; i < 28; i++) {
            const a = (Math.PI * 2 * i) / 28 + Math.random() * 0.25;
            const spd = 0.06 + Math.random() * 0.2;
            sparks.push({
              x: cx,
              y: cy,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              life: 550 + Math.random() * 350,
              color: isAsc ? (i % 2 ? '#fde047' : '#f472b6') : i % 2 ? '#7dd3fc' : '#fde047',
            });
          }
        }

        for (let i = sparks.length - 1; i >= 0; i--) {
          const sp = sparks[i];
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          sp.vx *= 0.96;
          sp.vy *= 0.96;
          sp.life -= dt;
          if (sp.life <= 0) sparks.splice(i, 1);
          else {
            ctx.globalAlpha = Math.max(0, sp.life / 900);
            ctx.fillStyle = sp.color;
            ctx.fillRect(sp.x - 2, sp.y - 2, 4, 4);
          }
        }
        ctx.globalAlpha = 1;

        if (elapsed >= 750 && elapsed < 1050) {
          const fa = 1 - (elapsed - 750) / 300;
          ctx.fillStyle = `rgba(255,255,240,${fa * 0.65})`;
          ctx.fillRect(0, 0, w, h);
        }

        if (elapsed >= 750) {
          ctx.font = '900 18px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = isAsc ? '#fde047' : '#7dd3fc';
          ctx.fillText(anim.label, cx, cy - 2);
          ctx.font = '700 12px sans-serif';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(anim.sub, cx, cy + 18);
        }
      }

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [anim]);

  const setQty = (id: string, next: number) => {
    const max = matCounts[id] ?? 0;
    setPicked((cur) => ({ ...cur, [id]: Math.max(0, Math.min(max, next)) }));
  };

  const doLevelUp = async () => {
    const materials: Record<string, number> = {};
    for (const [id, qty] of Object.entries(picked)) if (qty > 0) materials[id] = qty;
    if (!Object.keys(materials).length) return;
    setBusy(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/enchant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'levelup', inv_id: gear.inv_id, materials }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setAnim({
        mode: 'levelup',
        startedAt: performance.now(),
        label: 'LEVEL UP!',
        sub: `Lv.${d.prev_lv} → Lv.${d.gear_lv} (+${d.added_exp} EXP)`,
      });
      setPicked(() => {
        const next: Record<string, number> = {};
        for (const id of Object.keys(GEAR_EXP_MATERIALS)) next[id] = 0;
        return next;
      });
      toast.success(`${gear.item.name} が Lv.${d.gear_lv} になりました！`);
      if (d.profile && Array.isArray(d.items)) {
        setTimeout(() => onUpdated({ profile: d.profile, items: d.items }), 120);
      }
      setTimeout(() => setAnim(null), 1650);
    } catch (e: any) {
      toast.error(e?.message || 'レベルアップに失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const doAscend = async () => {
    setBusy(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/enchant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ascend', inv_id: gear.inv_id }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setAnim({
        mode: 'ascend',
        startedAt: performance.now(),
        label: 'LIMIT BREAK!',
        sub: `上限 Lv.${d.prev_cap} → Lv.${d.cap}`,
      });
      toast.success(`${gear.item.name} を限界突破しました（上限 Lv.${d.cap}）！`);
      if (d.profile && Array.isArray(d.items)) {
        setTimeout(() => onUpdated({ profile: d.profile, items: d.items }), 120);
      }
      setTimeout(() => setAnim(null), 1750);
    } catch (e: any) {
      toast.error(e?.message || '限界突破に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const ascMaterialsOk = !!ascSpec && ascSpec.materials.every((m) => (matCounts[m.item_id] ?? 0) >= m.qty);
  const expPct = atCap ? 100 : Math.min(100, Math.round((gl.gear_exp / Math.max(1, needToNext)) * 100));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl bg-zinc-900 border border-zinc-700 p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-amber-300 font-bold flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" /> 装備レベルアップ / 限界突破
            </div>
            <div className="text-base font-black text-white truncate mt-0.5">{gear.item.name}</div>
            <div className="flex items-center gap-2 text-xs text-zinc-300 mt-0.5">
              <span className="font-bold text-sky-300">
                Lv.{gl.gear_lv} / {cap}
              </span>
              <span className="inline-flex items-center gap-0.5 text-amber-300">
                {Array.from({ length: MAX_GEAR_ASC }).map((_, i) => (
                  <Star key={i} className={`w-3 h-3 ${i < gl.gear_asc ? 'fill-amber-400 text-amber-400' : 'text-zinc-700'}`} />
                ))}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 演出ステージ */}
        <div className="relative flex items-center justify-center rounded-xl bg-zinc-950 border border-zinc-800 overflow-hidden h-[150px]">
          <canvas ref={canvasRef} width={260} height={150} className="w-[260px] h-[150px]" />
          {!anim && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <RpgItemIcon item={gear.item} size="lg" />
            </div>
          )}
        </div>

        {/* EXP バー & ステータス比較 */}
        <div className="space-y-1.5 text-xs">
          <div className="flex justify-between text-zinc-400">
            <span>EXP</span>
            <span>{atCap ? 'CAP REACHED' : `${gl.gear_exp} / ${needToNext}`}</span>
          </div>
          <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-sky-500 to-amber-400 transition-all" style={{ width: `${expPct}%` }} />
          </div>
          <div className="flex flex-wrap justify-between gap-1 text-[11px] pt-1">
            <span className="text-zinc-400">現在補正: {formatBonus(curBonus) || 'なし'}</span>
            {(totalExp > 0 || canAscend) && (
              <span className="text-emerald-300 font-bold">
                予想補正: {formatBonus(nextBonus) || 'なし'}
              </span>
            )}
          </div>
        </div>

        {/* 上限未満：経験値素材選択 */}
        {!atCap && (
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-zinc-300">経験値素材を選択</div>
            <div className="space-y-1.5">
              {Object.values(GEAR_EXP_MATERIALS).map((spec) => {
                const have = matCounts[spec.item_id] ?? 0;
                const val = picked[spec.item_id] ?? 0;
                return (
                  <div
                    key={spec.item_id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/70 border border-zinc-800 px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-white">{itemName(spec.item_id)}</div>
                      <div className="text-[10px] text-zinc-400">
                        +{spec.exp} EXP / {spec.cost} {currencyName} ・ 所持 {have}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setQty(spec.item_id, val - 1)}
                        disabled={busy || val <= 0}
                        className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 font-bold"
                      >
                        -
                      </button>
                      <span className="w-7 text-center font-bold">{val}</span>
                      <button
                        type="button"
                        onClick={() => setQty(spec.item_id, val + 1)}
                        disabled={busy || val >= have}
                        className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 font-bold"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={() => setQty(spec.item_id, have)}
                        disabled={busy || have <= 0 || val >= have}
                        className="px-1.5 h-6 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] font-bold"
                      >
                        MAX
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-xs text-zinc-300 bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2">
              <span>
                Lv.{gl.gear_lv} → <strong className="text-sky-300">Lv.{preview.lv}</strong>（+{totalExp} EXP）
              </span>
              <span className="text-amber-300 font-bold">
                費用: {totalCost.toLocaleString('ja-JP')} {currencyName}
              </span>
            </div>

            <button
              type="button"
              onClick={doLevelUp}
              disabled={busy || totalExp <= 0}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-zinc-950 font-black text-sm"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              レベルアップする
            </button>
          </div>
        )}

        {/* 20Lv 上限到達：限界突破パネル */}
        {canAscend && ascSpec && (
          <div className="space-y-2.5 rounded-xl bg-amber-950/20 border border-amber-500/40 p-3">
            <div className="text-xs font-black text-amber-300">
              限界突破（上限 Lv.{ascSpec.from_cap} → Lv.{ascSpec.to_cap}）
            </div>
            <ul className="space-y-1 text-xs">
              {ascSpec.materials.map((m) => {
                const have = matCounts[m.item_id] ?? 0;
                const ok = have >= m.qty;
                return (
                  <li key={m.item_id} className="flex justify-between">
                    <span className="text-zinc-200">{itemName(m.item_id)}</span>
                    <span className={ok ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                      {have} / {m.qty}
                    </span>
                  </li>
                );
              })}
              <li className="flex justify-between pt-1 border-t border-amber-500/20">
                <span className="text-zinc-300">費用</span>
                <span className="text-amber-300 font-bold">
                  {ascSpec.cost.toLocaleString('ja-JP')} {currencyName}
                </span>
              </li>
            </ul>
            <button
              type="button"
              onClick={doAscend}
              disabled={busy || !ascMaterialsOk}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 font-black text-sm"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4" />}
              限界突破する
            </button>
          </div>
        )}

        {atCap && !canAscend && (
          <div className="text-center text-xs font-bold text-emerald-300 py-2">
            最大レベル（Lv.{cap}）・最大限界突破に到達しています！
          </div>
        )}
      </div>
    </div>
  );
}
