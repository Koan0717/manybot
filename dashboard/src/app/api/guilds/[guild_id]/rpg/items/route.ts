import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { requireRpgAdminAccess } from '@/lib/rpg/adminAuth';
import { hideItemDef, listItemDefs, saveItemDef } from '@/lib/rpg/inventory';

export const dynamic = 'force-dynamic';

const fail = (e: any, where: string) => {
  console.error(`RPG items ${where} error:`, e);
  return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
};

/** GET /api/guilds/[guild_id]/rpg/items  品物の定義（非表示も含む） */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id, { allowRoles: ['shop'] });
    if (!access.ok) return access.response;
    return NextResponse.json({ items: await listItemDefs(pool, params.guild_id, { includeHidden: true }) });
  } catch (e) {
    return fail(e, 'GET');
  }
}

/** PUT /api/guilds/[guild_id]/rpg/items  { item }  追加・編集 */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const body = await request.json().catch(() => null);
    const item = await saveItemDef(pool, params.guild_id, body?.item);
    if (!item) return NextResponse.json({ error: '品物の内容が不正です（ID は半角英小文字・数字・_ の30文字まで、名前は20文字まで）' }, { status: 400 });
    return NextResponse.json({ success: true, item });
  } catch (e) {
    return fail(e, 'PUT');
  }
}

/** DELETE /api/guilds/[guild_id]/rpg/items?id=  非表示にする（持っている人の分は残る） */
export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const id = new URL(request.url).searchParams.get('id') ?? '';
    await hideItemDef(pool, params.guild_id, id);
    return NextResponse.json({ success: true });
  } catch (e) {
    return fail(e, 'DELETE');
  }
}
