'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Loader2, Search, Users } from 'lucide-react';
import { toast } from 'react-hot-toast';
import PageHeader from '@/components/PageHeader';
import EventCalendar from '@/components/EventCalendar';
import InviterTable from '../referral/InviterTable';
import type { GuildEvent, GuildEventInput } from '@/lib/events';
import type { InviterSummary } from '@/lib/referral';

type Tab = 'schedule' | 'invites';

interface InviteTotals {
  established: number;
  male: number;
  female: number;
  other: number;
  pending: number;
  approved: number;
  reward: number;
}

const EMPTY_TOTALS: InviteTotals = {
  established: 0,
  male: 0,
  female: 0,
  other: 0,
  pending: 0,
  approved: 0,
  reward: 0,
};

export default function EventerDashboardPage({ params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  const [tab, setTab] = useState<Tab>('schedule');

  // スケジュール管理
  const [events, setEvents] = useState<GuildEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);

  // 招待ポイント管理
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [totals, setTotals] = useState<InviteTotals>(EMPTY_TOTALS);
  const [inviters, setInviters] = useState<InviterSummary[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});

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

  const loadInvites = useCallback(
    async (f = from, t = to) => {
      setInvitesLoading(true);
      try {
        const sp = new URLSearchParams();
        if (f) sp.set('from', f);
        if (t) sp.set('to', t);
        const qs = sp.toString();
        const res = await fetch(`/api/guilds/${guildId}/eventer/invites${qs ? `?${qs}` : ''}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(data.error || '招待状況を取得できませんでした');
        setTotals(data.totals ?? EMPTY_TOTALS);
        setInviters(data.inviters ?? []);
        setNames(data.names ?? {});
      } catch (e: any) {
        toast.error(e.message || '招待状況を取得できませんでした');
      } finally {
        setInvitesLoading(false);
      }
    },
    [guildId, from, to]
  );

  useEffect(() => {
    loadEvents();
    loadInvites('', '');
  }, [guildId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreate = async (input: GuildEventInput) => {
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

  const handleUpdate = async (id: number, input: GuildEventInput) => {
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

  const handleDelete = async (id: number) => {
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

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        icon={CalendarDays}
        title="イベンター設定"
        subtitle="イベントのスケジュール管理と、期間・男女別の招待ポイント状況を確認できます。"
      />

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('schedule')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold border transition-colors ${
            tab === 'schedule'
              ? 'bg-pink-600/25 border-pink-500 text-white'
              : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
          }`}
        >
          <CalendarDays className="w-4 h-4" /> スケジュール管理
        </button>
        <button
          type="button"
          onClick={() => setTab('invites')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold border transition-colors ${
            tab === 'invites'
              ? 'bg-pink-600/25 border-pink-500 text-white'
              : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
          }`}
        >
          <Users className="w-4 h-4" /> 招待ポイント管理
        </button>
      </div>

      {tab === 'schedule' ? (
        <EventCalendar
          events={events}
          loading={eventsLoading}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
        />
      ) : (
        <div className="space-y-6">
          <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
            <h2 className="font-bold text-sm">期間で絞り込む（日本時間）</h2>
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
                onClick={() => loadInvites(from, to)}
                disabled={invitesLoading}
                className="px-4 py-2 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-sm font-bold flex items-center gap-1.5"
              >
                {invitesLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                集計する
              </button>
              <button
                type="button"
                onClick={() => {
                  setFrom('');
                  setTo('');
                  loadInvites('', '');
                }}
                disabled={invitesLoading}
                className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300"
              >
                全期間
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3">
                <div className="text-xs text-zinc-500">成立合計</div>
                <div className="text-2xl font-bold mt-1">{totals.established}人</div>
              </div>
              <div className="bg-zinc-950/80 border border-sky-900/60 rounded-xl p-3">
                <div className="text-xs text-sky-400">男性</div>
                <div className="text-2xl font-bold mt-1 text-sky-300">{totals.male}人</div>
              </div>
              <div className="bg-zinc-950/80 border border-pink-900/60 rounded-xl p-3">
                <div className="text-xs text-pink-400">女性</div>
                <div className="text-2xl font-bold mt-1 text-pink-300">{totals.female}人</div>
              </div>
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3">
                <div className="text-xs text-zinc-500">その他</div>
                <div className="text-2xl font-bold mt-1">{totals.other}人</div>
              </div>
            </div>
          </section>

          <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-bold">招待した人ごとの状況（男女別）</h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                {from || to ? `${from || '最初'} 〜 ${to || '現在'} の集計結果です。` : '全期間の集計結果です。'}行を押すと招待された人の詳細を表示します。
              </p>
            </div>
            {invitesLoading ? (
              <div className="py-10 flex justify-center text-zinc-500">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : (
              <InviterTable inviters={inviters} who={who} />
            )}
          </section>
        </div>
      )}
    </div>
  );
}
