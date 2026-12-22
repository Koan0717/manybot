import { Coins } from 'lucide-react';
import MinecraftLink from './Minecraft';
import RpgAvatar from './RpgAvatar';
import RpgStats from './RpgStats';
import type { RpgInfo } from './RpgTab';
import type { RpgProfileView } from '@/lib/rpg/server';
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

/** プロフィールタブ: アイコン・所持金・マイクラ連携・レベル */
export default function ProfileTab({
  guildId,
  profile,
  rpg,
  onRpgProfile,
}: {
  guildId: string;
  profile: Profile;
  rpg?: RpgInfo | null;
  onRpgProfile?: (p: RpgProfileView) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 flex items-center gap-4">
        <img src={profile.member.avatar_url} alt="" className="w-16 h-16 rounded-full ring-2 ring-zinc-800" />
        <div className="min-w-0">
          <div className="text-lg font-bold truncate">{profile.member.display_name}</div>
          {profile.member.joined_at && <div className="text-xs text-zinc-500">参加日 {new Date(profile.member.joined_at).toLocaleDateString('ja-JP')}</div>}
        </div>
      </div>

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
        />
      )}

      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-5">
        <LevelBar label="テキストレベル" stat={profile.stats.tc} />
        <LevelBar label="ボイスレベル" stat={profile.stats.vc} />
      </div>
    </div>
  );
}
