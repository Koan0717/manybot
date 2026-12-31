'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import EventCalendar from '@/components/EventCalendar';
import { memberFetch } from '@/lib/memberClient';
import type { GuildEvent, GuildEventInput } from '@/lib/events';

/** メンバー画面（アクティビティ）のイベント開催日程タブ */
export default function EventerTab({ guildId }: { guildId: string }) {
  const [events, setEvents] = useState<GuildEvent[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await memberFetch(`/api/member/guilds/${guildId}/events`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'イベントを取得できませんでした');
      setEvents(data.events ?? []);
      setCanEdit(data.can_edit === true);
    } catch (e: any) {
      toast.error(e.message || 'イベントを取得できませんでした');
    } finally {
      setLoading(false);
    }
  }, [guildId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (input: GuildEventInput) => {
    const res = await memberFetch(`/api/member/guilds/${guildId}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'イベントを追加できませんでした');
    setEvents((prev) => [...prev, data.event].sort((a, b) => a.event_date.localeCompare(b.event_date) || a.start_time.localeCompare(b.start_time)));
    toast.success('イベントを追加しました');
  };

  const handleUpdate = async (id: number, input: GuildEventInput) => {
    const res = await memberFetch(`/api/member/guilds/${guildId}/events`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...input }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'イベントを更新できませんでした');
    setEvents((prev) =>
      prev.map((ev) => (ev.id === id ? data.event : ev)).sort((a, b) => a.event_date.localeCompare(b.event_date) || a.start_time.localeCompare(b.start_time))
    );
    toast.success('イベントを更新しました');
  };

  const handleDelete = async (id: number) => {
    const res = await memberFetch(`/api/member/guilds/${guildId}/events?id=${id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(data.error || 'イベントを削除できませんでした');
      return;
    }
    setEvents((prev) => prev.filter((ev) => ev.id !== id));
    toast.success('イベントを削除しました');
  };

  return (
    <EventCalendar
      events={events}
      loading={loading}
      readOnly={!canEdit}
      onCreate={handleCreate}
      onUpdate={handleUpdate}
      onDelete={handleDelete}
    />
  );
}
