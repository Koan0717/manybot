import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import { loadPlayerCharacter, loadRpgSettings, savePlayerCharacter } from '@/lib/rpg/server';

export const dynamic = 'force-dynamic';

/** GET /api/member/guilds/[guild_id]/rpg/avatar  自分のキャラ（マイキャラ）と、変えられるかどうか */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session } = access;
  try {
    const pool = await getPool(guildId);
    const settings = await loadRpgSettings(pool, guildId);
    const allowed = settings.is_enabled && settings.allow_custom_avatar;
    return NextResponse.json({ allowed, avatar: allowed ? await loadPlayerCharacter(pool, guildId, session.discord_id) : null });
  } catch (e) {
    console.error('member rpg avatar GET failed:', e);
    return jsonError('マイキャラを取得できませんでした', 500);
  }
}

/** PUT /api/member/guilds/[guild_id]/rpg/avatar  { character }  マイキャラを保存（中身が空なら消す） */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session } = access;
  const body = await request.json().catch(() => null);
  try {
    const pool = await getPool(guildId);
    const settings = await loadRpgSettings(pool, guildId);
    if (!settings.is_enabled || !settings.allow_custom_avatar) return jsonError('このサーバーではマイキャラを変えられません', 403);
    const avatar = await savePlayerCharacter(pool, guildId, session.discord_id, body?.character);
    return NextResponse.json({ success: true, avatar });
  } catch (e) {
    console.error('member rpg avatar PUT failed:', e);
    return jsonError('マイキャラを保存できませんでした', 500);
  }
}

/** DELETE /api/member/guilds/[guild_id]/rpg/avatar  マイキャラを消して、属性ごとの見た目に戻す */
export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session } = access;
  try {
    const pool = await getPool(guildId);
    await savePlayerCharacter(pool, guildId, session.discord_id, null);
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error('member rpg avatar DELETE failed:', e);
    return jsonError('マイキャラを消せませんでした', 500);
  }
}
