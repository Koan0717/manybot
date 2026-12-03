import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import { loadRpgSettings, saveRpgAlloc } from '@/lib/rpg/server';
import { sanitizeAlloc } from '@/lib/rpg/stats';

export const dynamic = 'force-dynamic';

/**
 * PUT /api/member/guilds/[guild_id]/rpg/stats  { alloc: { hp, atk, mag, def } }
 * VC ポイントの振り分けを保存する。どれかを減らすときは振り直しの値段（鯖内通貨）がかかる。
 */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session } = access;
  const body = await request.json().catch(() => null);
  const alloc = sanitizeAlloc(body?.alloc);
  if (!alloc) return jsonError('振り分けが不正です', 400);
  try {
    const pool = await getPool(guildId);
    const settings = await loadRpgSettings(pool, guildId);
    if (!settings.is_enabled) return jsonError('RPGは現在遊べません', 403);
    const r = await saveRpgAlloc(pool, guildId, session.discord_id, alloc, settings);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, profile: r.profile, cost: r.cost, balance: r.balance });
  } catch (e) {
    console.error('member rpg stats PUT failed:', e);
    return jsonError('振り分けを保存できませんでした', 500);
  }
}
