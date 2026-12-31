import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { fetchAllGuildMembers } from '@/lib/discordApi';
import { isValidDateStr } from '@/lib/events';
import { REFERRAL_SCHEMA } from '@/lib/referral';
import { loadRoleKinds } from '@/lib/memberRoles';
import { ensureEventerInviteSchema, loadEventerInviteSettings, summarizeEventerInvites } from '@/lib/eventerInvites';

export const dynamic = 'force-dynamic';

/**
 * POST /api/guilds/[guild_id]/eventer/payouts
 * 週間ランキングの上位入賞者へ、設定されたサーバー内通貨報酬を付与する。
 * 同一週（period_key = weekly:from_to）への二重付与は防止される。
 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const body = await request.json().catch(() => null);
    const from = String(body?.from || '').trim();
    const to = String(body?.to || '').trim();
    if (!isValidDateStr(from) || !isValidDateStr(to) || from > to) {
      return NextResponse.json({ error: '有効な開始日・終了日（YYYY-MM-DD）を指定してください' }, { status: 400 });
    }

    const periodKey = `weekly:${from}_${to}`;
    const pool = await getPool(guildId);
    for (const sql of REFERRAL_SCHEMA) await pool.query(sql);
    await ensureEventerInviteSchema(pool);

    const [settings, kinds] = await Promise.all([
      loadEventerInviteSettings(pool, guildId),
      loadRoleKinds(pool, guildId).catch(() => null),
    ]);

    const rewardMap = new Map<number, number>();
    for (const tier of settings.weekly_rewards) {
      if (tier.amount > 0) rewardMap.set(tier.rank, tier.amount);
    }
    if (rewardMap.size === 0) {
      return NextResponse.json({ error: '週間ランキング報酬の金額が設定されていません' }, { status: 400 });
    }

    const existing = await pool.query(
      'SELECT 1 FROM eventer_invite_payouts WHERE guild_id = $1::bigint AND period_key = $2 LIMIT 1',
      [guildId, periodKey]
    );
    if (existing.rows.length > 0) {
      return NextResponse.json({ error: 'この期間の週間ランキング報酬はすでに付与済みです' }, { status: 409 });
    }

    const members = await fetchAllGuildMembers(guildId);
    const currentMemberRoles = new Map<string, string[]>();
    for (const m of members) {
      const uid = String(m.user?.id ?? '');
      if (uid) currentMemberRoles.set(uid, Array.isArray(m.roles) ? m.roles : []);
    }

    const rows = (
      await pool.query(
        `SELECT invitee_id::text, inviter_id::text, status, gender, created_at, established_at
         FROM referrals
         WHERE guild_id = $1::bigint
           AND status = 'established'
           AND COALESCE(established_at, created_at) >= $2::timestamptz
           AND COALESCE(established_at, created_at) <= $3::timestamptz`,
        [guildId, `${from}T00:00:00+09:00`, `${to}T23:59:59.999+09:00`]
      )
    ).rows;

    // 週間ランキングは倍率なし（基本ポイントのみ）
    const { rankings } = summarizeEventerInvites(rows, currentMemberRoles, kinds, settings, false, true);
    const targets = rankings
      .filter((r) => r.points > 0 && rewardMap.has(r.rank))
      .map((r) => ({ user_id: r.inviter_id, rank: r.rank, points: r.points, amount: rewardMap.get(r.rank)! }));

    if (targets.length === 0) {
      return NextResponse.json({ error: '報酬対象となる入賞者（1pt以上）がいません' }, { status: 400 });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const t of targets) {
        await client.query(
          `INSERT INTO eventer_invite_payouts (guild_id, period_key, user_id, rank, points, amount, paid_by)
           VALUES ($1::bigint, $2, $3::bigint, $4, $5, $6, 'dashboard')`,
          [guildId, periodKey, t.user_id, t.rank, t.points, t.amount]
        );
        await client.query(
          `INSERT INTO users (guild_id, user_id, balance)
           VALUES ($1::bigint, $2::bigint, $3)
           ON CONFLICT (guild_id, user_id) DO UPDATE SET balance = users.balance + EXCLUDED.balance`,
          [guildId, t.user_id, t.amount]
        );
      }
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }

    return NextResponse.json({ period_key: periodKey, payouts: targets });
  } catch (error: any) {
    console.error('[eventer/payouts] POST error:', error);
    return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
  }
}
