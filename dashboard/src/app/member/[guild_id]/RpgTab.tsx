'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { Gift, Loader2, Play, Sparkles } from 'lucide-react';
import { memberFetch } from '@/lib/memberClient';
import { clearRpgInfoCache, stashRpgInfo } from '@/lib/rpg/clientCache';
import type { RpgPendingReward } from '@/lib/rpg/events';
import RpgItems from './RpgItems';
import RpgShop from './RpgShop';
import RpgCraft from './RpgCraft';
import RpgArena from './RpgArena';
import RpgFaction from './RpgFaction';
import RpgEndgame from './RpgEndgame';
import { CHAPTER_LABELS, RPG_MILESTONES } from '@/lib/rpg/shared';
import type { RpgCharacter, RpgSave, RpgSettings } from '@/lib/rpg/shared';
import RpgAvatar from './RpgAvatar';
import RpgStats from './RpgStats';
import type { RpgProfileView } from '@/lib/rpg/server';

/** GET /api/member/guilds/[guild_id]/rpg の中身（enabled: true のとき） */
export interface RpgInfo {
  enabled: true;
  settings: RpgSettings;
  currency_name: string;
  display_name?: string;
  save: RpgSave | null;
  claimed: string[];
  npcs?: Record<string, RpgCharacter>;
  avatar?: RpgCharacter | null;
  profile?: RpgProfileView | null;
  pending_rewards?: RpgPendingReward[];
  /** ショップ従業員・統括なら役割（「ショップ管理」タブを出す） */
  staff_role?: 'manager' | 'employee' | 'viewer' | null;
}

/** メンバー画面の「RPG」タブ。あらすじ・進み具合・報酬と「プレイする」ボタン */
export default function RpgTab({ guildId, info, onProfile, onAvatar }: { guildId: string; info: RpgInfo; onProfile?: (p: RpgProfileView) => void; onAvatar?: (avatar: RpgCharacter | null) => void }) {
  const router = useRouter();
  const s = info.settings;
  const save = info.save;
  const rewards = RPG_MILESTONES.filter((m) => (s.rewards[m.key] ?? 0) > 0);
  const [pending, setPending] = useState<RpgPendingReward[]>(info.pending_rewards ?? []);
  const [claiming, setClaiming] = useState(false);
  // 持ち物を読み直すきっかけ（買った・受け取ったとき）
  const [itemsKey, setItemsKey] = useState(0);
  const [shopKey, setShopKey] = useState(0);

  const claim = async () => {
    setClaiming(true);
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/rpg/rewards`, { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      clearRpgInfoCache(guildId);
      setPending([]);
      setItemsKey((k) => k + 1);
      setShopKey((k) => k + 1);
      if (d.profile) onProfile?.(d.profile);
      toast.success(d.claimed?.length ? 'イベント報酬を受け取りました' : '受け取れる報酬はありませんでした');
    } catch (e: any) {
      toast.error(`受け取れませんでした: ${e.message}`);
    } finally {
      setClaiming(false);
    }
  };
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
          onClick={() => {
            if (info.display_name !== undefined) {
              stashRpgInfo(guildId, { ...info, pending_rewards: pending });
            }
            router.push(`/member/${guildId}/rpg`);
          }}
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

      {pending.length > 0 && (
        <div className="rounded-2xl border border-amber-600/50 bg-amber-950/40 p-4 space-y-2">
          <div className="flex items-center gap-1.5 font-bold text-amber-200">
            <Gift className="w-4 h-4" /> イベント報酬が届いています
          </div>
          <ul className="text-sm space-y-1">
            {pending.map((r) => (
              <li key={r.event_id}>
                <span className="font-bold">「{r.name}」</span>
                <span className="text-zinc-300">
                  {' '}
                  {[...r.item_labels, ...(r.rewards.currency > 0 ? [`${r.rewards.currency.toLocaleString('ja-JP')} ${info.currency_name}`] : [])].join('、')}
                </span>
              </li>
            ))}
          </ul>
          <button
            onClick={claim}
            disabled={claiming}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-900 text-sm font-black"
          >
            {claiming && <Loader2 className="w-4 h-4 animate-spin" />} 受け取る
          </button>
        </div>
      )}

      {info.profile && (
        <RpgFaction
          guildId={guildId}
          profile={info.profile}
          onChange={(p) => {
            onProfile?.(p);
            setShopKey((k) => k + 1);
          }}
        />
      )}

      {info.profile && <RpgStats guildId={guildId} settings={s} currencyName={info.currency_name} profile={info.profile} onChange={onProfile} />}

      <RpgItems guildId={guildId} currencyName={info.currency_name} reloadKey={itemsKey} onProfile={onProfile} />

      <RpgShop guildId={guildId} reloadKey={shopKey} onBought={() => setItemsKey((k) => k + 1)} />

      <RpgCraft
        guildId={guildId}
        reloadKey={itemsKey}
        onCrafted={() => {
          setItemsKey((k) => k + 1);
          setShopKey((k) => k + 1);
        }}
      />


      <RpgArena guildId={guildId} />

      <RpgEndgame
        guildId={guildId}
        chapter={save?.chapter ?? 0}
        currencyName={info.currency_name}
        endgameSettings={{
          labyrinth: s.endgame_labyrinth_enabled,
          guild: s.endgame_guild_enabled,
          forge: s.endgame_forge_enabled,
        }}
        reloadKey={itemsKey}
        onChanged={() => {
          setItemsKey((k) => k + 1);
          setShopKey((k) => k + 1);
        }}
      />

      <RpgAvatar
        guildId={guildId}
        attr={save?.attr}
        initialAllowed={s.allow_custom_avatar}
        initialAvatar={info.avatar}
        onChange={onAvatar}
      />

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
