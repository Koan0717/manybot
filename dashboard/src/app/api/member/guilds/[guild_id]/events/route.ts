import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { EVENTS_SCHEMA, formatEventRow, parseGuildEventInput } from '@/lib/events';
import { loadEventerInviteSettings } from '@/lib/eventerInvites';
import { requireGuildMember } from '@/lib/memberAuth';
import { isGuildEventStaff } from '@/lib/memberAdmin';
import { loadRoleKinds } from '@/lib/memberRoles';

export const dynamic = 'force-dynamic';

async function prepare(guildId: string) {
  const pool = await getPool(guildId);
  for (const sql of EVENTS_SCHEMA) await pool.query(sql);
  return pool;
}

/**
 * GET /api/member/guilds/[guild_id]/events
 * - イベンター統括・従業員・管理者は常に閲覧・編集可能（can_edit: true）
 * - 一般公開がONの場合、評価落ち以外の一般メンバーは閲覧のみ可能（can_edit: false）
 * - 評価落ちロール保持者・一般公開OFF時の一般メンバーには非表示（enabled: false）
 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, member } = access;
  try {
    const isStaff = await isGuildEventStaff(guildId, member);
    const pool = await prepare(guildId);

    if (!isStaff) {
      const [settings, kinds] = await Promise.all([
        loadEventerInviteSettings(pool, guildId).catch(() => ({ public_schedule_enabled: false })),
        loadRoleKinds(pool, guildId).catch(() => null),
      ]);
      const isDowngraded = Boolean(kinds && member.roles.some((rid) => kinds.downgradeIds.has(rid)));
      if (!settings.public_schedule_enabled || isDowngraded) {
        return NextResponse.json({ enabled: false, can_edit: false, events: [] });
      }
    }

    const res = await pool.query(
      `SELECT id, guild_id, title, description, event_date, start_time, end_time, location, color, created_by, created_at, updated_at
       FROM guild_events WHERE guild_id = $1::bigint
       ORDER BY event_date ASC, start_time ASC, id ASC`,
      [guildId]
    );
    return NextResponse.json({ enabled: true, can_edit: isStaff, events: res.rows.map(formatEventRow) });
  } catch (e) {
    console.error('[member/events] GET error:', e);
    return NextResponse.json({ error: 'イベントの取得に失敗しました' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, member, session } = access;
  try {
    if (!(await isGuildEventStaff(guildId, member))) {
      return NextResponse.json({ error: 'イベンター権限がありません' }, { status: 403 });
    }
    const { value, error } = parseGuildEventInput(await request.json());
    if (!value) return NextResponse.json({ error }, { status: 400 });
    const pool = await prepare(guildId);
    const res = await pool.query(
      `INSERT INTO guild_events (guild_id, title, description, event_date, start_time, end_time, location, color, created_by)
       VALUES ($1::bigint, $2, $3, $4::date, $5, $6, $7, $8, $9)
       RETURNING id, guild_id, title, description, event_date, start_time, end_time, location, color, created_by, created_at, updated_at`,
      [guildId, value.title, value.description, value.event_date, value.start_time, value.end_time, value.location, value.color, session.discord_id]
    );
    return NextResponse.json({ success: true, event: formatEventRow(res.rows[0]) });
  } catch (e) {
    console.error('[member/events] POST error:', e);
    return NextResponse.json({ error: 'イベントの追加に失敗しました' }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, member } = access;
  try {
    if (!(await isGuildEventStaff(guildId, member))) {
      return NextResponse.json({ error: 'イベンター権限がありません' }, { status: 403 });
    }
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
  } catch (e) {
    console.error('[member/events] PATCH error:', e);
    return NextResponse.json({ error: 'イベントの更新に失敗しました' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, member } = access;
  try {
    if (!(await isGuildEventStaff(guildId, member))) {
      return NextResponse.json({ error: 'イベンター権限がありません' }, { status: 403 });
    }
    const id = Number(new URL(request.url).searchParams.get('id'));
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'イベントIDが不正です' }, { status: 400 });
    const pool = await prepare(guildId);
    const res = await pool.query('DELETE FROM guild_events WHERE guild_id = $1::bigint AND id = $2::bigint RETURNING id', [guildId, id]);
    if (!res.rows[0]) return NextResponse.json({ error: 'イベントが見つかりません' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error('[member/events] DELETE error:', e);
    return NextResponse.json({ error: 'イベントの削除に失敗しました' }, { status: 500 });
  }
}
