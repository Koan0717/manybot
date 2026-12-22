import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { requireRpgAdminAccess } from '@/lib/rpg/adminAuth';
import { hideRecipe, listRecipes, saveRecipe } from '@/lib/rpg/craftServer';

export const dynamic = 'force-dynamic';

const fail = (e: any, where: string) => {
  console.error(`RPG recipes ${where} error:`, e);
  return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
};

/** GET /api/guilds/[guild_id]/rpg/recipes  レシピ（非表示も含む） */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    return NextResponse.json({ recipes: await listRecipes(pool, params.guild_id, { includeHidden: true }) });
  } catch (e) {
    return fail(e, 'GET');
  }
}

/** PUT /api/guilds/[guild_id]/rpg/recipes  { recipe }  追加・編集 */
export async function PUT(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const body = await request.json().catch(() => null);
    const recipe = await saveRecipe(pool, params.guild_id, body?.recipe);
    if (!recipe)
      return NextResponse.json(
        { error: 'レシピの内容が不正です（材料は素材だけ1〜6種類・各1〜99個、できる物は素材以外で1〜10個、ID は半角英小文字・数字・_）' },
        { status: 400 }
      );
    return NextResponse.json({ success: true, recipe });
  } catch (e) {
    return fail(e, 'PUT');
  }
}

/** DELETE /api/guilds/[guild_id]/rpg/recipes?id=  非表示にする（作った品物は残る） */
export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  try {
    const pool = await getPool(params.guild_id);
    const access = await requireRpgAdminAccess(request, pool, params.guild_id);
    if (!access.ok) return access.response;
    const id = new URL(request.url).searchParams.get('id') ?? '';
    await hideRecipe(pool, params.guild_id, id);
    return NextResponse.json({ success: true });
  } catch (e) {
    return fail(e, 'DELETE');
  }
}
