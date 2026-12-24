import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { getRaidView, handleRaidAction } from '@/lib/rpg/raidServer';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const r = await getRaidView(c.pool, c.guildId, c.userId, rank, c.roles, downgraded);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json(r.view);
  } catch (e) {
    console.error('member rpg raid GET failed:', e);
    return jsonError('討伐戦レイドの読み込みに失敗しました', 500);
  }
}

export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return jsonError('リクエストが不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const r = await handleRaidAction(c.pool, c.guildId, c.userId, rank, c.roles, downgraded, body);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, view: r.view, sim: r.sim, message: r.message });
  } catch (e) {
    console.error('member rpg raid POST failed:', e);
    return jsonError('討伐戦レイドの処理に失敗しました', 500);
  }
}
