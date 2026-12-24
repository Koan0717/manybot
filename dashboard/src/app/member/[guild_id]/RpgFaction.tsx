'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Shield } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import { clearRpgInfoCache } from '@/lib/rpg/clientCache';
import {
  DARK_STYLE_LABELS,
  DARK_STYLES,
  FACTION_DEFS,
  isRpgFaction,
  sanitizeDarkStyle,
  type DarkStyle,
  type RpgFaction,
  type RpgFactionState,
} from '@/lib/rpg/factions';
import type { RpgProfileView } from '@/lib/rpg/server';

const PHASE_BADGE: Record<1 | 2 | 3, { label: string; cls: string }> = {
  1: { label: '発動中', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  2: { label: '発動中', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  3: { label: '発動中', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
};

/**
 * RPG の「派閥」カード。サーバーのロールと役職ランクから自動で決まり、
 * 複数ロール時は切替、闇の派閥では戦闘スタイルの切替ができる。
 */
export default function RpgFactionCard({
  guildId,
  profile,
  onChange,
}: {
  guildId: string;
  profile: Partial<Pick<RpgProfileView, 'faction' | 'faction_options' | 'dark_style'>>;
  onChange?: (p: RpgProfileView) => void;
}) {
  const safeFaction: RpgFactionState = isRpgFaction(profile?.faction) ? profile.faction : 'none';
  const safeOptions: RpgFaction[] = Array.isArray(profile?.faction_options)
    ? profile.faction_options.filter((x): x is RpgFaction => isRpgFaction(x))
    : [];
  const safeStyle: DarkStyle = sanitizeDarkStyle(profile?.dark_style);

  const [faction, setFaction] = useState<RpgFactionState>(safeFaction);
  const [darkStyle, setDarkStyle] = useState<DarkStyle>(safeStyle);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setFaction(safeFaction);
    setDarkStyle(safeStyle);
  }, [safeFaction, safeStyle]);

  const save = async (payload: { faction?: RpgFaction; dark_style?: DarkStyle }, msg: string) => {
    setBusy(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/faction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      clearRpgInfoCache(guildId);
      if (payload.faction) setFaction(payload.faction);
      if (payload.dark_style) setDarkStyle(payload.dark_style);
      if (d.profile) onChange?.(d.profile);
      toast.success(msg);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const def = faction !== 'none' ? FACTION_DEFS[faction] : null;

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Shield className="w-4 h-4 text-amber-300" /> 派閥
        </div>
        {safeOptions.length > 1 ? (
          <select
            aria-label="派閥を選ぶ"
            value={faction}
            disabled={busy}
            onChange={(e) => {
              const next = e.target.value as RpgFaction;
              if (isRpgFaction(next)) save({ faction: next }, `派閥を「${FACTION_DEFS[next].name}」にしました`);
            }}
            className="bg-black/50 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white"
          >
            {safeOptions.map((f) => (
              <option key={f} value={f}>
                {FACTION_DEFS[f].name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm font-bold" style={{ color: def?.color ?? '#d4d4d8' }}>
            {def ? def.name : '未所属（学生）'}
          </span>
        )}
      </div>

      {!def ? (
        <p className="text-xs text-zinc-400">現在は未所属（学生）です。卒業後、派閥ロールが付与されると反映されます。</p>
      ) : (
        <div className="space-y-2.5 text-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-zinc-300">
              <span className="text-zinc-500 shrink-0">象徴：</span>
              {def.symbol ? (
                <span>{def.symbol}</span>
              ) : (
                <span className="px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-800 text-zinc-400 text-[10px]">準備中</span>
              )}
            </div>
            <div className="flex items-center gap-2 text-zinc-300">
              <span className="text-zinc-500 shrink-0">基本能力：</span>
              {def.roleLabel ? (
                <span>{def.roleLabel}</span>
              ) : (
                <span className="px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-800 text-zinc-400 text-[10px]">準備中</span>
              )}
            </div>
            {(def.passiveSummary || def.skill) && (
              <div className="text-emerald-300/90 pt-0.5">
                <span className="text-zinc-500">第1弾効果：</span>
                {[def.passiveSummary, def.skill ? `固有技「${def.skill.name}」(MP ${def.skill.mp})` : null].filter(Boolean).join(' ／ ')}
              </div>
            )}
          </div>

          {faction === 'dark' && (
            <div className="space-y-1.5 pt-1 border-t border-zinc-800">
              <div className="text-zinc-400">戦闘スタイル</div>
              <div className="grid grid-cols-3 gap-2">
                {DARK_STYLES.map((st) => {
                  const active = darkStyle === st;
                  const meta = DARK_STYLE_LABELS[st];
                  return (
                    <button
                      key={st}
                      type="button"
                      disabled={busy}
                      onClick={() => save({ dark_style: st }, `戦闘スタイルを「${meta.label}」にしました`)}
                      className={`px-2 py-2 rounded-lg border text-left transition ${
                        active
                          ? 'bg-purple-500/20 border-purple-400 text-white'
                          : 'bg-black/40 border-zinc-700 text-zinc-300 hover:border-zinc-500'
                      }`}
                    >
                      <div className="font-bold text-xs">{meta.label}</div>
                      <div className="text-[10px] text-zinc-400">{meta.summary}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {def.perks && def.perks.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-zinc-800">
              <div className="text-zinc-400">特徴・特典</div>
              <ul className="space-y-1">
                {def.perks.map((perk) => {
                  const badge = PHASE_BADGE[perk.phase];
                  return (
                    <li key={perk.text} className="flex items-start justify-between gap-2 text-zinc-300">
                      <span>・{perk.text}</span>
                      <span className={`shrink-0 px-1.5 py-0.5 rounded border text-[10px] whitespace-nowrap ${badge.cls}`}>{badge.label}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
