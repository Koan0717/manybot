'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, GraduationCap, Loader2, LogOut, Server, Settings, User } from 'lucide-react';
import { MemberGuild, MemberState, clearMemberState, getActivityContext, guildIconUrl, keepMemberSessionAlive, loadMemberState, markLoggedOut, memberFetch, saveMemberState } from '@/lib/memberClient';
import { isCircleGuild } from '@/lib/circle';

export default function MemberHome() {
  const router = useRouter();
  const [state, setState] = useState<MemberState | null>(null);
  // 運営管理者ロールの確認中のサーバー / 「プロフィール・管理ダッシュボード」を選ばせているサーバー
  const [checking, setChecking] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [adminCache, setAdminCache] = useState<Record<string, boolean>>({});
  const [entering, setEntering] = useState(false);
  const [error, setError] = useState('');
  // サークル用サーバー（OPENEssex）でアクティビティを開いたとき: サーバー一覧を出さず、そのサーバーのボタンだけを出す
  const [circleGuildId, setCircleGuildId] = useState<string | null>(null);
  const [entered, setEntered] = useState<'dashboard' | 'circle' | null>(null);

  useEffect(() => {
    const s = loadMemberState();
    if (!s) {
      router.replace(`/login${window.location.search}`);
      return;
    }
    setState(s);
    keepMemberSessionAlive();
    const ctx = getActivityContext();
    let alreadyAutoNav = false;
    try {
      alreadyAutoNav = !!sessionStorage.getItem('member_activity_autonav');
    } catch {}
    const willAutoNav = !!ctx && !isCircleGuild(ctx.guildId) && !alreadyAutoNav && !!ctx.guildId && s.guilds.some((g) => g.id === ctx.guildId);
    // ログイン時に保存したサーバー一覧は古いことがある（後から参加したサーバーが出ない）ので取り直す。
    // ただしアクティビティから即座にそのサーバーへ自動遷移する場合は、Discord API の混雑を避けるため省く。
    if (!willAutoNav) {
      memberFetch('/api/member/guilds')
        .then(async (res) => {
          if (!res.ok) return;
          const data = await res.json().catch(() => null);
          if (!Array.isArray(data?.guilds)) return;
          const current = loadMemberState() ?? s;
          const unknown = new Set<string>(Array.isArray(data.unknown) ? data.unknown : []);
          const kept = current.guilds.filter((g) => unknown.has(g.id) && !data.guilds.some((x: MemberGuild) => x.id === g.id));
          const next = { ...current, guilds: [...data.guilds, ...kept] };
          saveMemberState(next);
          setState(next);
        })
        .catch(() => {});
    }
    // アクティビティで開いたとき: 招待の「アクティビティで参加」から来たならその対局へ、
    // サーバーの通話で開いたならそのサーバーの画面へそのまま進む
    if (!ctx) return;
    if (isCircleGuild(ctx.guildId)) {
      setCircleGuildId(ctx.guildId);
      // 管理者ロールの有無でボタンが変わるので先に確かめておく
      const gid = ctx.guildId as string;
      memberFetch(`/api/member/guilds/${gid}/admin`)
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          setAdminCache((prev) => ({ ...prev, [gid]: res.ok && data.is_admin === true }));
        })
        .catch(() => setAdminCache((prev) => ({ ...prev, [gid]: false })));
      return;
    }
    // 自動で進むのはアクティビティを開いた最初の1回だけ（「別のサーバーを選ぶ」で戻ってきたときは進まない）
    if (alreadyAutoNav) return;
    try {
      sessionStorage.setItem('member_activity_autonav', '1');
    } catch {}
    let cancelled = false;
    (async () => {
      const ids = s.guilds.map((g) => g.id);
      // サーバーの通話・チャンネルから起動した場合は、そのサーバーだけ1回確認して即遷移する
      if (ctx.guildId && ids.includes(ctx.guildId)) {
        const gid = ctx.guildId;
        try {
          const res = await memberFetch(`/api/member/guilds/${gid}/boardgames/join`);
          const data = await res.json().catch(() => ({}));
          if (cancelled) return;
          if (data?.game_id) {
            router.replace(`/member/${gid}?game=${encodeURIComponent(data.game_id)}`);
            return;
          }
        } catch {}
        if (!cancelled) {
          try {
            sessionStorage.setItem('member_join_checked', JSON.stringify({ guildId: gid, t: Date.now() }));
          } catch {}
          router.replace(`/member/${gid}`);
        }
        return;
      }
      // guildId が分からない場合（DM 等）は最大10サーバーを並列で確認する
      const checks = await Promise.all(
        ids.slice(0, 10).map(async (gid) => {
          try {
            const res = await memberFetch(`/api/member/guilds/${gid}/boardgames/join`);
            const data = await res.json().catch(() => ({}));
            return data?.game_id ? { gid, gameId: String(data.game_id) } : null;
          } catch {
            return null;
          }
        })
      );
      if (cancelled) return;
      const hit = checks.find((x) => x !== null);
      if (hit) {
        router.replace(`/member/${hit.gid}?game=${encodeURIComponent(hit.gameId)}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  // サーバーを選んだら、そのサーバーの運営管理者ロールを持っているか確かめる。
  // 持っていればプロフィールと管理ダッシュボードのボタンを出し、持っていなければそのままプロフィールへ。
  // サークル用サーバーは全員に「サークル報告書」も出すので、管理者でなくてもボタンを出す
  const selectGuild = async (guildId: string) => {
    if (checking || entering) return;
    setError('');
    if (choosing === guildId) {
      setChoosing(null);
      return;
    }
    let isAdmin = adminCache[guildId];
    if (isAdmin === undefined) {
      setChecking(guildId);
      try {
        const res = await memberFetch(`/api/member/guilds/${guildId}/admin`);
        const data = await res.json().catch(() => ({}));
        isAdmin = res.ok && data.is_admin === true;
        if (res.ok) setAdminCache((prev) => ({ ...prev, [guildId]: isAdmin }));
      } catch {
        isAdmin = false;
      } finally {
        setChecking(null);
      }
    }
    if (isAdmin || isCircleGuild(guildId)) setChoosing(guildId);
    else router.push(`/member/${guildId}`);
  };

  // 管理ダッシュボードへ（そのサーバーだけのサブアドミンとして入る）。
  // target が 'circle' ならサークル報告書へ（管理者はサブアドミン、それ以外はサークル報告書だけのセッション）
  const enterDashboard = async (guildId: string, target: 'dashboard' | 'circle' = 'dashboard') => {
    setError('');
    setEntering(true);
    setEntered(target);
    const failMessage = target === 'circle' ? 'サークル報告書に入れませんでした' : '管理ダッシュボードに入れませんでした';
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/${target === 'circle' ? 'circle' : 'admin'}`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        setError(data.error || failMessage);
        setEntering(false);
        return;
      }
      try {
        localStorage.setItem('dashboard_session', data.token);
      } catch {}
      // Cookie が使えない環境でも入れるよう、専用ログインと同じくトークンをURLでも渡す
      const url = new URL(
        target === 'circle' ? `/circle/${guildId}` : data.redirect || `/dashboard/${guildId}`,
        window.location.href
      );
      url.searchParams.set('session_token', data.token);
      window.location.href = url.pathname + url.search;
    } catch {
      setError(failMessage);
      setEntering(false);
    }
  };

  // サーバーを選んだときのボタン: プロフィール / ダッシュボード設定（管理者だけ）/ サークル報告書（サークル用サーバーだけ・全員）
  const renderChoices = (guildId: string, large = false) => {
    const isAdmin = adminCache[guildId] === true;
    const circle = isCircleGuild(guildId);
    const count = 1 + (isAdmin ? 1 : 0) + (circle ? 1 : 0);
    const size = large ? 'py-4' : 'py-3';
    const cols = large ? 'grid-cols-1' : count === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2';
    return (
      <div className={`grid ${cols} gap-2`}>
        <button
          onClick={() => router.push(`/member/${guildId}`)}
          disabled={entering}
          className={`flex items-center justify-center gap-2 ${size} rounded-xl font-semibold bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-50 transition-colors`}
        >
          <User className="w-4 h-4" /> プロフィール
        </button>
        {isAdmin && (
          <button
            onClick={() => enterDashboard(guildId, 'dashboard')}
            disabled={entering}
            className={`flex items-center justify-center gap-2 ${size} rounded-xl font-semibold bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 disabled:opacity-50 transition-colors`}
          >
            {entering && entered === 'dashboard' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Settings className="w-4 h-4" />}
            {circle ? 'ダッシュボード設定' : '管理ダッシュボード'}
          </button>
        )}
        {circle && (
          <button
            onClick={() => enterDashboard(guildId, 'circle')}
            disabled={entering}
            className={`flex items-center justify-center gap-2 ${size} rounded-xl font-semibold bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 disabled:opacity-50 transition-colors`}
          >
            {entering && entered === 'circle' ? <Loader2 className="w-4 h-4 animate-spin" /> : <GraduationCap className="w-4 h-4" />}
            サークル報告書
          </button>
        )}
      </div>
    );
  };

  const logout = () => {
    clearMemberState();
    markLoggedOut();
    router.replace(`/login${window.location.search}`);
  };

  if (!state) {
    return <main className="min-h-screen bg-zinc-950" />;
  }

  if (circleGuildId) {
    const guild = state.guilds.find((g) => g.id === circleGuildId);
    const icon = guild ? guildIconUrl(guild) : null;
    return (
      <main className="min-h-screen bg-zinc-950 text-white px-4 pb-4 pt-[max(3rem,calc(env(safe-area-inset-top,0px)+1rem))] md:p-8 flex flex-col">
        <div className="max-w-md w-full mx-auto">
          <header className="flex items-center gap-3 mb-10">
            <img src={state.user.avatar_url} alt="" className="w-11 h-11 rounded-full ring-2 ring-zinc-800" />
            <div className="min-w-0 flex-1">
              <div className="text-xs text-zinc-500">Discordでログイン中</div>
              <div className="font-bold truncate">{state.user.name}</div>
            </div>
            <button
              onClick={logout}
              className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg px-3 py-2 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" /> ログアウト
            </button>
          </header>

          <div className="flex flex-col items-center text-center mb-8">
            {icon ? (
              <img src={icon} alt="" className="w-16 h-16 rounded-full ring-2 ring-zinc-800 mb-3" />
            ) : (
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-zinc-700 to-zinc-800 flex items-center justify-center text-2xl font-bold mb-3">
                {(guild?.name || '?').charAt(0)}
              </div>
            )}
            <h1 className="text-xl font-bold">{guild?.name || 'サーバー'}</h1>
          </div>

          {error && (
            <div className="bg-red-950/60 border border-red-800/60 text-red-300 px-4 py-3 rounded-xl text-sm mb-4">{error}</div>
          )}

          {adminCache[circleGuildId] === undefined ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-zinc-500">
              <Loader2 className="w-4 h-4 animate-spin" /> 確認中...
            </div>
          ) : (
            renderChoices(circleGuildId, true)
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-white px-4 pb-4 pt-[max(3rem,calc(env(safe-area-inset-top,0px)+1rem))] md:p-8">
      <div className="max-w-2xl mx-auto">
        <header className="flex items-center gap-3 mb-8">
          <img src={state.user.avatar_url} alt="" className="w-11 h-11 rounded-full ring-2 ring-zinc-800" />
          <div className="min-w-0 flex-1">
            <div className="text-xs text-zinc-500">Discordでログイン中</div>
            <div className="font-bold truncate">{state.user.name}</div>
          </div>
          <button
            onClick={logout}
            className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg px-3 py-2 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" /> ログアウト
          </button>
        </header>

        <h1 className="text-xl font-bold mb-1">サーバーを選択</h1>
        <p className="text-sm text-zinc-500 mb-5">
          選んだサーバーでのプロフィール・送金・役職を表示します。運営の方は管理ダッシュボードにも入れます。
        </p>

        {error && (
          <div className="bg-red-950/60 border border-red-800/60 text-red-300 px-4 py-3 rounded-xl text-sm mb-4">{error}</div>
        )}

        {state.guilds.length === 0 ? (
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-8 text-center text-zinc-500 text-sm">
            <Server className="w-8 h-8 mx-auto mb-3 text-zinc-600" />
            Manybotが参加していて、あなたも参加しているサーバーが見つかりませんでした。
          </div>
        ) : (
          <div className="grid gap-3">
            {state.guilds.map((guild) => {
              const icon = guildIconUrl(guild);
              const open = choosing === guild.id;
              return (
                <div key={guild.id} className={`bg-zinc-900/80 border rounded-2xl transition-all ${open ? 'border-red-800/60' : 'border-zinc-800 hover:border-red-800/60'}`}>
                <button
                  onClick={() => selectGuild(guild.id)}
                  disabled={!!checking || entering}
                  className="group w-full flex items-center gap-4 hover:bg-zinc-900 rounded-2xl p-4 text-left transition-all"
                >
                  {icon ? (
                    <img src={icon} alt="" className="w-12 h-12 rounded-full ring-2 ring-zinc-800 flex-shrink-0" />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-zinc-700 to-zinc-800 flex items-center justify-center text-lg font-bold flex-shrink-0">
                      {guild.name.charAt(0)}
                    </div>
                  )}
                  <span className="flex-1 min-w-0 font-semibold truncate">{guild.name}</span>
                  {checking === guild.id ? (
                    <Loader2 className="w-4 h-4 text-zinc-500 animate-spin flex-shrink-0" />
                  ) : (
                    <ChevronRight className={`w-4 h-4 text-zinc-600 group-hover:text-red-400 transition-all flex-shrink-0 ${open ? 'rotate-90' : 'group-hover:translate-x-0.5'}`} />
                  )}
                </button>
                {open && <div className="px-4 pb-4">{renderChoices(guild.id)}</div>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
