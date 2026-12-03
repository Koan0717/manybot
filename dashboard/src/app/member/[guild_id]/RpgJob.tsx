'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { Briefcase } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import { RPG_JOB_DESCS, RPG_JOB_LABELS, type RpgJob as Job } from '@/lib/rpg/jobs';
import type { RpgProfileView } from '@/lib/rpg/server';

/**
 * RPG の「職業」。サーバーのロールから決まる。ロールが複数の職業に当たるときは、その中から選べる。
 */
export default function RpgJob({
  guildId,
  profile,
  onChange,
}: {
  guildId: string;
  profile: Pick<RpgProfileView, 'job' | 'job_options'>;
  onChange?: (p: RpgProfileView) => void;
}) {
  const [job, setJob] = useState<Job>(profile.job);
  const [busy, setBusy] = useState(false);

  const choose = async (next: Job) => {
    setBusy(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/job`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job: next }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setJob(next);
      onChange?.(d.profile);
      toast.success(`職業を「${RPG_JOB_LABELS[next]}」にしました`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-2">
      <div className="flex items-center gap-1.5 text-sm font-bold">
        <Briefcase className="w-4 h-4 text-emerald-300" /> 職業
      </div>
      {profile.job_options.length > 1 ? (
        <select
          aria-label="職業を選ぶ"
          value={job}
          disabled={busy}
          onChange={(e) => choose(e.target.value as Job)}
          className="bg-black/50 border border-zinc-700 rounded-lg px-3 py-1.5 text-sm text-white"
        >
          {profile.job_options.map((j) => (
            <option key={j} value={j}>
              {RPG_JOB_LABELS[j]}
            </option>
          ))}
        </select>
      ) : (
        <div className="text-base font-bold text-white">{RPG_JOB_LABELS[job]}</div>
      )}
      <p className="text-xs text-zinc-400">得意: {RPG_JOB_DESCS[job]}</p>
      <p className="text-[11px] text-zinc-500">
        職業はサーバーのロールで決まります。{profile.job_options.length > 1 ? '当てはまる職業が複数あるので、1つ選べます。' : ''}
      </p>
    </div>
  );
}
