/**
 * イベンター用のスケジュール（カレンダー）と、招待の期間・性別別集計。
 */

export interface GuildEvent {
  id: number;
  guild_id: string;
  title: string;
  description: string;
  event_date: string; // YYYY-MM-DD
  start_time: string; // HH:MM or ''
  end_time: string; // HH:MM or ''
  location: string;
  color: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface GuildEventInput {
  title: string;
  description: string;
  event_date: string;
  start_time: string;
  end_time: string;
  location: string;
  color: string;
}

export const EVENT_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899'] as const;

export const EVENTS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS guild_events (
    id BIGSERIAL PRIMARY KEY,
    guild_id BIGINT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    event_date DATE NOT NULL,
    start_time TEXT NOT NULL DEFAULT '',
    end_time TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#ec4899',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE INDEX IF NOT EXISTS guild_events_guild_date_idx ON guild_events (guild_id, event_date)',
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidDateStr(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function parseGuildEventInput(body: any): { value?: GuildEventInput; error?: string } {
  const title = String(body?.title ?? '').trim();
  if (!title) return { error: 'イベント名を入力してください' };
  if (title.length > 100) return { error: 'イベント名は100文字以内で入力してください' };

  const event_date = String(body?.event_date ?? '').trim();
  if (!isValidDateStr(event_date)) return { error: '日付は YYYY-MM-DD 形式で入力してください' };

  const start_time = String(body?.start_time ?? '').trim();
  const end_time = String(body?.end_time ?? '').trim();
  if (start_time && !TIME_RE.test(start_time)) return { error: '開始時刻は HH:MM 形式で入力してください' };
  if (end_time && !TIME_RE.test(end_time)) return { error: '終了時刻は HH:MM 形式で入力してください' };
  if (start_time && end_time && start_time > end_time) return { error: '終了時刻は開始時刻以降にしてください' };

  const description = String(body?.description ?? '').trim().slice(0, 1000);
  const location = String(body?.location ?? '').trim().slice(0, 100);
  const rawColor = String(body?.color ?? '').trim();
  const color = COLOR_RE.test(rawColor) ? rawColor : '#ec4899';

  return { value: { title, description, event_date, start_time, end_time, location, color } };
}

export function formatEventRow(row: any): GuildEvent {
  const rawDate = row.event_date;
  const event_date =
    rawDate instanceof Date
      ? `${rawDate.getFullYear()}-${String(rawDate.getMonth() + 1).padStart(2, '0')}-${String(rawDate.getDate()).padStart(2, '0')}`
      : String(rawDate ?? '').slice(0, 10);
  return {
    id: Number(row.id),
    guild_id: String(row.guild_id),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    event_date,
    start_time: String(row.start_time ?? ''),
    end_time: String(row.end_time ?? ''),
    location: String(row.location ?? ''),
    color: String(row.color ?? '#ec4899'),
    created_by: String(row.created_by ?? ''),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at ?? ''),
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at ?? ''),
  };
}
