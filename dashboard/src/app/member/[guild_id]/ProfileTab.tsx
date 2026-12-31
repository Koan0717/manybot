'use client';

import { useState } from 'react';
import { CalendarDays, Coins, Dices, Loader2, Shield, ShoppingBag } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { memberFetch } from '@/lib/memberClient';
import MinecraftLink from './Minecraft';
import RpgAvatar from './RpgAvatar';
import RpgStats from './RpgStats';
import type { RpgInfo } from './RpgTab';
import type { RpgProfileView } from '@/lib/rpg/server';
import type { RpgCharacter } from '@/lib/rpg/shared';
import { fmt, type LevelStat, type Profile } from './profile';

function LevelBar({ label, stat }: { label: string; stat: LevelStat }) {
  const pct = Math.min(100, Math.max(0, (stat.xp / stat.next_xp) * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1.5">
        <span className="text-sm text-zinc-400">{label}</span>
        <span className="font-bold">Lv.{stat.level}</span>
      </div>
      <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
        <div className="h-full bg-gradient-to-r from-red-600 to-rose-500" style={{ width: `${pct}%` }} />
      </div>
      <div className="text-xs text-zinc-500 mt-1 text-right">
        {fmt(stat.xp)} / {fmt(stat.next_xp)} XP
      </div>
    </div>
  );
}

/** プロフィールタブ: アイコン・所持金・マイクラ連携・レベル・管理ボタン */
export default function ProfileTab({
  guildId,
  profile,
  rpg,
  onRpgProfile,
  onRpgAvatar,
}: {
  guildId: string;
  profile: Profile;
  rpg?: RpgInfo | null;
  onRpgProfile?: (p: RpgProfileView) => void;
  onRpgAvatar?: (avatar: RpgCharacter | null) => void;
}) {
  const [entering, setEntering] = useState<'admin' | 'shop' | 'gambling' | 'eventer' | null>(null);

  const openManagerDashboard = async (target: 'admin' | 'shop' | 'gambling' | 'eventer') => {
    setEntering(target);
    const endpoint =
      target === 'admin'
        ? 'admin'
        : target === 'shop'
          ? 'shop-admin'
          : target === 'eventer'
            ? 'event-admin'
            : 'gambling-admin';
    const failMessage =
      target === 'admin'
        ? '管理ダッシュボードに入れませんでした'
        : target === 'shop'
          ? 'ショップ設定に入れませんでした'
          : target === 'eventer'
            ? 'イベンター設定に入れませんでした'
            : 'カジノ設定に入れませんでした';
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/${endpoint}`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        toast.error(data.error || failMessage);
        setEntering(null);
        return;
      }
      try {
        localStorage.setItem('dashboard_session', data.token);
      } catch {}
      const defaultPath = target === 'admin' ? `/dashboard/${guildId}` : `/dashboard/${guildId}/${target}`;
      const url = new URL(data.redirect || defaultPath, window.location.href);
      url.searchParams.set('session_token', data.token);
      window.location.href = url.pathname + url.search;
    } catch {
      toast.error(failMessage);
      setEntering(null);
    }
  };

  const canManageAdmin = profile.can_manage_admin === true;
  const canManageShop = profile.can_manage_shop === true;
  const canManageGambling = profile.can_manage_gambling === true;
  const canManageEventer = profile.can_manage_eventer === true;
  const managerCount = (canManageAdmin ? 1 : 0) + (canManageShop ? 1 : 0) + (canManageGambling ? 1 : 0) + (canManageEventer ? 1 : 0);

  return (
    <div className="space-y-4">
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 flex items-center gap-4">
        <img src={profile.member.avatar_url} alt="" className="w-16 h-16 rounded-full ring-2 ring-zinc-800" />
        <div className="min-w-0">
          <div className="text-lg font-bold truncate">{profile.member.display_name}</div>
          {profile.member.joined_at && <div className="text-xs text-zinc-500">参加日 {new Date(profile.member.joined_at).toLocaleDateString('ja-JP')}</div>}
        </div>
      </div>

      {managerCount > 0 && (
        <div className={`grid gap-2 ${managerCount >= 3 ? 'grid-cols-1 sm:grid-cols-3' : managerCount === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
          {canManageAdmin && (
            <button
              type="button"
              onClick={() => openManagerDashboard('admin')}
              disabled={entering !== null}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-2xl font-bold text-sm bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 disabled:opacity-50 transition-colors"
            >
              {entering === 'admin' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
              管理ダッシュボード
            </button>
          )}
          {canManageShop && (
            <button
              type="button"
              onClick={() => openManagerDashboard('shop')}
              disabled={entering !== null}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-2xl font-bold text-sm bg-gradient-to-r from-cyan-600 to-sky-600 hover:from-cyan-500 hover:to-sky-500 disabled:opacity-50 transition-colors"
            >
              {entering === 'shop' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingBag className="w-4 h-4" />}
              ショップ設定
            </button>
          )}
          {canManageGambling && (
            <button
              type="button"
              onClick={() => openManagerDashboard('gambling')}
              disabled={entering !== null}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-2xl font-bold text-sm bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 disabled:opacity-50 transition-colors"
            >
              {entering === 'gambling' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Dices className="w-4 h-4" />}
              カジノ設定
            </button>
          )}
          {canManageEventer && (
            <button
              type="button"
              onClick={() => openManagerDashboard('eventer')}
              disabled={entering !== null}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-2xl font-bold text-sm bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 disabled:opacity-50 transition-colors"
            >
              {entering === 'eventer' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarDays className="w-4 h-4" />}
              イベンター設定
            </button>
          )}
        </div>
      )}

      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5">
        <div className="flex items-center gap-2 text-sm text-zinc-500">
          <Coins className="w-4 h-4" /> 所持金
        </div>
        <div className="text-3xl font-bold mt-1">
          {fmt(profile.stats.balance)} <span className="text-base font-normal text-zinc-400">{profile.currency_name}</span>
        </div>
        {profile.stats.event_points > 0 && <div className="text-sm text-zinc-500 mt-2">イベントポイント: {fmt(profile.stats.event_points)}</div>}
      </div>

      <MinecraftLink guildId={guildId} currency={profile.currency_name} />

      {rpg?.profile && <RpgStats guildId={guildId} settings={rpg.settings} currencyName={rpg.currency_name} profile={rpg.profile} onChange={onRpgProfile} />}
      {rpg && (
        <RpgAvatar
          guildId={guildId}
          attr={rpg.save?.attr}
          initialAllowed={rpg.settings.allow_custom_avatar}
          initialAvatar={rpg.avatar}
          onChange={onRpgAvatar}
        />
      )}

      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-5">
        <LevelBar label="テキストレベル" stat={profile.stats.tc} />
        <LevelBar label="ボイスレベル" stat={profile.stats.vc} />
      </div>
    </div>
  );
}
