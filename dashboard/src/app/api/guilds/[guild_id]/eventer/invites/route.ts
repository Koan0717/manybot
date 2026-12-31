import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { fetchAllGuildMembers } from '@/lib/discordApi';
import { isValidDateStr } from '@/lib/events';
import { REFERRAL_SCHEMA } from '@/lib/referral';
import { loadRoleKinds } from '@/lib/memberRoles';
import {
  ensureEventerInviteSchema,
  getWeekRangeJst,
  loadEventerInviteSettings,
  summarizeEventerInvites,
} from '@/lib/eventerInvites';

export const dynamic = 'force-dynamic';

/**
 * GET /api/guilds/[guild_id]/eventer/invites?mode=overall|weekly|custom&from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * 集計ルール:
 * - サーバーに現在在籍している成立メンバーのみポイント集計対象（脱退済みは対象外）
 * - mode=overall: 最終ロール倍率あり（総合ランキング）
 * - mode=weekly: 最終ロール倍率なし（週間ランキング）
 * - mode=custom: 指定期間で倍率あり（参考表示）
 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const sp = new URL(request.url).searchParams;
    const rawMode = sp.get('mode');
    const mode: 'overall' | 'weekly' | 'custom' =
      rawMode === 'weekly' ? 'weekly' : rawMode === 'custom' ? 'custom' : 'overall';

    let from = sp.get('from') || '';
    let to = sp.get('to') || '';
    if (from && !isValidDateStr(from)) {
      return NextResponse.json({ error: '開始日は YYYY-MM-DD 形式で指定してください' }, { status: 400 });
    }
    if (to && !isValidDateStr(to)) {
      return NextResponse.json({ error: '終了日は YYYY-MM-DD 形式で指定してください' }, { status: 400 });
    }

    const pool = await getPool(guildId);
    for (const sql of REFERRAL_SCHEMA) await pool.query(sql);
    await ensureEventerInviteSchema(pool);

    const [settings, kinds] = await Promise.all([
      loadEventerInviteSettings(pool, guildId),
      loadRoleKinds(pool, guildId).catch(() => null),
    ]);

    // モードに応じたデフォルト期間（未指定時）
    if (mode === 'weekly' && !from && !to) {
      const week = getWeekRangeJst();
      from = week.from;
      to = week.to;
    } else if (mode === 'overall' && !from && !to) {
      from = settings.event_start_date || '';
      to = settings.event_end_date || '';
    }

    if (from && to && from > to) {
      return NextResponse.json({ error: '終了日は開始日以降にしてください' }, { status: 400 });
    }

    const conditions = ['guild_id = $1::bigint'];
    const values: any[] = [guildId];
    if (from) {
      values.push(`${from}T00:00:00+09:00`);
      conditions.push(`COALESCE(established_at, created_at) >= $${values.length}::timestamptz`);
    }
    if (to) {
      values.push(`${to}T23:59:59.999+09:00`);
      conditions.push(`COALESCE(established_at, created_at) <= $${values.length}::timestamptz`);
    }

    const rows = (
      await pool.query(
        `SELECT invitee_id::text, inviter_id::text, status, gender, created_at, established_at
         FROM referrals
         WHERE ${conditions.join(' AND ')}
         ORDER BY COALESCE(established_at, created_at) DESC
         LIMIT 5000`,
        values
      )
    ).rows;

    // 現在のサーバーメンバー一覧を取得（在籍判定 & 最終ロール判定 & 表示名）
    let memberCheckAvailable = false;
    const currentMemberRoles = new Map<string, string[]>();
    const names: Record<string, string> = {};
    try {
      const members = await fetchAllGuildMembers(guildId);
      memberCheckAvailable = true;
      for (const m of members) {
        const uid = String(m.user?.id ?? '');
        if (!uid) continue;
        currentMemberRoles.set(uid, Array.isArray(m.roles) ? m.roles : []);
        names[uid] = m.nick || m.user?.global_name || m.user?.username || '';
      }
    } catch (e) {
      console.error('[eventer/invites] fetchAllGuildMembers failed:', e);
    }

    const applyMultiplier = mode !== 'weekly';
    const { rankings, totals, details } = summarizeEventerInvites(
      rows,
      currentMemberRoles,
      kinds,
      settings,
      applyMultiplier,
      memberCheckAvailable
    );

    const periodKey = mode === 'weekly' && from && to ? `weekly:${from}_${to}` : mode === 'overall' ? `overall:${from || 'start'}_${to || 'end'}` : null;
    let payouts: any[] = [];
    if (periodKey) {
      const pRes = await pool.query(
        `SELECT user_id::text, rank, points, amount, paid_by, paid_at
         FROM eventer_invite_payouts
         WHERE guild_id = $1::bigint AND period_key = $2
         ORDER BY rank ASC`,
        [guildId, periodKey]
      );
      payouts = pRes.rows;
    }

    return NextResponse.json({
      mode,
      apply_multiplier: applyMultiplier,
      from: from || null,
      to: to || null,
      period_key: periodKey,
      member_check_available: memberCheckAvailable,
      settings,
      totals,
      rankings,
      referrals: details,
      names,
      payouts,
    });
  } catch (error: any) {
    console.error('[eventer/invites] GET error:', error);
    return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
  }
}
