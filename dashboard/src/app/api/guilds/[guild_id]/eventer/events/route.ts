import { NextResponse } from 'next/server';
import { getRequestSession } from '@/lib/auth';
import { getPool } from '@/lib/db';
import { EVENTS_SCHEMA, formatEventRow, parseGuildEventInput } from '@/lib/events';

export const dynamic = 'force-dynamic';

async function prepare(guildId: string) {
  const pool = await getPool(guildId);
  for (const sql of EVENTS_SCHEMA) await pool.query(sql);
  return pool;
}

const fail = (where: string, error: any) => {
  console.error(`[eventer/events] ${where} error:`, error);
  return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
};

/**
 * ダッシュボード用: イベントスケジュール管理 API
 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const pool = await prepare(guildId);
    const res = await pool.query(
      `SELECT id, guild_id, title, description, event_date, start_time, end_time, location, color, created_by, created_at, updated_at
       FROM guild_events WHERE guild_id = $1::bigint
       ORDER BY event_date ASC, start_time ASC, id ASC`,
      [guildId]
    );
    return NextResponse.json({ events: res.rows.map(formatEventRow) });
  } catch (error) {
    return fail('GET', error);
  }
}

export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const { value, error } = parseGuildEventInput(await request.json());
    if (!value) return NextResponse.json({ error }, { status: 400 });
    const session = await getRequestSession(request);
    const createdBy = session?.discord_id || session?.username || '';
    const pool = await prepare(guildId);
    const res = await pool.query(
      `INSERT INTO guild_events (guild_id, title, description, event_date, start_time, end_time, location, color, created_by)
       VALUES ($1::bigint, $2, $3, $4::date, $5, $6, $7, $8, $9)
       RETURNING id, guild_id, title, description, event_date, start_time, end_time, location, color, created_by, created_at, updated_at`,
      [guildId, value.title, value.description, value.event_date, value.start_time, value.end_time, value.location, value.color, createdBy]
    );
    return NextResponse.json({ success: true, event: formatEventRow(res.rows[0]) });
  } catch (error) {
    return fail('POST', error);
  }
}

export async function PATCH(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const body = await request.json();
    const id = Number(body?.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'イベントIDが不正です' }, { status: 400 });
    const { value, error } = parseGuildEventInput(body);
    if (!value) return NextResponse.json({ error }, { status: 400 });
    const pool = await prepare(guildId);
    const res = await pool.query(
      `UPDATE guild_events
       SET title = $3, description = $4, event_date = $5::date, start_time = $6, end_time = $7, location = $8, color = $9, updated_at = NOW()
       WHERE guild_id = $1::bigint AND id = $2::bigint
       RETURNING id, guild_id, title, description, event_date, start_time, end_time, location, color, created_by, created_at, updated_at`,
      [guildId, id, value.title, value.description, value.event_date, value.start_time, value.end_time, value.location, value.color]
    );
    if (!res.rows[0]) return NextResponse.json({ error: 'イベントが見つかりません' }, { status: 404 });
    return NextResponse.json({ success: true, event: formatEventRow(res.rows[0]) });
  } catch (error) {
    return fail('PATCH', error);
  }
}

export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const id = Number(new URL(request.url).searchParams.get('id'));
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'イベントIDが不正です' }, { status: 400 });
    const pool = await prepare(guildId);
    const res = await pool.query('DELETE FROM guild_events WHERE guild_id = $1::bigint AND id = $2::bigint RETURNING id', [guildId, id]);
    if (!res.rows[0]) return NextResponse.json({ error: 'イベントが見つかりません' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail('DELETE', error);
  }
}
