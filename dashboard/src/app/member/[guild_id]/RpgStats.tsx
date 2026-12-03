'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Loader2, Minus, Plus, Save, Zap } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import type { RpgSettings } from '@/lib/rpg/shared';
import type { RpgProfileView } from '@/lib/rpg/server';
import { RPG_STAT_KEYS, RPG_STAT_LABELS, allocTotal, planAllocChange, type RpgAlloc } from '@/lib/rpg/stats';

/**
 * RPG の「能力ポイント」。VC（通話）のレベルが上がるともらえるポイントを、体力・攻撃力・魔力・防御力に振り分ける。
 * 足すだけなら無料。どれかを減らすと「振り直し」になり、鯖内通貨がかかる。
 */
export default function RpgStats({
  guildId,
  settings,
  currencyName,
  profile,
  onChange,
}: {
  guildId: string;
  settings: RpgSettings;
  currencyName: string;
  profile: RpgProfileView;
  onChange?: (p: RpgProfileView) => void;
}) {
  const [saved, setSaved] = useState(profile);
  const [draft, setDraft] = useState<RpgAlloc>(profile.alloc);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSaved(profile);
    setDraft(profile.alloc);
  }, [profile]);

  const left = saved.available - allocTotal(draft);
  const plan = planAllocChange(saved.alloc, draft, saved.available, settings.realloc_cost);
  const dirty = RPG_STAT_KEYS.some((k) => draft[k] !== saved.alloc[k]);
  const gain = settings.stat_gain;

  const step = (k: keyof RpgAlloc, d: number) => setDraft((a) => ({ ...a, [k]: Math.max(0, a[k] + d) }));

  const save = async () => {
    if (!plan.ok) return;
    if (plan.cost > 0 && !confirm(`振り直しには ${plan.cost.toLocaleString('ja-JP')} ${currencyName} かかります。よろしいですか？`)) return;
    setSaving(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/stats`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alloc: draft }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setSaved(data.profile);
      setDraft(data.profile.alloc);
      onChange?.(data.profile);
      toast.success(data.cost > 0 ? `振り直しました（${Number(data.cost).toLocaleString('ja-JP')} ${currencyName}）` : '能力ポイントを振り分けました');
    } catch (e: any) {
      toast.error(`保存できませんでした: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Zap className="w-4 h-4 text-sky-300" /> 能力ポイント
        </div>
        <div className="text-xs text-zinc-400">
          VC Lv {saved.vc_level}　・　残り <span className={left < 0 ? 'text-red-400 font-bold' : 'text-sky-300 font-bold'}>{left}</span> / {saved.available} pt
        </div>
      </div>
      {saved.reset_notice && (
        <div className="text-xs rounded-lg bg-amber-950/50 border border-amber-800/60 text-amber-200 p-2">
          VCレベルが変わったため、能力ポイントを白紙に戻しました。もう一度振り分けてください。
        </div>
      )}
      {saved.available === 0 ? (
        <p className="text-xs text-zinc-400">VC（通話）でレベルを上げると、1レベルごとに {settings.points_per_level} ポイントもらえます。</p>
      ) : (
        <ul className="space-y-1.5">
          {RPG_STAT_KEYS.map((k) => (
            <li key={k} className="flex items-center justify-between gap-2 text-sm">
              <span>
                {RPG_STAT_LABELS[k]}
                <span className="ml-2 text-[11px] text-zinc-500">1pt で +{gain[k]}</span>
              </span>
              <span className="flex items-center gap-2">
                <button
                  onClick={() => step(k, -1)}
                  disabled={draft[k] <= 0}
                  className="w-7 h-7 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 grid place-items-center"
                  aria-label={`${RPG_STAT_LABELS[k]}を減らす`}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-20 text-center tabular-nums">
                  {draft[k]} pt <span className="text-[11px] text-sky-300">+{draft[k] * gain[k]}</span>
                </span>
                <button
                  onClick={() => step(k, 1)}
                  disabled={left <= 0}
                  className="w-7 h-7 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 grid place-items-center"
                  aria-label={`${RPG_STAT_LABELS[k]}を増やす`}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {dirty && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-zinc-400">
            {plan.ok
              ? plan.cost > 0
                ? `減らした項目があるため、振り直しに ${plan.cost.toLocaleString('ja-JP')} ${currencyName} かかります`
                : '足すだけなので無料です'
              : plan.error}
          </span>
          <span className="flex gap-2">
            <button onClick={() => setDraft(saved.alloc)} className="px-3 py-1.5 rounded-lg text-xs text-zinc-300 hover:text-white">
              元に戻す
            </button>
            <button
              onClick={save}
              disabled={!plan.ok || saving}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-bold text-white"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} 保存
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
