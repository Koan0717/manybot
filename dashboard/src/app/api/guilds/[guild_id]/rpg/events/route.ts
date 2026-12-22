import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { requireRpgAdminAccess } from '@/lib/rpg/adminAuth';
import { archiveEvent, listEvents, saveEvent } from '@/lib/rpg/events';

export const dynamic = 'force-dynamic';

const fail = (e: any, where: string) => {
  console.error(`RPG events ${where} error:`, e);
  return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
};

/** GET /api/guilds/[guild_id]/rpg/events  イベントの一覧（配った人数・受け取った人数つき） */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    return NextResponse.json({ events: await listEvents(pool, params.guild_id) });
  } catch (e) {
    return fail(e, 'GET');
  }
}

/** PUT /api/guilds/[guild_id]/rpg/events  { id?, event }  作る・直す */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const body = await request.json().catch(() => null);
    const id = typeof body?.id === 'string' && body.id ? body.id : null;
    const event = await saveEvent(pool, params.guild_id, id, body?.event);
    if (!event) return NextResponse.json({ error: 'イベントの内容が不正です（名前と、品物か通貨の報酬が必要です）' }, { status: 400 });
    return NextResponse.json({ success: true, event });
  } catch (e) {
    return fail(e, 'PUT');
  }
}

/** DELETE /api/guilds/[guild_id]/rpg/events?id=  終わったイベントとしてしまう（配った報酬は残る） */
export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const id = new URL(request.url).searchParams.get('id') ?? '';
    await archiveEvent(pool, params.guild_id, id);
    return NextResponse.json({ success: true });
  } catch (e) {
    return fail(e, 'DELETE');
  }
}
