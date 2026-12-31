'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, CalendarDays, Crown, Dices, Gamepad2, Gift, KeyRound, Loader2, Music, Send, ShoppingBag, Sparkles, User, Wrench, X } from 'lucide-react';
import Casino, { CasinoInfo } from './Casino';
import Shop, { ShopInfo } from './Shop';
import Gacha, { GachaInfo } from './Gacha';
import Games, { GamesInfo } from './Games';
import ApiSettings, { ApiNotifyInfo } from './ApiSettings';
import MusicPlayer, { MusicInitialInfo } from './MusicPlayer';
import RpgTab, { RpgInfo } from './RpgTab';
import RpgStaff from './RpgStaff';
import EventerTab from './Eventer';
import ProfileTab from './ProfileTab';
import RolesTab from './Roles';
import TransferPanel from './Transfer';
import type { Profile } from './profile';
import { guildIconUrl, keepMemberSessionAlive, loadMemberState, memberFetch, getActivityContext } from '@/lib/memberClient';
type Tab = 'profile' | 'transfer' | 'casino' | 'shop' | 'gacha' | 'games' | 'rpg' | 'staff' | 'eventer' | 'roles' | 'api' | 'music';
const TABS: { key: Tab; label: string; icon: typeof User }[] = [
  { key: 'profile', label: 'プロフィール', icon: User },
  { key: 'transfer', label: '送金', icon: Send },
  { key: 'casino', label: 'カジノ', icon: Dices },
  { key: 'shop', label: 'ショップ', icon: ShoppingBag },
  { key: 'gacha', label: 'ガチャ', icon: Gift },
  { key: 'games', label: 'ゲーム', icon: Gamepad2 },
  { key: 'rpg', label: 'RPG', icon: Sparkles },
  { key: 'staff', label: 'ショップ管理', icon: Wrench },
  { key: 'eventer', label: 'イベント開催日程', icon: CalendarDays },
  { key: 'roles', label: '役職', icon: Crown },
  { key: 'api', label: 'API設定', icon: KeyRound },
  { key: 'music', label: '音楽', icon: Music },
];

export default function MemberGuildPage() {
  const router = useRouter();
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [tab, setTab] = useState<Tab>('profile');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  // Webアクティビティ設定でONのゲームが1つも無ければ「カジノ」タブは出さない
  const [casino, setCasino] = useState<CasinoInfo | null>(null);
  // Webアクティビティ設定でショップがOFFなら「ショップ」タブは出さない
  const [shop, setShop] = useState<ShopInfo | null>(null);
  // Webアクティビティ設定でガチャがOFFなら「ガチャ」タブは出さない
  const [gacha, setGacha] = useState<GachaInfo | null>(null);
  // Webアクティビティ設定でボードゲームがどれもOFFなら「ゲーム」タブは出さない
  const [games, setGames] = useState<GamesInfo | null>(null);
  // API設定で自分が「使う人」になっているキーが無ければ「API設定」タブは出さない
  const [apiNotify, setApiNotify] = useState<ApiNotifyInfo | null>(null);
  // RPG設定でOFFなら「RPG」タブは出さない
  const [rpg, setRpg] = useState<RpgInfo | null>(null);
  // 基本・評価設定で「アクティビティ音楽再生可能者」に入っていなければ「音楽」タブは出さない
  const [music, setMusic] = useState<MusicInitialInfo | null>(null);
  // 招待から来たとき・招待が届いたときに開く対局
  const [openGameId, setOpenGameId] = useState<string | null>(null);
  const [inviteBanner, setInviteBanner] = useState<{ id: string; text: string } | null>(null);
  const seenInvites = useRef<Set<string>>(new Set());

  // サーバーを切り替えたときに前のサーバーの表示が残らないよう、guildId ごとに取り直す
  useEffect(() => {
    if (!loadMemberState()) {
      router.replace(`/login${window.location.search}`);
      return;
    }
    keepMemberSessionAlive();
    let cancelled = false;
    setProfile(null);
    setCasino(null);
    setShop(null);
    setGacha(null);
    setGames(null);
    setApiNotify(null);
    setRpg(null);
    setMusic(null);
    setError('');
    (async () => {
      try {
        const ctx = getActivityContext();
        const q = ctx?.channelId ? `?channel_id=${ctx.channelId}` : '';
        const res = await memberFetch(`/api/member/guilds/${guildId}/boardgames${q}`);
        const data = await res.json().catch(() => null);
        if (cancelled || !res.ok || !data?.enabled) return;
        setGames(data);
        for (const g of data.mine ?? []) seenInvites.current.add(g.id);
        // 招待の「アクティビティで参加」から来たなら、その対局をすぐ開く
        let target = new URLSearchParams(window.location.search).get('game');
        if (target) window.history.replaceState(null, '', window.location.pathname);
        else if (ctx) {
          let skipJoin = false;
          try {
            const raw = sessionStorage.getItem('member_join_checked');
            if (raw) {
              sessionStorage.removeItem('member_join_checked');
              const parsed = JSON.parse(raw) as { guildId?: string; t?: number };
              if (parsed?.guildId === guildId && typeof parsed.t === 'number' && Date.now() - parsed.t < 10_000) {
                skipJoin = true;
              }
            }
          } catch {}
          if (!skipJoin) {
            const j = await memberFetch(`/api/member/guilds/${guildId}/boardgames/join`)
              .then((r) => r.json())
              .catch(() => null);
            target = j?.game_id ?? null;
          }
        }
        if (!target && ctx) {
          // アクティビティで開いたときに、自分宛ての招待が届いていればそれを開く
          const invite = (data.mine ?? []).find((g: any) => g.status === 'invited' && g.inviter_id !== (g.you === 1 ? g.first?.id : g.second?.id));
          target = invite?.id ?? null;
        }
        if (!cancelled && target) {
          setOpenGameId(target);
          setTab('games');
        }
      } catch {}
    })();
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/gacha`);
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.enabled) setGacha(data);
      } catch {}
    })();
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/shop`);
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.enabled) setShop(data);
      } catch {}
    })();
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/api-notify`);
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.has_key) setApiNotify(data);
      } catch {}
    })();
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/rpg`);
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.enabled) setRpg(data);
      } catch {}
    })();
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/music`);
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.allowed) setMusic(data);
      } catch {}
    })();
    setTab('profile');
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/casino`);
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.games?.length) setCasino(data);
      } catch {}
    })();
    (async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/profile`);
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setError(data.error || 'プロフィールを取得できませんでした');
        else setProfile(data);
      } catch {
        if (!cancelled) setError('サーバーに接続できませんでした');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [guildId, router]);

  // ブラウザの保存データはサーバーの描画では読めないので、表示後に読む（描画中に読むと表示が食い違う）
  const [cachedGuild, setCachedGuild] = useState<{ id: string; name: string; icon: string | null } | undefined>();
  useEffect(() => {
    setCachedGuild(loadMemberState()?.guilds.find((g) => g.id === guildId));
  }, [guildId]);
  const guildName = profile?.guild.name ?? cachedGuild?.name ?? '';
  const icon = profile ? guildIconUrl(profile.guild) : cachedGuild ? guildIconUrl(cachedGuild) : null;

  const visibleTabs = TABS.filter(
    (t) =>
      (t.key !== 'casino' || casino) &&
      (t.key !== 'shop' || shop) &&
      (t.key !== 'gacha' || gacha) &&
      (t.key !== 'games' || games) &&
      (t.key !== 'rpg' || rpg) &&
      (t.key !== 'staff' || rpg?.staff_role) &&
      (t.key !== 'eventer' || (profile?.can_view_events ?? profile?.is_eventer)) &&
      (t.key !== 'api' || apiNotify) &&
      (t.key !== 'music' || music)
  );

  // ゲームタブ以外を見ているあいだに対局の申し込みが届いたら、上にお知らせを出す
  useEffect(() => {
    if (!games || tab === 'games') return;
    const timer = setInterval(async () => {
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/boardgames`);
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.enabled) return;
        const fresh = (data.mine ?? []).find(
          (g: any) => g.status === 'invited' && g.inviter_id !== (g.you === 1 ? g.first?.id : g.second?.id) && !seenInvites.current.has(g.id)
        );
        for (const g of data.mine ?? []) seenInvites.current.add(g.id);
        if (fresh) {
          const from = (fresh.you === 1 ? fresh.second : fresh.first)?.name ?? 'メンバー';
          const label = ({ othello: 'オセロ', chess: 'チェス', shogi: '将棋' } as Record<string, string>)[fresh.game] ?? fresh.game;
          setInviteBanner({ id: fresh.id, text: `${from} さんから${label}の対局の申し込み！` });
        }
      } catch {}
    }, 8000);
    return () => clearInterval(timer);
  }, [games, tab, guildId]);

  // 賭けの精算などで残高が変わったときに取り直す
  const refreshProfile = async () => {
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/profile`);
      const data = await res.json().catch(() => null);
      if (res.ok && data) setProfile(data);
    } catch {}
  };

  return (
    <main className="min-h-screen bg-zinc-950 text-white px-4 pb-4 pt-[max(3rem,calc(env(safe-area-inset-top,0px)+1rem))] md:p-8">
      <div className="max-w-2xl mx-auto">
        <button onClick={() => router.push('/member')} className="inline-flex items-center gap-1.5 min-h-[44px] py-2 pl-1 pr-3 -ml-1 rounded-lg text-sm text-zinc-400 hover:text-white active:bg-zinc-800/70 mb-4 transition-colors">
          <ArrowLeft className="w-4 h-4" /> 別のサーバーを選ぶ
        </button>

        <header className="flex items-center gap-3 mb-6">
          {icon ? (
            <img src={icon} alt="" className="w-12 h-12 rounded-full ring-2 ring-zinc-800" />
          ) : (
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-zinc-700 to-zinc-800 flex items-center justify-center font-bold">
              {guildName.charAt(0)}
            </div>
          )}
          <h1 className="text-xl font-bold truncate">{guildName || '読み込み中...'}</h1>
        </header>

        {/* タブ: 数が増えても押しやすいよう、1行4つまでの大きなボタンで折り返す */}
        <nav className="grid grid-cols-4 gap-2 mb-6">
          {visibleTabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`min-h-[60px] flex flex-col items-center justify-center gap-1 px-1 py-2.5 rounded-2xl text-xs sm:text-sm font-bold border transition-all active:scale-95 ${
                tab === key
                  ? 'bg-red-600/25 border-red-600/70 text-white shadow-[0_0_12px_rgba(220,38,38,0.25)]'
                  : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="leading-tight">{label}</span>
            </button>
          ))}
        </nav>

        {inviteBanner && tab !== 'games' && (
          <div className="mb-4 flex items-center gap-3 bg-amber-950/60 border border-amber-500/70 rounded-2xl px-4 py-3 shadow-[0_0_16px_rgba(245,158,11,0.3)]">
            <Gamepad2 className="w-5 h-5 text-amber-300 flex-shrink-0" />
            <span className="flex-1 text-sm font-bold">{inviteBanner.text}</span>
            <button
              onClick={() => {
                setOpenGameId(inviteBanner.id);
                setInviteBanner(null);
                setTab('games');
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-900 text-xs font-black"
            >
              参加する
            </button>
            <button onClick={() => setInviteBanner(null)} className="text-zinc-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {error ? (
          <div className="bg-red-950/50 border border-red-900/60 text-red-200 rounded-2xl p-5 text-sm">{error}</div>
        ) : !profile ? (
          <div className="py-16 flex justify-center text-zinc-500">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : tab === 'profile' ? (
          <ProfileTab
            guildId={guildId}
            profile={profile}
            rpg={rpg}
            onRpgProfile={(p) => setRpg((r) => (r ? { ...r, profile: p } : r))}
            onRpgAvatar={(avatar) => setRpg((r) => (r ? { ...r, avatar } : r))}
          />
        ) : tab === 'transfer' ? (
          <TransferPanel
            guildId={guildId}
            profile={profile}
            onBalanceChange={(balance) => {
              setProfile((p) => (p ? { ...p, stats: { ...p.stats, balance } } : p));
              setCasino((c) => (c ? { ...c, status: { ...c.status, balance } } : c));
            }}
          />
        ) : tab === 'shop' && shop ? (
          <Shop
            guildId={guildId}
            info={shop}
            balance={profile.stats.balance}
            onBought={(balance, evaluationPeriod) => {
              setProfile((p) => (p ? { ...p, stats: { ...p.stats, balance } } : p));
              setCasino((c) => (c ? { ...c, status: { ...c.status, balance } } : c));
              // 延長したら表示中の終了予定日も更新する（仮メン以外には元々表示していない）
              if (evaluationPeriod) setShop((sh) => (sh?.evaluation_period ? { ...sh, evaluation_period: evaluationPeriod } : sh));
            }}
          />
        ) : tab === 'gacha' && gacha ? (
          <Gacha
            guildId={guildId}
            info={gacha}
            balance={profile.stats.balance}
            onPulled={(balance, entry) => {
              setProfile((p) => (p ? { ...p, stats: { ...p.stats, balance } } : p));
              setCasino((c) => (c ? { ...c, status: { ...c.status, balance } } : c));
              setGacha((g) => (g ? { ...g, history: [entry, ...g.history].slice(0, 10) } : g));
            }}
          />
        ) : tab === 'games' && games ? (
          <Games key={guildId} guildId={guildId} info={games} onChanged={refreshProfile} openGameId={openGameId} onOpened={() => setOpenGameId(null)} />
        ) : tab === 'rpg' && rpg ? (
          <RpgTab
            guildId={guildId}
            info={rpg}
            onProfile={(p) => setRpg((r) => (r ? { ...r, profile: p } : r))}
            onAvatar={(avatar) => setRpg((r) => (r ? { ...r, avatar } : r))}
          />
        ) : tab === 'staff' && rpg?.staff_role ? (
          <RpgStaff key={guildId} guildId={guildId} currencyName={rpg.currency_name} />
        ) : tab === 'eventer' && (profile?.can_view_events ?? profile?.is_eventer) ? (
          <EventerTab key={guildId} guildId={guildId} />
        ) : tab === 'api' && apiNotify ? (
          <ApiSettings guildId={guildId} info={apiNotify} onChange={setApiNotify} />
        ) : tab === 'music' && music ? (
          <MusicPlayer key={guildId} guildId={guildId} initial={music} />
        ) : tab === 'casino' && casino ? (
          <Casino
            key={guildId}
            guildId={guildId}
            info={casino}
            onPlayed={({ balance, plays_today, bet_delta }) => {
              setCasino((c) =>
                c ? { ...c, status: { balance, plays_today: plays_today ?? c.status.plays_today, bet_today: c.status.bet_today + (bet_delta ?? 0) } } : c
              );
              setProfile((p) => (p ? { ...p, stats: { ...p.stats, balance } } : p));
            }}
          />
        ) : (
          <RolesTab profile={profile} />
        )}
      </div>
    </main>
  );
}
