import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { ensureEventerInviteSchema, loadEventerInviteSettings, parseEventerInviteSettings } from '@/lib/eventerInvites';
import { loadRoleSettingIds } from '@/lib/memberRoles';

export const dynamic = 'force-dynamic';

/**
 * GET /api/guilds/[guild_id]/eventer/settings
 * イベンター招待ポイント設定（男女別基本pt、最終ロール倍率、イベント期間、週間報酬、総合特別賞品）を取得する。
 */
export async function GET(_request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const pool = await getPool(guildId);
    const [settings, roleIds, currencyRes] = await Promise.all([
      loadEventerInviteSettings(pool, guildId),
      loadRoleSettingIds(pool, guildId).catch(() => ({ new: [], main: [], sub: [], downgrade: [], violator: [] })),
      pool.query("SELECT setting_value FROM bot_settings WHERE guild_id = $1 AND setting_key = 'CURRENCY_NAME'", [guildId]).catch(() => ({ rows: [] })),
    ]);

    let currencyName = 'コイン';
    const raw = currencyRes.rows[0]?.setting_value;
    if (typeof raw === 'string' && raw !== '') {
      try {
        const parsed = JSON.parse(raw);
        currencyName = typeof parsed === 'string' || typeof parsed === 'number' ? String(parsed) : raw;
      } catch {
        currencyName = raw;
      }
    }

    return NextResponse.json({
      settings,
      currency_name: currencyName,
      configured_roles: {
        provisional: roleIds.new.length,
        main: roleIds.main.length,
        downgrade: roleIds.downgrade.length,
      },
    });
  } catch (error: any) {
    console.error('[eventer/settings] GET error:', error);
    return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
  }
}

/**
 * PUT /api/guilds/[guild_id]/eventer/settings
 * イベンター招待ポイント設定を保存する。
 */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const body = await request.json().catch(() => null);
    const parsed = parseEventerInviteSettings(body);
    if (!parsed.value) {
      return NextResponse.json({ error: parsed.error || '入力内容が不正です' }, { status: 400 });
    }
    const v = parsed.value;
    const pool = await getPool(guildId);
    await ensureEventerInviteSchema(pool);
    await pool.query(
      `INSERT INTO eventer_invite_settings (
        guild_id,
        male_base_points,
        female_base_points,
        other_base_points,
        provisional_multiplier,
        main_multiplier,
        downgrade_multiplier,
        event_start_date,
        event_end_date,
        weekly_rewards,
        overall_prize,
        overall_bonus_amount,
        public_schedule_enabled,
        updated_at
      ) VALUES ($1::bigint, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, NOW())
      ON CONFLICT (guild_id) DO UPDATE SET
        male_base_points = EXCLUDED.male_base_points,
        female_base_points = EXCLUDED.female_base_points,
        other_base_points = EXCLUDED.other_base_points,
        provisional_multiplier = EXCLUDED.provisional_multiplier,
        main_multiplier = EXCLUDED.main_multiplier,
        downgrade_multiplier = EXCLUDED.downgrade_multiplier,
        event_start_date = EXCLUDED.event_start_date,
        event_end_date = EXCLUDED.event_end_date,
        weekly_rewards = EXCLUDED.weekly_rewards,
        overall_prize = EXCLUDED.overall_prize,
        overall_bonus_amount = EXCLUDED.overall_bonus_amount,
        public_schedule_enabled = EXCLUDED.public_schedule_enabled,
        updated_at = NOW()`,
      [
        guildId,
        v.male_base_points,
        v.female_base_points,
        v.other_base_points,
        v.provisional_multiplier,
        v.main_multiplier,
        v.downgrade_multiplier,
        v.event_start_date,
        v.event_end_date,
        JSON.stringify(v.weekly_rewards),
        v.overall_prize,
        v.overall_bonus_amount,
        v.public_schedule_enabled,
      ]
    );
    return NextResponse.json({ settings: v });
  } catch (error: any) {
    console.error('[eventer/settings] PUT error:', error);
    return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
  }
}
