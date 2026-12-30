import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { challengeColosseum, getColosseumView, handleColosseumAction } from '@/lib/rpg/colosseumServer';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const r = await getColosseumView(c.pool, c.guildId, c.userId, rank, c.roles, downgraded);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json(r.view);
  } catch (e) {
    console.error('member rpg colosseum GET failed:', e);
    return jsonError('コロシアムの読み込みに失敗しました', 500);
  }
}

export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => ({}));
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    if (body?.action === 'auto') {
      const targetRank = typeof body?.rank_idx === 'number' ? body.rank_idx : undefined;
      const r = await challengeColosseum(c.pool, c.guildId, c.userId, rank, c.roles, downgraded, targetRank);
      if (!r.ok) return jsonError(r.error, r.status);
      return NextResponse.json({ success: true, view: r.view, match: r.match, promoted: r.promoted, message: r.message });
    }
    const r = await handleColosseumAction(c.pool, c.guildId, c.userId, rank, c.roles, downgraded, body ?? {});
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({
      success: true,
      view: r.view,
      match: r.match,
      promoted: r.promoted,
      finished: r.finished,
      message: r.message,
    });
  } catch (e) {
    console.error('member rpg colosseum POST failed:', e);
    return jsonError('コロシアムの処理に失敗しました', 500);
  }
}
