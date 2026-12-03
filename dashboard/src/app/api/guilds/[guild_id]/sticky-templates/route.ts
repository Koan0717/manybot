import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { botRequest } from '@/lib/discordApi';
import { parseStickyTemplate, removeRequestType } from '@/lib/stickyTemplates';

/**
 * テンプレ設定（固定テンプレート）の一覧・保存・削除。
 * 保存・削除したら panel_requests で Bot に知らせ、Bot が数秒以内にチャンネルへ出し直す（消す）。
 */

async function ensureColumns(pool: any) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sticky_templates (
      channel_id BIGINT PRIMARY KEY,
      title TEXT,
      content TEXT,
      last_message_id BIGINT,
      last_text_message_id BIGINT
    )
  `);
  for (const col of ['guild_id BIGINT', 'panel_description TEXT', 'panel_color TEXT', 'last_panel_message_id BIGINT']) {
    await pool.query(`ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS ${col}`);
  }
}

/** このサーバーのチャンネルID。取れなかったら null（Bot のトークン未設定など） */
async function guildChannelIds(guildId: string): Promise<Set<string> | null> {
  try {
    const channels = await botRequest<{ id: string }[]>(`/guilds/${guildId}/channels`);
    return new Set(channels.map((c) => String(c.id)));
  } catch {
    return null;
  }
}

const SELECT = `SELECT channel_id::text, guild_id::text, content, title, panel_description, panel_color,
  last_message_id::text, last_text_message_id::text, last_panel_message_id::text FROM sticky_templates`;

/** このサーバーの設定。コマンドで作った昔の設定（guild_id なし）も、チャンネルがこのサーバーのものなら含める */
async function findRows(pool: any, guildId: string, channels: Set<string> | null) {
  const legacy = channels ? Array.from(channels) : [];
  const res = await pool.query(
    `${SELECT} WHERE guild_id = $1::bigint OR (guild_id IS NULL AND channel_id::text = ANY($2::text[])) ORDER BY channel_id`,
    [guildId, legacy]
  );
  return res.rows;
}

async function requestBot(pool: any, guildId: string, channelId: string, panelType: string) {
  await pool.query('INSERT INTO panel_requests (guild_id, channel_id, panel_type) VALUES ($1, $2, $3)', [guildId, channelId, panelType]);
}

export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const pool = await getPool(guildId);
    await ensureColumns(pool);
    const rows = await findRows(pool, guildId, await guildChannelIds(guildId));
    return NextResponse.json({
      templates: rows.map((r: any) => ({
        channel_id: r.channel_id,
        content: r.content || '',
        title: r.title || '',
        panel_description: r.panel_description || '',
        panel_color: r.panel_color || '',
      })),
    });
  } catch (error: any) {
    console.error('[sticky-templates] GET error:', error);
    return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const body = await request.json();
    const { value, error } = parseStickyTemplate(body);
    if (!value) return NextResponse.json({ error }, { status: 400 });
    const pool = await getPool(guildId);
    await ensureColumns(pool);
    const channels = await guildChannelIds(guildId);
    if (channels && !channels.has(value.channel_id)) {
      return NextResponse.json({ error: 'このサーバーのチャンネルではありません' }, { status: 400 });
    }
    const mine = await findRows(pool, guildId, channels);
    const target = (await pool.query(`${SELECT} WHERE channel_id = $1::bigint`, [value.channel_id])).rows[0];
    if (target && !mine.some((r: any) => r.channel_id === value.channel_id)) {
      return NextResponse.json({ error: 'このチャンネルは別のサーバーの設定です' }, { status: 400 });
    }

    // 編集でチャンネルを変えたときは、前のチャンネルの設定と表示中のメッセージを消す
    const original = body.original_channel_id ? String(body.original_channel_id) : null;
    if (original && original !== value.channel_id) {
      if (target) return NextResponse.json({ error: 'そのチャンネルには既にテンプレートがあります' }, { status: 400 });
      const old = mine.find((r: any) => r.channel_id === original);
      if (old) {
        await pool.query('DELETE FROM sticky_templates WHERE channel_id = $1::bigint', [original]);
        const remove = removeRequestType(old);
        if (remove) await requestBot(pool, guildId, original, remove);
      }
    } else if (!original && target) {
      return NextResponse.json({ error: 'そのチャンネルには既にテンプレートがあります。一覧から編集してください' }, { status: 400 });
    }

    // 表示中のメッセージID（last_*）は残す。Bot が出し直すときにそれを消してから新しく出す
    await pool.query(
      `INSERT INTO sticky_templates (channel_id, guild_id, content, title, panel_description, panel_color)
       VALUES ($1::bigint, $2::bigint, $3, $4, $5, $6)
       ON CONFLICT (channel_id) DO UPDATE SET guild_id = EXCLUDED.guild_id, content = EXCLUDED.content, title = EXCLUDED.title,
         panel_description = EXCLUDED.panel_description, panel_color = EXCLUDED.panel_color`,
      [value.channel_id, guildId, value.content || null, value.title || null, value.panel_description || null, value.panel_color]
    );
    await requestBot(pool, guildId, value.channel_id, 'sticky_template');
    return NextResponse.json({ success: true, template: value });
  } catch (error: any) {
    console.error('[sticky-templates] POST error:', error);
    return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  try {
    const channelId = new URL(request.url).searchParams.get('channel_id') || '';
    const pool = await getPool(guildId);
    await ensureColumns(pool);
    const row = (await findRows(pool, guildId, await guildChannelIds(guildId))).find((r: any) => r.channel_id === channelId);
    if (!row) return NextResponse.json({ error: 'テンプレートが見つかりません' }, { status: 404 });
    await pool.query('DELETE FROM sticky_templates WHERE channel_id = $1::bigint', [channelId]);
    const remove = removeRequestType(row);
    if (remove) await requestBot(pool, guildId, channelId, remove);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[sticky-templates] DELETE error:', error);
    return NextResponse.json({ error: error?.message || String(error) }, { status: 500 });
  }
}
