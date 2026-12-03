import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { loadCasinoSettings } from '@/lib/casino/settings';
import { loadRpgSettings, saveRpgSettings } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** GET /api/guilds/[guild_id]/rpg  RPG設定（と通貨名） */
export async function GET(_request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const [settings, casino] = await Promise.all([
      loadRpgSettings(pool, params.guild_id),
      loadCasinoSettings(pool, params.guild_id).catch(() => null),
    ]);
    return NextResponse.json({ settings, currency_name: casino?.currencyName ?? 'コイン' });
  } catch (error: any) {
    console.error('RPG settings GET error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}

/** POST /api/guilds/[guild_id]/rpg  RPG設定を保存する */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return NextResponse.json({ error: '内容が不正です' }, { status: 400 });
    const pool = await getPool(params.guild_id);
    const settings = await saveRpgSettings(pool, params.guild_id, body);
    return NextResponse.json({ success: true, settings });
  } catch (error: any) {
    console.error('RPG settings POST error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
