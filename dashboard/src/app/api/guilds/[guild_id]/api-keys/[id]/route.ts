import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { KEY_COLUMNS, MAX_KEY_MEMO, MAX_KEY_NAME, ensureApiSchema, toApiKeyJson } from '@/lib/apiKeys';

export const dynamic = 'force-dynamic';

type Ctx = { params: { guild_id: string; id: string } };

/** 名前・メモ・使う人・無効化を変える（有効期限とキー本体は変えられない。変えたいときは発行し直す） */
export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const guildId = params.guild_id;
    const id = Number(params.id);
    if (!Number.isInteger(id)) return NextResponse.json({ error: 'IDが不正です' }, { status: 400 });
    const body = await request.json().catch(() => ({}));

    const sets: string[] = [];
    const values: any[] = [guildId, id];
    if (body.name !== undefined) {
      const name = String(body.name).trim().slice(0, MAX_KEY_NAME);
      if (!name) return NextResponse.json({ error: '名前を入力してください' }, { status: 400 });
      values.push(name);
      sets.push(`name = $${values.length}`);
    }
    if (body.memo !== undefined) {
      values.push(String(body.memo).trim().slice(0, MAX_KEY_MEMO));
      sets.push(`memo = $${values.length}`);
    }
    if (body.user_id !== undefined) {
      const userId = String(body.user_id);
      if (!/^\d{15,25}$/.test(userId)) return NextResponse.json({ error: 'APIキーを使う人を選んでください' }, { status: 400 });
      values.push(userId);
      sets.push(`user_id = $${values.length}`);
    }
    if (body.revoked !== undefined) {
      values.push(!!body.revoked);
      sets.push(`revoked = $${values.length}`);
    }
    if (!sets.length) return NextResponse.json({ error: '変更する項目がありません' }, { status: 400 });

    const pool = await getPool(guildId);
    await ensureApiSchema(pool);
    const res = await pool.query(
      `UPDATE api_keys SET ${sets.join(', ')}, updated_at = NOW() WHERE guild_id = $1 AND id = $2 RETURNING ${KEY_COLUMNS}`,
      values
    );
    if (!res.rows[0]) return NextResponse.json({ error: 'APIキーが見つかりません' }, { status: 404 });
    return NextResponse.json({ item: toApiKeyJson(res.rows[0]) });
  } catch (e: any) {
    console.error('API key PATCH error:', e);
    return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const guildId = params.guild_id;
    const id = Number(params.id);
    if (!Number.isInteger(id)) return NextResponse.json({ error: 'IDが不正です' }, { status: 400 });
    const pool = await getPool(guildId);
    await ensureApiSchema(pool);
    await pool.query('DELETE FROM api_keys WHERE guild_id = $1 AND id = $2', [guildId, id]);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error('API key DELETE error:', e);
    return NextResponse.json({ error: e?.message || 'Internal Server Error' }, { status: 500 });
  }
}
