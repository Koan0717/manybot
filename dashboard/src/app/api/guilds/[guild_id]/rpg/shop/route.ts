import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { requireRpgAdminAccess } from '@/lib/rpg/adminAuth';
import { deleteListing, listShop, saveListing } from '@/lib/rpg/shop';

export const dynamic = 'force-dynamic';

const fail = (e: any, where: string) => {
  console.error(`RPG shop ${where} error:`, e);
  return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
};

/** GET /api/guilds/[guild_id]/rpg/shop  出品の一覧（非表示も含む） */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id, { allowRoles: ['shop'] });
    if (!access.ok) return access.response;
    return NextResponse.json({ listings: await listShop(pool, params.guild_id, { includeHidden: true }) });
  } catch (e) {
    return fail(e, 'GET');
  }
}

/** PUT /api/guilds/[guild_id]/rpg/shop  { id?, listing }  追加（id なし）・編集 */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id, { allowRoles: ['shop'] });
    if (!access.ok) return access.response;
    const body = await request.json().catch(() => null);
    const id = typeof body?.id === 'string' && body.id ? body.id : null;
    const listing = await saveListing(pool, params.guild_id, id, body?.listing);
    if (!listing) return NextResponse.json({ error: '出品の内容が不正です' }, { status: 400 });
    return NextResponse.json({ success: true, listing });
  } catch (e) {
    return fail(e, 'PUT');
  }
}

/** DELETE /api/guilds/[guild_id]/rpg/shop?id=  出品をやめる */
export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id, { allowRoles: ['shop'] });
    if (!access.ok) return access.response;
    const id = new URL(request.url).searchParams.get('id') ?? '';
    await deleteListing(pool, params.guild_id, id);
    return NextResponse.json({ success: true });
  } catch (e) {
    return fail(e, 'DELETE');
  }
}
