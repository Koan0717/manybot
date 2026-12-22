import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { loadCasinoSettings } from '@/lib/casino/settings';
import { applyRpgSettingsUpdate, requireRpgAdminAccess } from '@/lib/rpg/adminAuth';
import { saveRpgSettings } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** GET /api/guilds/[guild_id]/rpg  RPG設定（と通貨名） */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const casino = await loadCasinoSettings(pool, params.guild_id).catch(() => null);
    return NextResponse.json({
      settings: access.settings,
      currency_name: casino?.currencyName ?? 'コイン',
      can_toggle_enabled: access.isSuperAdmin,
    });
  } catch (error: any) {
    console.error('RPG settings GET error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}

/** POST /api/guilds/[guild_id]/rpg  RPG設定を保存する */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return NextResponse.json({ error: '内容が不正です' }, { status: 400 });
    const settings = await saveRpgSettings(
      pool,
      params.guild_id,
      applyRpgSettingsUpdate(access.settings, body as Record<string, unknown>, access.isSuperAdmin)
    );
    return NextResponse.json({ success: true, settings });
  } catch (error: any) {
    console.error('RPG settings POST error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
