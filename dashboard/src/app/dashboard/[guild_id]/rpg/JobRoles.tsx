'use client';

import { RPG_JOBS, RPG_JOB_LABELS, suggestJob, type RpgJob } from '@/lib/rpg/jobs';

export interface GuildRole {
  id: string;
  name: string;
  managed?: boolean;
}

/**
 * RPG 設定の「職業」: サーバーのロールごとに職業を決める。ロール名から作った案を出し、運営は違うところだけ直す。
 */
export default function JobRoles({
  guildId,
  roles,
  value,
  onChange,
}: {
  guildId: string;
  roles: GuildRole[];
  value: Record<string, RpgJob>;
  onChange: (next: Record<string, RpgJob>) => void;
}) {
  const list = roles.filter((r) => r.id !== guildId && !r.managed);
  const pending = list.filter((r) => !value[r.id] && suggestJob(r.name));

  const set = (id: string, job: string) => {
    const next = { ...value };
    if (job) next[id] = job as RpgJob;
    else delete next[id];
    onChange(next);
  };

  const applyAll = () => {
    const next = { ...value };
    for (const r of pending) next[r.id] = suggestJob(r.name)!;
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="font-tech text-xs text-zinc-500">
          ロールごとに職業を選びます。どれにも当たらない人は「学生」です。複数の職業に当たる人は、メンバーページで1つ選べます。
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
          const tip = !value[r.id] ? suggestJob(r.name) : null;
          return (
            <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
              <span className="truncate">{r.name}</span>
              <span className="flex items-center gap-2 shrink-0">
                {tip && <span className="text-[11px] text-amber-300">案: {RPG_JOB_LABELS[tip]}</span>}
                <select
                  aria-label={`${r.name} の職業`}
                  value={value[r.id] ?? ''}
                  onChange={(e) => set(r.id, e.target.value)}
                  className="bg-black/50 border border-zinc-700 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="">（なし）</option>
                  {RPG_JOBS.filter((j) => j !== 'student').map((j) => (
                    <option key={j} value={j}>
                      {RPG_JOB_LABELS[j]}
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
