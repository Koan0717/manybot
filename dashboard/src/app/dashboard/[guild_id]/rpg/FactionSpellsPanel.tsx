'use client';

import {
  FACTION_DEFS,
  FACTION_LEVEL_SPELLS,
  isFactionLevelSpellsReady,
  RPG_FACTIONS,
  type FactionLevelSpell,
} from '@/lib/rpg/factions';

const TARGET_LABEL: Record<FactionLevelSpell['target'], string> = {
  one: '単体',
  all: '全体',
  self: '自分',
};

/**
 * ダッシュボード RPG 設定用の「派閥魔法一覧」。
 * 光派閥・炎派閥はレベル到達時の習得魔法と効果を一覧表示し、他派閥は「準備中」として表示する。
 */
export default function FactionSpellsPanel() {
  const readyFactions = RPG_FACTIONS.filter((f) => isFactionLevelSpellsReady(f));
  const pendingFactions = RPG_FACTIONS.filter((f) => !isFactionLevelSpellsReady(f));

  return (
    <div className="space-y-5">
      <p className="font-tech text-xs text-zinc-400">
        派閥に所属したメンバーが各レベル（VCレベル）に到達すると、対応する派閥魔法を自動で習得し、戦闘や闘技場（PvP）で使用できます。現在は光派閥と炎派閥のみ設定済みで、その他の派閥は準備中です。
      </p>

      <div className="space-y-5">
        {readyFactions.map((faction) => {
          const def = FACTION_DEFS[faction];
          const spells = FACTION_LEVEL_SPELLS[faction];
          return (
            <div key={faction} className="rounded-lg border border-zinc-800 bg-black/30 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-zinc-800 bg-zinc-900/60">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: def.color }}
                    aria-hidden="true"
                  />
                  <h3 className="text-sm font-bold text-white truncate">{def.name}</h3>
                </div>
                <span className="shrink-0 font-tech text-[11px] px-2 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-700/50 text-emerald-300">
                  {spells.length} 魔法・実装済み
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800/80 text-zinc-500 font-tech">
                      <th className="py-2 px-3 whitespace-nowrap w-20">到達Lv</th>
                      <th className="py-2 px-3 whitespace-nowrap">魔法名</th>
                      <th className="py-2 px-3">効果</th>
                      <th className="py-2 px-3 whitespace-nowrap text-center w-16">対象</th>
                      <th className="py-2 px-3 whitespace-nowrap text-right w-16">MP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {spells.map((sp) => (
                      <tr key={sp.id} className="hover:bg-white/[0.02]">
                        <td className="py-2 px-3 font-tech font-bold text-violet-300 whitespace-nowrap">
                          Lv{sp.level}
                        </td>
                        <td className="py-2 px-3 font-bold text-white whitespace-nowrap">{sp.name}</td>
                        <td className="py-2 px-3 text-zinc-300">{sp.effect}</td>
                        <td className="py-2 px-3 text-zinc-400 text-center whitespace-nowrap">
                          {TARGET_LABEL[sp.target]}
                        </td>
                        <td className="py-2 px-3 font-tech text-zinc-400 text-right whitespace-nowrap">
                          {sp.mp}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>

      <div>
        <div className="font-tech text-xs text-zinc-400 mb-2">その他の派閥</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {pendingFactions.map((faction) => {
            const def = FACTION_DEFS[faction];
            return (
              <div
                key={faction}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-zinc-800/80 bg-black/20"
              >
                <span className="flex items-center gap-1.5 min-w-0 text-xs text-zinc-300">
                  <span
                    className="w-2 h-2 rounded-full shrink-0 opacity-70"
                    style={{ backgroundColor: def.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{def.shortName}</span>
                </span>
                <span className="shrink-0 font-tech text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                  準備中
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
