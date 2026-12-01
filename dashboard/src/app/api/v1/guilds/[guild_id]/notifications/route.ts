import { NextResponse } from 'next/server';
import { MAX_FEED_LIMIT, getDefaultMode, getUserMode, requireApiKey } from '@/lib/apiKeys';

export const dynamic = 'force-dynamic';

/**
 * 外部向け API: API通知（そのサーバーのメッセージ）を取得する。
 *
 *   GET /api/v1/guilds/{guild_id}/notifications?after={最後に受け取ったid}&limit=50
 *   Authorization: Bearer mbk_...   （または X-API-Key: mbk_...）
 *
 * キーを使う人の通知範囲（アクティビティの「API設定」で選んだもの、無ければサーバーの既定）に合わせて返す。
 *  - all : その人が見られるチャンネルの全メッセージ
 *  - self: その人宛て（メンション・ロールメンション・@everyone・返信）のメッセージだけ
 * どちらも自分が送ったメッセージは含めない。after を省くと最新の limit 件を返す。
 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const auth = await requireApiKey(request, params.guild_id);
  if (!auth.ok) return auth.response;
  const { pool, guildId, key } = auth;

  try {
    const url = new URL(request.url);
    const afterRaw = url.searchParams.get('after');
    const after = afterRaw && /^\d{1,18}$/.test(afterRaw) ? afterRaw : null;
    const limit = Math.min(MAX_FEED_LIMIT, Math.max(1, Math.floor(Number(url.searchParams.get('limit'))) || 50));

    const userMode = await getUserMode(pool, guildId, key.user_id);
    const mode = userMode ?? (await getDefaultMode(pool, guildId));
    const targetCol = mode === 'all' ? 'viewer_ids' : 'target_ids';

    const values: any[] = [guildId, key.user_id, limit];
    let where = `guild_id = $1 AND $2::bigint = ANY(${targetCol}) AND author_id <> $2::bigint`;
    if (after) {
      values.push(after);
      where += ' AND id > $4::bigint';
    }
    // after があれば古い順に続きを、無ければ最新の limit 件を（古い順に並べ直して）返す
    const res = await pool.query(
      `SELECT id::text, channel_id::text, channel_name, message_id::text, author_id::text, author_name, author_avatar_url,
              author_is_bot, content, ($2::bigint = ANY(target_ids)) AS is_for_you, created_at
         FROM api_message_feed WHERE ${where}
        ORDER BY id ${after ? 'ASC' : 'DESC'} LIMIT $3`,
      values
    );
    const rows = after ? res.rows : res.rows.reverse();
    const notifications = rows.map((r: any) => ({
      id: r.id,
      channel: { id: r.channel_id, name: r.channel_name },
      message_id: r.message_id,
      author: { id: r.author_id, name: r.author_name, avatar_url: r.author_avatar_url, bot: !!r.author_is_bot },
      content: r.content,
      is_for_you: !!r.is_for_you,
      jump_url: `https://discord.com/channels/${guildId}/${r.channel_id}/${r.message_id}`,
      created_at: new Date(r.created_at).toISOString(),
    }));

    return NextResponse.json({
      ok: true,
      guild_id: guildId,
      user_id: key.user_id,
      mode,
      mode_source: userMode ? 'user' : 'default',
      notifications,
      next_after: notifications.length ? notifications[notifications.length - 1].id : after,
    });
  } catch (e) {
    console.error('API notifications GET error:', e);
    return NextResponse.json({ ok: false, error: 'サーバー内部エラー' }, { status: 500 });
  }
}
