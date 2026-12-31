'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Coins,
  Plus,
  Save,
  Search,
  Settings,
  Trash2,
  Trophy,
  Users,
  Loader2,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import PageHeader from '@/components/PageHeader';
import EventCalendar from '@/components/EventCalendar';
import type { GuildEvent, GuildEventInput } from '@/lib/events';
import { GENDER_LABELS, STATUS_LABELS } from '@/lib/referral';
import {
  DEFAULT_EVENTER_INVITE_SETTINGS,
  FINAL_ROLE_LABELS,
  getWeekRangeJst,
  roundPoints,
  type EventerInviteSettings,
  type EventerInviteTotals,
  type EventerInviterRanking,
} from '@/lib/eventerInvites';

type MainTab = 'schedule' | 'invites' | 'settings';
type RankingMode = 'overall' | 'weekly' | 'custom';

interface PayoutRecord {
  user_id: string;
  rank: number;
  points: number;
  amount: number;
  paid_at?: string;
}

const EMPTY_TOTALS: EventerInviteTotals = {
  established_total: 0,
  active_established: 0,
  left_established: 0,
  active_male: 0,
  active_female: 0,
  active_other: 0,
  base_points: 0,
  final_points: 0,
};

const fmtPt = (n: number) => (Number.isInteger(n) ? `${n}pt` : `${roundPoints(n)}pt`);
const fmtDate = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? '-'
    : `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
};

export default function EventerDashboardPage({ params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  const [tab, setTab] = useState<MainTab>('schedule');

  // スケジュール管理
  const [events, setEvents] = useState<GuildEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);

  // 招待ポイント設定
  const [settings, setSettings] = useState<EventerInviteSettings>(DEFAULT_EVENTER_INVITE_SETTINGS);
  const [currencyName, setCurrencyName] = useState('コイン');
  const [configuredRoles, setConfiguredRoles] = useState({ provisional: 0, main: 0, downgrade: 0 });
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  // 招待ポイント管理
  const [mode, setMode] = useState<RankingMode>('overall');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [applyMultiplier, setApplyMultiplier] = useState(true);
  const [memberCheckAvailable, setMemberCheckAvailable] = useState(true);
  const [totals, setTotals] = useState<EventerInviteTotals>(EMPTY_TOTALS);
  const [rankings, setRankings] = useState<EventerInviterRanking[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [payingOut, setPayingOut] = useState(false);
  const [openInviter, setOpenInviter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const loadEvents = useCallback(async () => {
    setEventsLoading(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/eventer/events`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'イベントを取得できませんでした');
      setEvents(data.events ?? []);
    } catch (e: any) {
      toast.error(e.message || 'イベントを取得できませんでした');
    } finally {
      setEventsLoading(false);
    }
  }, [guildId]);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/eventer/settings`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || '招待ポイント設定を取得できませんでした');
      if (data.settings) setSettings(data.settings);
      if (data.currency_name) setCurrencyName(data.currency_name);
      if (data.configured_roles) setConfiguredRoles(data.configured_roles);
    } catch (e: any) {
      toast.error(e.message || '招待ポイント設定を取得できませんでした');
    } finally {
      setSettingsLoading(false);
    }
  }, [guildId]);

  const loadInvites = useCallback(
    async (targetMode: RankingMode = mode, f = from, t = to) => {
      setInvitesLoading(true);
      try {
        const sp = new URLSearchParams();
        sp.set('mode', targetMode);
        if (f) sp.set('from', f);
        if (t) sp.set('to', t);
        const res = await fetch(`/api/guilds/${guildId}/eventer/invites?${sp.toString()}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(data.error || '招待状況を取得できませんでした');
        setTotals(data.totals ?? EMPTY_TOTALS);
        setRankings(data.rankings ?? []);
        setNames(data.names ?? {});
        setPayouts(data.payouts ?? []);
        setApplyMultiplier(Boolean(data.apply_multiplier));
        setMemberCheckAvailable(data.member_check_available !== false);
        if (data.from !== undefined) setFrom(data.from || '');
        if (data.to !== undefined) setTo(data.to || '');
        if (data.settings) setSettings(data.settings);
      } catch (e: any) {
        toast.error(e.message || '招待状況を取得できませんでした');
      } finally {
        setInvitesLoading(false);
      }
    },
    [guildId, mode, from, to]
  );

  useEffect(() => {
    loadEvents();
    loadSettings();
    loadInvites('overall', '', '');
  }, [guildId]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchMode = (nextMode: RankingMode) => {
    setMode(nextMode);
    if (nextMode === 'weekly') {
      const week = getWeekRangeJst();
      setFrom(week.from);
      setTo(week.to);
      loadInvites('weekly', week.from, week.to);
    } else if (nextMode === 'overall') {
      const f = settings.event_start_date || '';
      const t = settings.event_end_date || '';
      setFrom(f);
      setTo(t);
      loadInvites('overall', f, t);
    } else {
      loadInvites('custom', from, to);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/eventer/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || '設定を保存できませんでした');
      setSettings(data.settings);
      toast.success('招待ポイント設定を保存しました');
      loadInvites(mode, from, to);
    } catch (e: any) {
      toast.error(e.message || '設定を保存できませんでした');
    } finally {
      setSavingSettings(false);
    }
  };

  const handlePayoutWeekly = async () => {
    if (!from || !to) {
      toast.error('週間ランキングの対象期間（開始日・終了日）を指定してください');
      return;
    }
    if (!window.confirm(`${from} 〜 ${to} の週間ランキング上位入賞者へ、設定された${currencyName}報酬を付与しますか？\n（同じ期間への二重付与はできません）`)) {
      return;
    }
    setPayingOut(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/eventer/payouts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || '報酬を付与できませんでした');
      toast.success(`${(data.payouts ?? []).length}名に週間ランキング報酬を付与しました`);
      loadInvites('weekly', from, to);
    } catch (e: any) {
      toast.error(e.message || '報酬を付与できませんでした');
    } finally {
      setPayingOut(false);
    }
  };

  const handleCreateEvent = async (input: GuildEventInput) => {
    const res = await fetch(`/api/guilds/${guildId}/eventer/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'イベントを追加できませんでした');
    setEvents((prev) => [...prev, data.event].sort((a, b) => a.event_date.localeCompare(b.event_date) || a.start_time.localeCompare(b.start_time)));
    toast.success('イベントを追加しました');
  };

  const handleUpdateEvent = async (id: number, input: GuildEventInput) => {
    const res = await fetch(`/api/guilds/${guildId}/eventer/events`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...input }),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'イベントを更新できませんでした');
    setEvents((prev) =>
      prev.map((ev) => (ev.id === id ? data.event : ev)).sort((a, b) => a.event_date.localeCompare(b.event_date) || a.start_time.localeCompare(b.start_time))
    );
    toast.success('イベントを更新しました');
  };

  const handleDeleteEvent = async (id: number) => {
    const res = await fetch(`/api/guilds/${guildId}/eventer/events?id=${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok || data.error) {
      toast.error(data.error || 'イベントを削除できませんでした');
      return;
    }
    setEvents((prev) => prev.filter((ev) => ev.id !== id));
    toast.success('イベントを削除しました');
  };

  const who = (id: string) => (names[id] ? names[id] : id);
  const q = searchQuery.trim().toLowerCase();
  const filteredRankings = q
    ? rankings.filter((r) =>
        [r.inviter_id, who(r.inviter_id), ...r.invitees.flatMap((i) => [i.invitee_id, who(i.invitee_id)])].some((t) =>
          t.toLowerCase().includes(q)
        )
      )
    : rankings;

  const rewardMap = new Map(settings.weekly_rewards.map((r) => [r.rank, r.amount]));
  const hasAnyWeeklyReward = settings.weekly_rewards.some((r) => r.amount > 0);

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        icon={CalendarDays}
        title="イベンター設定"
        subtitle="イベントのスケジュール管理と、招待ポイントの集計・ランキング・ルール設定を行います。"
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('schedule')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold border transition-colors ${
            tab === 'schedule' ? 'bg-pink-600/25 border-pink-500 text-white' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
          }`}
        >
          <CalendarDays className="w-4 h-4" /> スケジュール管理
        </button>
        <button
          type="button"
          onClick={() => setTab('invites')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold border transition-colors ${
            tab === 'invites' ? 'bg-pink-600/25 border-pink-500 text-white' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
          }`}
        >
          <Trophy className="w-4 h-4" /> 招待ポイント管理
        </button>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold border transition-colors ${
            tab === 'settings' ? 'bg-pink-600/25 border-pink-500 text-white' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
          }`}
        >
          <Settings className="w-4 h-4" /> 招待ポイント設定
        </button>
      </div>

      {tab === 'schedule' && (
        <div className="space-y-4">
          <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-bold text-sm">「イベント開催日程」タブを一般メンバーに表示する</div>
              <p className="text-xs text-zinc-500">
                ONにすると、一般メンバーも閲覧（カレンダー・一覧）できます。追加・編集・削除はイベンター統括・従業員・管理者のみ可能です。評価落ちロールにはONでも非表示になります。
              </p>
            </div>
            <button
              type="button"
              disabled={savingSettings || settingsLoading}
              onClick={async () => {
                const next = { ...settings, public_schedule_enabled: !settings.public_schedule_enabled };
                setSavingSettings(true);
                try {
                  const res = await fetch(`/api/guilds/${guildId}/eventer/settings`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(next),
                  });
                  const data = await res.json();
                  if (!res.ok || data.error) throw new Error(data.error || '設定を保存できませんでした');
                  setSettings(data.settings);
                  toast.success(data.settings.public_schedule_enabled ? '一般メンバーへの公開をONにしました' : '一般メンバーへの公開をOFFにしました');
                } catch (e: any) {
                  toast.error(e.message || '設定を保存できませんでした');
                } finally {
                  setSavingSettings(false);
                }
              }}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors disabled:opacity-50 ${
                settings.public_schedule_enabled
                  ? 'bg-emerald-600/25 border-emerald-500 text-emerald-200'
                  : 'bg-zinc-950 border-zinc-700 text-zinc-400 hover:text-white'
              }`}
            >
              {settings.public_schedule_enabled ? 'ON（公開中）' : 'OFF（スタッフのみ）'}
            </button>
          </section>
          <EventCalendar
            events={events}
            loading={eventsLoading}
            onCreate={handleCreateEvent}
            onUpdate={handleUpdateEvent}
            onDelete={handleDeleteEvent}
          />
        </div>
      )}

      {tab === 'invites' && (
        <div className="space-y-6">
          {/* ランキング種別と期間 */}
          <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => switchMode('overall')}
                className={`px-3.5 py-2 rounded-lg text-sm font-bold border transition-colors ${
                  mode === 'overall' ? 'bg-amber-500/20 border-amber-500 text-amber-200' : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                総合ランキング（倍率あり）
              </button>
              <button
                type="button"
                onClick={() => switchMode('weekly')}
                className={`px-3.5 py-2 rounded-lg text-sm font-bold border transition-colors ${
                  mode === 'weekly' ? 'bg-sky-500/20 border-sky-500 text-sky-200' : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                週間ランキング（倍率なし）
              </button>
              <button
                type="button"
                onClick={() => switchMode('custom')}
                className={`px-3.5 py-2 rounded-lg text-sm font-bold border transition-colors ${
                  mode === 'custom' ? 'bg-pink-500/20 border-pink-500 text-pink-200' : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                期間指定
              </button>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">開始日</span>
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
                />
              </label>
              <span className="pb-2 text-zinc-500">〜</span>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">終了日</span>
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
                />
              </label>
              <button
                type="button"
                onClick={() => loadInvites(mode, from, to)}
                disabled={invitesLoading}
                className="px-4 py-2 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-sm font-bold flex items-center gap-1.5"
              >
                {invitesLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                集計する
              </button>
              <button
                type="button"
                onClick={() => {
                  const week = getWeekRangeJst();
                  setFrom(week.from);
                  setTo(week.to);
                  loadInvites(mode, week.from, week.to);
                }}
                disabled={invitesLoading}
                className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300"
              >
                今週
              </button>
              <button
                type="button"
                onClick={() => {
                  setFrom('');
                  setTo('');
                  loadInvites(mode, '', '');
                }}
                disabled={invitesLoading}
                className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300"
              >
                全期間
              </button>
            </div>

            {!memberCheckAvailable && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Discordのメンバー一覧を取得できなかったため、脱退除外・最終ロール倍率が一時的に適用できていません。BotのトークンやServer Members Intentを確認してください。</span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3">
                <div className="text-xs text-zinc-500">在籍成立（対象）</div>
                <div className="text-2xl font-bold mt-1">{totals.active_established}人</div>
              </div>
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3">
                <div className="text-xs text-zinc-500">脱退済み（対象外）</div>
                <div className="text-2xl font-bold mt-1 text-zinc-400">{totals.left_established}人</div>
              </div>
              <div className="bg-zinc-950/80 border border-sky-900/60 rounded-xl p-3">
                <div className="text-xs text-sky-400">男性（在籍）</div>
                <div className="text-2xl font-bold mt-1 text-sky-300">{totals.active_male}人</div>
              </div>
              <div className="bg-zinc-950/80 border border-pink-900/60 rounded-xl p-3">
                <div className="text-xs text-pink-400">女性（在籍）</div>
                <div className="text-2xl font-bold mt-1 text-pink-300">{totals.active_female}人</div>
              </div>
              <div className="bg-zinc-950/80 border border-amber-900/60 rounded-xl p-3">
                <div className="text-xs text-amber-400">{applyMultiplier ? '合計（倍率あり）' : '合計（基本pt）'}</div>
                <div className="text-2xl font-bold mt-1 text-amber-300">
                  {fmtPt(applyMultiplier ? totals.final_points : totals.base_points)}
                </div>
              </div>
            </div>

            {mode === 'overall' && (settings.overall_prize || settings.overall_bonus_amount > 0) && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 flex items-start gap-3">
                <Trophy className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="text-sm space-y-0.5">
                  <div className="font-bold text-amber-200">総合優勝 特別賞品</div>
                  {settings.overall_prize && <div className="text-zinc-200">{settings.overall_prize}</div>}
                  {settings.overall_bonus_amount > 0 && (
                    <div className="text-xs text-amber-300">
                      ＋ {settings.overall_bonus_amount.toLocaleString()} {currencyName}
                    </div>
                  )}
                </div>
              </div>
            )}

            {mode === 'weekly' && (
              <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-bold text-sky-200 text-sm flex items-center gap-1.5">
                    <Coins className="w-4 h-4" /> 週間ランキング報酬（倍率なし・基本ポイントで集計）
                  </div>
                  <div className="text-xs text-zinc-300">
                    {hasAnyWeeklyReward
                      ? settings.weekly_rewards
                          .filter((r) => r.amount > 0)
                          .map((r) => `${r.rank}位: ${r.amount.toLocaleString()}${currencyName}`)
                          .join(' / ')
                      : '「招待ポイント設定」タブから上位入賞者の報酬額を設定できます。'}
                  </div>
                  {payouts.length > 0 && (
                    <div className="text-xs text-emerald-300">
                      付与済み（{payouts.map((p) => `${p.rank}位:${who(p.user_id)}`).join('・')}）
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handlePayoutWeekly}
                  disabled={payingOut || payouts.length > 0 || !hasAnyWeeklyReward || !memberCheckAvailable}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-sm font-bold flex items-center gap-1.5"
                >
                  {payingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : <Coins className="w-4 h-4" />}
                  {payouts.length > 0 ? 'この週は付与済み' : '報酬を付与する'}
                </button>
              </div>
            )}
          </section>

          {/* ランキング表 */}
          <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold">
                  {mode === 'weekly' ? '週間ランキング' : mode === 'overall' ? '総合ランキング' : '招待ポイント一覧'}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {from || to ? `${from || '最初'} 〜 ${to || '現在'} の集計結果です。` : '全期間の集計結果です。'}
                  行を押すと招待した人の在籍状況・最終ロール・計算内訳を表示します。
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="名前・IDで絞り込み"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg pl-9 pr-3 py-1.5 text-sm"
                />
              </div>
            </div>

            {invitesLoading ? (
              <div className="py-10 flex justify-center text-zinc-500">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : filteredRankings.length === 0 ? (
              <p className="text-sm text-zinc-500 py-4">{rankings.length ? '一致するメンバーが見つかりません。' : '該当期間の招待データはありません。'}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-zinc-500">
                    <tr>
                      <th className="py-2 pr-2">順位</th>
                      <th className="py-2 pr-2">招待した人</th>
                      <th className="py-2 pr-2">ポイント</th>
                      <th className="py-2 pr-2">在籍成立（男女）</th>
                      <th className="py-2 pr-2">ロール内訳</th>
                      <th className="py-2 pr-2">脱退</th>
                      {mode === 'weekly' && <th className="py-2">予定報酬</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRankings.map((r) => {
                      const isOpen = openInviter === r.inviter_id;
                      const rewardAmt = rewardMap.get(r.rank) ?? 0;
                      return [
                        <tr
                          key={r.inviter_id}
                          className="border-t border-zinc-800 cursor-pointer hover:bg-zinc-800/40"
                          onClick={() => setOpenInviter(isOpen ? null : r.inviter_id)}
                        >
                          <td className="py-2.5 pr-2 font-bold">
                            <span
                              className={
                                r.rank === 1
                                  ? 'text-amber-300'
                                  : r.rank === 2
                                    ? 'text-zinc-200'
                                    : r.rank === 3
                                      ? 'text-orange-300'
                                      : 'text-zinc-500'
                              }
                            >
                              {r.rank}位
                            </span>
                          </td>
                          <td className="py-2.5 pr-2">
                            <button type="button" className="flex items-center gap-1 text-left">
                              {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                              <span>{who(r.inviter_id)}</span>
                            </button>
                          </td>
                          <td className="py-2.5 pr-2 font-bold text-amber-200">{fmtPt(r.points)}</td>
                          <td className="py-2.5 pr-2 text-xs text-zinc-300">
                            {r.active_established}人（男{r.active_male}・女{r.active_female}
                            {r.active_other ? `・他${r.active_other}` : ''}）
                          </td>
                          <td className="py-2.5 pr-2 text-xs text-zinc-400">
                            仮{r.provisional_count} / 本{r.main_count} / 落{r.downgrade_count}
                          </td>
                          <td className="py-2.5 pr-2 text-xs text-zinc-500">{r.left_established}人</td>
                          {mode === 'weekly' && (
                            <td className="py-2.5 text-xs text-sky-300">
                              {r.points > 0 && rewardAmt > 0 ? `${rewardAmt.toLocaleString()}${currencyName}` : '-'}
                            </td>
                          )}
                        </tr>,
                        isOpen && (
                          <tr key={`${r.inviter_id}-detail`}>
                            <td colSpan={mode === 'weekly' ? 7 : 6} className="bg-zinc-950 px-5 py-3">
                              <ul className="space-y-1.5">
                                {r.invitees.map((inv) => (
                                  <li key={inv.invitee_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                    <span className="w-24 text-zinc-500">{fmtDate(inv.established_at || inv.created_at)}</span>
                                    <span className="flex-1 min-w-[120px]">{who(inv.invitee_id)}</span>
                                    <span className="text-zinc-400">
                                      {STATUS_LABELS[inv.status] ?? inv.status}
                                      {inv.gender ? `・${GENDER_LABELS[inv.gender] ?? inv.gender}` : ''}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded border text-[11px] ${
                                        inv.final_role === 'left'
                                          ? 'border-zinc-700 text-zinc-500'
                                          : inv.final_role === 'main'
                                            ? 'border-emerald-700/60 text-emerald-300 bg-emerald-950/30'
                                            : inv.final_role === 'downgrade'
                                              ? 'border-rose-700/60 text-rose-300 bg-rose-950/30'
                                              : 'border-sky-700/60 text-sky-300 bg-sky-950/30'
                                      }`}
                                    >
                                      {FINAL_ROLE_LABELS[inv.final_role]}
                                    </span>
                                    <span className="w-28 text-right font-mono text-amber-200">
                                      {inv.status !== 'established' || !inv.in_server
                                        ? '0pt'
                                        : applyMultiplier
                                          ? `${inv.base_points}×${inv.multiplier} = ${fmtPt(inv.final_points)}`
                                          : fmtPt(inv.base_points)}
                                    </span>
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
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'settings' && (
        <div className="space-y-6">
          {settingsLoading ? (
            <div className="py-12 flex justify-center text-zinc-500">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          ) : (
            <>
              {/* 性別ごとの基本ポイント */}
              <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
                <div>
                  <h2 className="font-bold flex items-center gap-2">
                    <Users className="w-4 h-4 text-pink-400" /> 性別ごとの基本ポイント
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">在籍中の成立メンバー1人あたりの基本ポイントです（週間ランキングは倍率なしのこのポイントで集計されます）。</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <label className="space-y-1">
                    <span className="text-xs text-sky-400 font-bold">男性（pt）</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={settings.male_base_points}
                      onChange={(e) => setSettings((s) => ({ ...s, male_base_points: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-pink-400 font-bold">女性（pt）</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={settings.female_base_points}
                      onChange={(e) => setSettings((s) => ({ ...s, female_base_points: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-zinc-400 font-bold">その他（pt）</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={settings.other_base_points}
                      onChange={(e) => setSettings((s) => ({ ...s, other_base_points: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                </div>
              </section>

              {/* 最終ロールによる倍率 */}
              <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
                <div>
                  <h2 className="font-bold">最終ロールによる倍率（週間ランキングには反映しない）</h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    総合ランキングでは、基本ポイントに以下の倍率を掛けます。ロール判定は「基本・評価設定」のロール設定（評価落ち &gt; 本免 &gt; 仮免）を使います。
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <label className="space-y-1">
                    <span className="text-xs text-sky-300 font-bold">
                      仮免（×） {configuredRoles.provisional === 0 && <span className="text-zinc-500 font-normal">※既定</span>}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={settings.provisional_multiplier}
                      onChange={(e) => setSettings((s) => ({ ...s, provisional_multiplier: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-emerald-300 font-bold">
                      本免（×）{' '}
                      {configuredRoles.main === 0 && <span className="text-amber-400 font-normal">（基本・評価設定で未設定）</span>}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={settings.main_multiplier}
                      onChange={(e) => setSettings((s) => ({ ...s, main_multiplier: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-rose-300 font-bold">
                      評価落ち（×）{' '}
                      {configuredRoles.downgrade === 0 && <span className="text-amber-400 font-normal">（基本・評価設定で未設定）</span>}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={settings.downgrade_multiplier}
                      onChange={(e) => setSettings((s) => ({ ...s, downgrade_multiplier: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                </div>

                {/* 計算例プレビュー */}
                <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-3 text-xs">
                  <div className="font-bold text-zinc-300 mb-2">ポイント計算例（現在の設定）</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-1.5 gap-x-4 text-zinc-400">
                    <div>男性・仮免：{fmtPt(roundPoints(settings.male_base_points * settings.provisional_multiplier))}</div>
                    <div>女性・仮免：{fmtPt(roundPoints(settings.female_base_points * settings.provisional_multiplier))}</div>
                    <div>男性・本免：{fmtPt(roundPoints(settings.male_base_points * settings.main_multiplier))}</div>
                    <div>女性・本免：{fmtPt(roundPoints(settings.female_base_points * settings.main_multiplier))}</div>
                    <div>男性・評価落ち：{fmtPt(roundPoints(settings.male_base_points * settings.downgrade_multiplier))}</div>
                    <div>女性・評価落ち：{fmtPt(roundPoints(settings.female_base_points * settings.downgrade_multiplier))}</div>
                  </div>
                </div>
              </section>

              {/* イベント期間 & 総合優勝特別賞品 */}
              <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
                <div>
                  <h2 className="font-bold flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-amber-400" /> 総合ランキング期間・特別賞品
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">1ヶ月イベントなどの開始日〜終了日を設定すると、総合ランキングの初期集計期間として使われます。</p>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="space-y-1">
                    <span className="text-xs text-zinc-400">イベント開始日</span>
                    <input
                      type="date"
                      value={settings.event_start_date || ''}
                      onChange={(e) => setSettings((s) => ({ ...s, event_start_date: e.target.value || null }))}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <span className="pb-2 text-zinc-500">〜</span>
                  <label className="space-y-1">
                    <span className="text-xs text-zinc-400">イベント終了日</span>
                    <input
                      type="date"
                      value={settings.event_end_date || ''}
                      onChange={(e) => setSettings((s) => ({ ...s, event_end_date: e.target.value || null }))}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-xs text-zinc-400">総合優勝 特別賞品（内容）</span>
                    <input
                      type="text"
                      value={settings.overall_prize}
                      onChange={(e) => setSettings((s) => ({ ...s, overall_prize: e.target.value }))}
                      placeholder="例：豪華ギフト券＋限定ロール"
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs text-zinc-400">総合優勝ボーナス（{currencyName}）</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={settings.overall_bonus_amount}
                      onChange={(e) => setSettings((s) => ({ ...s, overall_bonus_amount: Math.max(0, Math.trunc(Number(e.target.value) || 0)) }))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                </div>
              </section>

              {/* 週間ランキング報酬 */}
              <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-bold flex items-center gap-2">
                      <Coins className="w-4 h-4 text-sky-400" /> 週間ランキング報酬（{currencyName}）
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">上位入賞者に付与するサーバー内通貨の金額です。</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((s) => {
                        const nextRank = s.weekly_rewards.reduce((m, r) => Math.max(m, r.rank), 0) + 1;
                        return { ...s, weekly_rewards: [...s.weekly_rewards, { rank: nextRank, amount: 0 }] };
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> 順位を追加
                  </button>
                </div>
                <div className="space-y-2">
                  {settings.weekly_rewards.map((tier, idx) => (
                    <div key={idx} className="flex items-center gap-3">
                      <label className="flex items-center gap-1.5 text-sm">
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={tier.rank}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              weekly_rewards: s.weekly_rewards.map((r, i) => (i === idx ? { ...r, rank: Math.trunc(Number(e.target.value) || 1) } : r)),
                            }))
                          }
                          className="w-16 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-center"
                        />
                        <span>位</span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={tier.amount}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            weekly_rewards: s.weekly_rewards.map((r, i) => (i === idx ? { ...r, amount: Math.max(0, Math.trunc(Number(e.target.value) || 0)) } : r)),
                          }))
                        }
                        className="w-40 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-sm"
                      />
                      <span className="text-sm text-zinc-400">{currencyName}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSettings((s) => ({ ...s, weekly_rewards: s.weekly_rewards.filter((_, i) => i !== idx) }))
                        }
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-950/30"
                        title="削除"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveSettings}
                  disabled={savingSettings}
                  className="px-6 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:opacity-50 font-bold text-sm flex items-center gap-2"
                >
                  {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  設定を保存する
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
