'use client';

import { FACTION_DEFS, RPG_FACTIONS, suggestFaction, type RpgFaction } from '@/lib/rpg/factions';

export interface GuildRole {
  id: string;
  name: string;
  managed?: boolean;
}

/**
 * RPG 設定の「派閥（ロール連動）」: サーバーのロールごとに派閥を決める。
 * 仮メン・評価落ちは「未所属（学生）」、卒業後（準/本メン）で派閥ロールが無い人は自動で「無色の庭」になる。
 */
export default function FactionRoles({
  guildId,
  roles,
  value,
  onChange,
}: {
  guildId: string;
  roles: GuildRole[];
  value: Record<string, RpgFaction>;
  onChange: (next: Record<string, RpgFaction>) => void;
}) {
  const list = roles.filter((r) => r.id !== guildId && !r.managed);
  const pending = list.filter((r) => !value[r.id] && suggestFaction(r.name));

  const set = (id: string, faction: string) => {
    const next = { ...value };
    if (faction) next[id] = faction as RpgFaction;
    else delete next[id];
    onChange(next);
  };

  const applyAll = () => {
    const next = { ...value };
    for (const r of pending) next[r.id] = suggestFaction(r.name)!;
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="font-tech text-xs text-zinc-500">
          ロールごとに派閥を選びます。仮メン・評価落ちは「未所属（学生）」、卒業後（準/本メン）で派閥ロールが無い人は自動で「無色の庭」です。複数の派閥ロールがある人は、メンバーページで1つ選べます。
        </p>
        <button
          type="button"
          onClick={applyAll}
          disabled={!pending.length}
          className="shrink-0 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-xs font-bold text-white"
        >
          案を当てはめる（{pending.length}）
        </button>
      </div>
      <ul className="max-h-80 overflow-y-auto divide-y divide-zinc-800 border border-zinc-800 rounded-lg">
        {list.map((r) => {
          const tip = !value[r.id] ? suggestFaction(r.name) : null;
          return (
            <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
              <span className="truncate">{r.name}</span>
              <span className="flex items-center gap-2 shrink-0">
                {tip && <span className="text-[11px] text-amber-300">案: {FACTION_DEFS[tip].shortName}</span>}
                <select
                  aria-label={`${r.name} の派閥`}
                  value={value[r.id] ?? ''}
                  onChange={(e) => set(r.id, e.target.value)}
                  className="bg-black/50 border border-zinc-700 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="">（なし）</option>
                  {RPG_FACTIONS.map((f) => (
                    <option key={f} value={f}>
                      {FACTION_DEFS[f].name}
                      {FACTION_DEFS[f].roleLabel === null ? '（基本能力準備中）' : ''}
                    </option>
                  ))}
                </select>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
