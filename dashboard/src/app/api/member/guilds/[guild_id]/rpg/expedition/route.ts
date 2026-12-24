import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/memberAuth';
import { getExpeditionView, handleExpeditionAction } from '@/lib/rpg/expeditionServer';
import { rpgMember } from '@/lib/rpg/memberApi';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const r = await getExpeditionView(c.pool, c.guildId, c.userId, rank, c.roles, downgraded);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json(r.view);
  } catch (e) {
    console.error('member rpg expedition GET failed:', e);
    return jsonError('秘境探索の読み込みに失敗しました', 500);
  }
}

export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return jsonError('リクエストが不正です', 400);
  try {
    const c = await rpgMember(request, params.guild_id);
    if (!c.ok) return c.response;
    const [rank, downgraded] = await Promise.all([c.rank(), c.downgraded()]);
    const r = await handleExpeditionAction(c.pool, c.guildId, c.userId, rank, c.roles, downgraded, body);
    if (!r.ok) return jsonError(r.error, r.status);
    return NextResponse.json({ success: true, view: r.view, reward: r.reward, message: r.message });
  } catch (e) {
    console.error('member rpg expedition POST failed:', e);
    return jsonError('秘境探索の処理に失敗しました', 500);
  }
}
