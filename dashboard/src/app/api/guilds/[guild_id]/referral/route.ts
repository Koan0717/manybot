import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { botRequest } from '@/lib/discordApi';
import { DEFAULT_REFERRAL_SETTINGS, parseReferralSettings, REFERRAL_SCHEMA } from '@/lib/referral';

/**
 * 招待と評価期間の設定・招待の一覧・パネル設置・招待の取り消し。
 * GET: 設定と招待の一覧 / POST: 設定を保存 / PUT: パネルを設置 / DELETE ?invitee_id=: 招待を取り消す（成立していたら延ばした日数を戻す）
 */

async function prepare(guildId: string) {
  const pool = await getPool(guildId);
  for (const sql of REFERRAL_SCHEMA) await pool.query(sql);
  return pool;
}

const fail = (where: string, error: any) => {
  console.error(`[referral] ${where} error:`, error);
  return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
};

/** メンバーの表示名。取れなければ空（画面では ID を出す） */
async function memberNames(guildId: string): Promise<Record<string, string>> {
  try {
    const members = await botRequest<any[]>(`/guilds/${guildId}/members?limit=1000`);
    return Object.fromEntries(members.map((m) => [String(m.user?.id), m.nick || m.user?.global_name || m.user?.username || '']));
  } catch {
    return {};
  }
}

export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const pool = await prepare(guildId);
    const s = (await pool.query(
      `SELECT enabled, mode, male_role_ids::text[] AS male_role_ids, female_role_ids::text[] AS female_role_ids,
         male_days, female_days, other_days, max_bonus_days, reward_enabled, reward_mode, reward_per_person, reward_milestones
       FROM referral_settings WHERE guild_id = $1::bigint`,
      [guildId]
    )).rows[0];
    const rows = (await pool.query(
      `SELECT invitee_id::text, inviter_id::text, status, gender, bonus_days, created_at, established_at FROM referrals
       WHERE guild_id = $1::bigint ORDER BY created_at DESC LIMIT 5000`,
      [guildId]
    )).rows;
    return NextResponse.json({
      settings: s ? {
        ...DEFAULT_REFERRAL_SETTINGS, ...s, male_role_ids: s.male_role_ids ?? [], female_role_ids: s.female_role_ids ?? [],
        reward_milestones: Array.isArray(s.reward_milestones) ? s.reward_milestones : [],
      } : DEFAULT_REFERRAL_SETTINGS,
      referrals: rows,
      rewards: Object.fromEntries((await pool.query(
        'SELECT inviter_id::text, SUM(amount)::int AS total FROM referral_rewards WHERE guild_id = $1::bigint GROUP BY inviter_id',
        [guildId]
      )).rows.map((r: any) => [r.inviter_id, Number(r.total)])),
      names: rows.length ? await memberNames(guildId) : {},
    });
  } catch (error) {
    return fail('GET', error);
  }
}

export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const { value, error } = parseReferralSettings(await request.json());
    if (!value) return NextResponse.json({ error }, { status: 400 });
    const pool = await prepare(guildId);
    await pool.query(
      `INSERT INTO referral_settings (guild_id, enabled, mode, male_role_ids, female_role_ids, male_days, female_days, other_days, max_bonus_days,
         reward_enabled, reward_mode, reward_per_person, reward_milestones)
       VALUES ($1::bigint, $2, $3, $4::bigint[], $5::bigint[], $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
       ON CONFLICT (guild_id) DO UPDATE SET enabled = EXCLUDED.enabled, mode = EXCLUDED.mode, male_role_ids = EXCLUDED.male_role_ids,
         female_role_ids = EXCLUDED.female_role_ids, male_days = EXCLUDED.male_days, female_days = EXCLUDED.female_days,
         other_days = EXCLUDED.other_days, max_bonus_days = EXCLUDED.max_bonus_days, reward_enabled = EXCLUDED.reward_enabled,
         reward_mode = EXCLUDED.reward_mode, reward_per_person = EXCLUDED.reward_per_person, reward_milestones = EXCLUDED.reward_milestones`,
      [guildId, value.enabled, value.mode, value.male_role_ids, value.female_role_ids, value.male_days, value.female_days, value.other_days,
        value.max_bonus_days, value.reward_enabled, value.reward_mode, value.reward_per_person, JSON.stringify(value.reward_milestones)]
    );
    return NextResponse.json({ success: true, settings: value });
  } catch (error) {
    return fail('POST', error);
  }
}

export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const channelId = String((await request.json())?.channel_id ?? '');
    if (!/^\d{15,25}$/.test(channelId)) return NextResponse.json({ error: 'チャンネルを選んでください' }, { status: 400 });
    const pool = await prepare(guildId);
    await pool.query('INSERT INTO panel_requests (guild_id, channel_id, panel_type) VALUES ($1, $2, $3)', [guildId, channelId, 'referral']);
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail('PUT', error);
  }
}

export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const inviteeId = new URL(request.url).searchParams.get('invitee_id') || '';
    const pool = await prepare(guildId);
    const row = (await pool.query(
      'DELETE FROM referrals WHERE guild_id = $1::bigint AND invitee_id = $2::bigint RETURNING inviter_id::text, status, bonus_days',
      [guildId, inviteeId]
    )).rows[0];
    if (!row) return NextResponse.json({ error: '招待が見つかりません' }, { status: 404 });
    let reverted = 0;
    if (row.status === 'established' && row.bonus_days > 0) {
      const res = await pool.query(
        `UPDATE evaluation_periods SET end_time = end_time - make_interval(days => $3) WHERE guild_id = $1::bigint AND user_id = $2::bigint`,
        [guildId, row.inviter_id, row.bonus_days]
      );
      if (res.rowCount) reverted = row.bonus_days;
    }
    // Bot に「招待の記録」ログへ書いてもらう（channel_id 0 は画面の無い依頼）
    await pool.query('INSERT INTO panel_requests (guild_id, channel_id, panel_type) VALUES ($1, $2, $3)',
      [guildId, 0, `referral_admin_cancel:${inviteeId}:${row.inviter_id}:${row.status}:${reverted}`]);
    return NextResponse.json({ success: true, reverted_days: reverted });
  } catch (error) {
    return fail('DELETE', error);
  }
}
