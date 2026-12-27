import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { isSnowflake } from '@/lib/memberAuth';
import { requireRpgAdminAccess } from '@/lib/rpg/adminAuth';
import { deleteRpgSave, listRpgPlayers, loadRpgSettings, setRpgPlayerLevel } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** GET /api/guilds/[guild_id]/rpg/players  プレイヤー一覧（進行度・報酬の受け取り） */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    return NextResponse.json({ players: await listRpgPlayers(pool, params.guild_id) });
  } catch (error: any) {
    console.error('RPG players GET error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}

/**
 * DELETE /api/guilds/[guild_id]/rpg/players?user_id=...  そのプレイヤーのセーブデータを消す。
 * 受け取り済みの報酬の記録は残す（やり直しで同じ報酬を何度も受け取れないように）
 */
export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const userId = new URL(request.url).searchParams.get('user_id');
    if (!isSnowflake(userId)) return NextResponse.json({ error: 'user_id が不正です' }, { status: 400 });
    await deleteRpgSave(pool, params.guild_id, userId);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('RPG players DELETE error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}

/**
 * PATCH /api/guilds/[guild_id]/rpg/players  プレイヤーの RPG レベルを直接変更する。
 * そのレベルまでに解放される派閥魔法（光・炎）も返却する。
 */
export async function PATCH(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const body = await request.json().catch(() => ({}));
    const userId = typeof body?.user_id === 'string' ? body.user_id : '';
    if (!isSnowflake(userId)) return NextResponse.json({ error: 'user_id が不正です' }, { status: 400 });
    const settings = await loadRpgSettings(pool, params.guild_id);
    const result = await setRpgPlayerLevel(pool, params.guild_id, userId, Number(body?.level), settings);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({
      success: true,
      level: result.level,
      unlocked_faction_spells: result.unlocked_faction_spells.map((s) => ({ id: s.id, level: s.level, name: s.name })),
    });
  } catch (error: any) {
    console.error('RPG players PATCH error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
