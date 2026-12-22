import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { isSnowflake } from '@/lib/memberAuth';
import { requireRpgAdminAccess } from '@/lib/rpg/adminAuth';
import { isRpgNpcKey, listPlayerCharacters, loadNpcCharacters, saveNpcCharacter, savePlayerCharacter } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** GET /api/guilds/[guild_id]/rpg/characters  NPC の上書きと、メンバーのマイキャラ */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const [npcs, players] = await Promise.all([loadNpcCharacters(pool, params.guild_id), listPlayerCharacters(pool, params.guild_id)]);
    return NextResponse.json({ npcs, players });
  } catch (error: any) {
    console.error('RPG characters GET error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}

/** PUT /api/guilds/[guild_id]/rpg/characters  { key, character }  NPC の見た目・名前を変える */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const body = await request.json().catch(() => null);
    const key = String(body?.key ?? '');
    if (!isRpgNpcKey(key)) return NextResponse.json({ error: 'キャラクターが不正です' }, { status: 400 });
    const character = await saveNpcCharacter(pool, params.guild_id, key, body?.character);
    return NextResponse.json({ success: true, character });
  } catch (error: any) {
    console.error('RPG characters PUT error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}

/**
 * DELETE /api/guilds/[guild_id]/rpg/characters?key=...      NPC を元に戻す
 * DELETE /api/guilds/[guild_id]/rpg/characters?user_id=...  メンバーのマイキャラを消す（不適切な画像など）
 */
export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const sp = new URL(request.url).searchParams;
    const key = sp.get('key');
    const userId = sp.get('user_id');
    if (key && isRpgNpcKey(key)) await saveNpcCharacter(pool, params.guild_id, key, null);
    else if (isSnowflake(userId)) await savePlayerCharacter(pool, params.guild_id, userId, null);
    else return NextResponse.json({ error: 'key か user_id を指定してください' }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('RPG characters DELETE error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
