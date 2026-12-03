'use client';

import { useRouter } from 'next/navigation';
import { Play, Sparkles } from 'lucide-react';
import { CHAPTER_LABELS, RPG_MILESTONES } from '@/lib/rpg/shared';
import type { RpgSave, RpgSettings } from '@/lib/rpg/shared';
import RpgAvatar from './RpgAvatar';
import RpgStats from './RpgStats';
import type { RpgProfileView } from '@/lib/rpg/server';

/** GET /api/member/guilds/[guild_id]/rpg の中身（enabled: true のとき） */
export interface RpgInfo {
  enabled: true;
  settings: RpgSettings;
  currency_name: string;
  save: RpgSave | null;
  claimed: string[];
  profile?: RpgProfileView | null;
}

/** メンバー画面の「RPG」タブ。あらすじ・進み具合・報酬と「プレイする」ボタン */
export default function RpgTab({ guildId, info, onProfile }: { guildId: string; info: RpgInfo; onProfile?: (p: RpgProfileView) => void }) {
  const router = useRouter();
  const s = info.settings;
  const save = info.save;
  const rewards = RPG_MILESTONES.filter((m) => (s.rewards[m.key] ?? 0) > 0);
  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-2xl border border-amber-700/40 bg-gradient-to-b from-[#07051a] via-[#1d1450] to-[#3a2a6a] p-6 text-center">
        <div
          className="absolute inset-0 opacity-60 pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(1px 1px at 20% 30%, #fff 50%, transparent 50%), radial-gradient(1px 1px at 70% 20%, #fff 50%, transparent 50%), radial-gradient(1.5px 1.5px at 40% 60%, #fff6c0 50%, transparent 50%), radial-gradient(1px 1px at 85% 55%, #fff 50%, transparent 50%), radial-gradient(1px 1px at 10% 75%, #fff 50%, transparent 50%)',
          }}
        />
        <Sparkles className="w-6 h-6 text-amber-300 mx-auto mb-2 relative" />
        <h2 className="relative text-4xl font-black tracking-[0.2em] bg-gradient-to-b from-amber-100 via-amber-300 to-amber-600 bg-clip-text text-transparent">
          {s.title}
        </h2>
        <p className="relative text-sm text-violet-100 mt-1">— {s.subtitle} —</p>
        <p className="relative text-xs text-violet-200/80 mt-4 leading-relaxed whitespace-pre-line">{s.intro_text.split('\n').slice(0, 2).join('\n')}</p>
        <button
          onClick={() => router.push(`/member/${guildId}/rpg`)}
          className="relative mt-5 inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-900 font-black active:scale-95 transition"
        >
          <Play className="w-5 h-5" /> {save ? 'つづきから遊ぶ' : 'はじめる'}
        </button>
      </div>

      {save && (
        <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 text-sm">
          <div className="text-zinc-400 text-xs mb-1">あなたの冒険</div>
          <div className="font-bold">
            {save.name}　Lv {save.lv}
          </div>
          <div className="text-zinc-400">
            {CHAPTER_LABELS[save.chapter]}　・　プレイ時間 {Math.floor(save.play_seconds / 3600)}時間{Math.floor((save.play_seconds % 3600) / 60)}分
          </div>
        </div>
      )}

      {info.profile && <RpgStats guildId={guildId} settings={s} currencyName={info.currency_name} profile={info.profile} onChange={onProfile} />}

      <RpgAvatar guildId={guildId} attr={save?.attr} />

      {rewards.length > 0 && (
        <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4">
          <div className="text-zinc-400 text-xs mb-2">冒険の報酬（{info.currency_name}・1人1回）</div>
          <ul className="space-y-1.5 text-sm">
            {rewards.map((m) => {
              const got = info.claimed.includes(m.key);
              return (
                <li key={m.key} className="flex items-center justify-between gap-2">
                  <span className={got ? 'text-zinc-500 line-through' : ''}>
                    {m.label}
                    <span className="block text-[11px] text-zinc-500 no-underline">{m.hint}</span>
                  </span>
                  <span className={`font-bold whitespace-nowrap ${got ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {got ? '受け取り済み' : `${s.rewards[m.key].toLocaleString('ja-JP')} ${info.currency_name}`}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
