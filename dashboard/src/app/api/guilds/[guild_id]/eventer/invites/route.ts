import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { botRequest } from '@/lib/discordApi';
import { isValidDateStr } from '@/lib/events';
import { REFERRAL_SCHEMA, summarizeInviters } from '@/lib/referral';

export const dynamic = 'force-dynamic';

async function memberNames(guildId: string): Promise<Record<string, string>> {
  try {
    const members = await botRequest<any[]>(`/guilds/${guildId}/members?limit=1000`);
    return Object.fromEntries(members.map((m) => [String(m.user?.id), m.nick || m.user?.global_name || m.user?.username || '']));
  } catch {
    return {};
  }
}

/**
 * GET /api/guilds/[guild_id]/eventer/invites?from=YYYY-MM-DD&to=YYYY-MM-DD
 * 招待ポイント管理用: 期間（日本時間）で絞り込んだ招待状況と、男女別の人数集計を返す。
 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const sp = new URL(request.url).searchParams;
    const from = sp.get('from') || '';
    const to = sp.get('to') || '';
    if (from && !isValidDateStr(from)) {
      return NextResponse.json({ error: '開始日は YYYY-MM-DD 形式で指定してください' }, { status: 400 });
    }
    if (to && !isValidDateStr(to)) {
      return NextResponse.json({ error: '終了日は YYYY-MM-DD 形式で指定してください' }, { status: 400 });
    }
    if (from && to && from > to) {
      return NextResponse.json({ error: '終了日は開始日以降にしてください' }, { status: 400 });
    }

    const pool = await getPool(guildId);
    for (const sql of REFERRAL_SCHEMA) await pool.query(sql);

    const conditions = ['guild_id = $1::bigint'];
    const values: any[] = [guildId];
    // 日本時間（Asia/Tokyo）の日付範囲で絞り込む（成立済みの場合は established_at、未成立は created_at を基準）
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
        `SELECT invitee_id::text, inviter_id::text, status, gender, bonus_days, created_at, established_at
         FROM referrals
         WHERE ${conditions.join(' AND ')}
         ORDER BY COALESCE(established_at, created_at) DESC
         LIMIT 5000`,
        values
      )
    ).rows;

    const rewardConditions = ['guild_id = $1::bigint'];
    const rewardValues: any[] = [guildId];
    if (from) {
      rewardValues.push(`${from}T00:00:00+09:00`);
      rewardConditions.push(`created_at >= $${rewardValues.length}::timestamptz`);
    }
    if (to) {
      rewardValues.push(`${to}T23:59:59.999+09:00`);
      rewardConditions.push(`created_at <= $${rewardValues.length}::timestamptz`);
    }
    const rewards = Object.fromEntries(
      (
        await pool.query(
          `SELECT inviter_id::text, SUM(amount)::int AS total
           FROM referral_rewards
           WHERE ${rewardConditions.join(' AND ')}
           GROUP BY inviter_id`,
          rewardValues
        )
      ).rows.map((r: any) => [r.inviter_id, Number(r.total)])
    );

    const inviters = summarizeInviters(rows, rewards);
    const totals = inviters.reduce(
      (acc, s) => ({
        established: acc.established + s.established,
        male: acc.male + s.male,
        female: acc.female + s.female,
        other: acc.other + s.other,
        pending: acc.pending + s.pending,
        approved: acc.approved + s.approved,
        reward: acc.reward + s.reward,
      }),
      { established: 0, male: 0, female: 0, other: 0, pending: 0, approved: 0, reward: 0 }
    );

    return NextResponse.json({
      from: from || null,
      to: to || null,
      totals,
      inviters,
      referrals: rows,
      names: rows.length ? await memberNames(guildId) : {},
    });
  } catch (error: any) {
    console.error('[eventer/invites] GET error:', error);
    return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
  }
}
