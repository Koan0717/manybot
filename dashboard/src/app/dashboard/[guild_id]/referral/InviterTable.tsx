import { useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { GENDER_LABELS, InviterSummary, STATUS_LABELS } from '@/lib/referral';

const day = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '-' : `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
};

/** 招待した人ごとの一覧。行を開くと、その人が招待した人を出す */
export default function InviterTable({ inviters, who }: { inviters: InviterSummary[]; who: (id: string) => string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q
    ? inviters.filter((s) => [s.inviter_id, who(s.inviter_id), ...s.invitees.flatMap((r) => [r.invitee_id, who(r.invitee_id)])].some((t) => t.toLowerCase().includes(q)))
    : inviters;

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="名前・IDで探す（招待された人でも）"
          className="w-full bg-zinc-950 border border-zinc-700 rounded-lg pl-8 pr-3 py-2 text-sm" />
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-zinc-500">{inviters.length ? '見つかりません。' : 'まだ招待はありません。'}</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-zinc-500">
            <tr><th className="py-1">招待した人</th><th>成立</th><th>内訳</th><th>承認待ち</th><th>入界待ち</th><th>のびた日数</th><th>報酬</th></tr>
          </thead>
          <tbody>
            {shown.map((s) => {
              const isOpen = open === s.inviter_id;
              return [
                <tr key={s.inviter_id} data-inviter={s.inviter_id} className="border-t border-zinc-800 cursor-pointer hover:bg-zinc-800/40"
                  onClick={() => setOpen(isOpen ? null : s.inviter_id)}>
                  <td className="py-2">
                    <button type="button" aria-expanded={isOpen} className="flex items-center gap-1 text-left">
                      {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{who(s.inviter_id)}
                    </button>
                  </td>
                  <td className="font-bold">{s.established}人</td>
                  <td className="text-xs text-zinc-400">男{s.male}・女{s.female}{s.other ? `・他${s.other}` : ''}</td>
                  <td>{s.pending}</td>
                  <td>{s.approved}</td>
                  <td>+{s.bonus_days}日</td>
                  <td>{s.reward.toLocaleString()}</td>
                </tr>,
                isOpen && (
                  <tr key={`${s.inviter_id}-detail`} data-detail={s.inviter_id}>
                    <td colSpan={7} className="bg-zinc-950 px-6 py-2">
                      <ul className="space-y-1">
                        {s.invitees.map((r) => (
                          <li key={r.invitee_id} className="flex gap-3 text-xs">
                            <span className="w-24 text-zinc-500">{day(r.created_at)}</span>
                            <span className="flex-1">{who(r.invitee_id)}</span>
                            <span>{STATUS_LABELS[r.status] ?? r.status}{r.gender ? `（${GENDER_LABELS[r.gender] ?? r.gender}）` : ''}</span>
                            <span className="w-14 text-right">{r.status === 'established' ? `+${r.bonus_days}日` : '-'}</span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
