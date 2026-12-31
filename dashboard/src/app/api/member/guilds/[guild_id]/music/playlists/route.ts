import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import {
  canUseActivityMusic,
  detectMusicSourceUrl,
  ensureMusicSchema,
  isAllowedArtworkUrl,
  MUSIC_MAX_PLAYLISTS_PER_SCOPE,
  rowToMusicPlaylist,
} from '@/lib/music';

export const dynamic = 'force-dynamic';

type Ctx = { params: { guild_id: string } };

export async function GET(request: Request, { params }: Ctx) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  try {
    const pool = await getPool(guildId);
    if (!(await canUseActivityMusic(pool, guildId, member))) {
      return jsonError('音楽プレイヤーを操作する権限がありません', 403);
    }
    await ensureMusicSchema(pool);
    const res = await pool.query(
      `SELECT * FROM music_playlists
       WHERE guild_id = $1 AND (scope = 'guild' OR (scope = 'personal' AND owner_user_id = $2))
       ORDER BY updated_at DESC, id DESC`,
      [guildId, session.discord_id]
    );
    return NextResponse.json({ playlists: res.rows.map(rowToMusicPlaylist) });
  } catch (e) {
    console.error('Member music playlists GET error:', e);
    return jsonError('プレイリスト一覧を取得できませんでした', 500);
  }
}

export async function POST(request: Request, { params }: Ctx) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  try {
    const pool = await getPool(guildId);
    if (!(await canUseActivityMusic(pool, guildId, member))) {
      return jsonError('音楽プレイヤーを操作する権限がありません', 403);
    }
    const body = await request.json().catch(() => ({}));
    const rawName = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!rawName || rawName.length > 80) {
      return jsonError('プレイリスト名は1〜80文字で入力してください', 400);
    }
    const checkedUrl = detectMusicSourceUrl(typeof body?.url === 'string' ? body.url : '');
    if (!checkedUrl.ok) {
      return jsonError(checkedUrl.error, 400);
    }
    const scope = body?.scope === 'guild' ? 'guild' : 'personal';
    const artworkUrl =
      typeof body?.artwork_url === 'string' && body.artwork_url.trim()
        ? isAllowedArtworkUrl(body.artwork_url)
        : null;
    const trackCount =
      typeof body?.track_count === 'number' && Number.isInteger(body.track_count) && body.track_count >= 0
        ? Math.min(200, body.track_count)
        : null;

    await ensureMusicSchema(pool);
    const countRes = await pool.query(
      scope === 'guild'
        ? 'SELECT COUNT(*) FROM music_playlists WHERE guild_id = $1 AND scope = $2'
        : 'SELECT COUNT(*) FROM music_playlists WHERE guild_id = $1 AND scope = $2 AND owner_user_id = $3',
      scope === 'guild' ? [guildId, scope] : [guildId, scope, session.discord_id]
    );
    const currentCount = Number(countRes.rows[0]?.count ?? 0);
    if (currentCount >= MUSIC_MAX_PLAYLISTS_PER_SCOPE) {
      return jsonError(
        `${scope === 'guild' ? 'サーバー共有' : 'マイリスト'}の保存上限（${MUSIC_MAX_PLAYLISTS_PER_SCOPE}件）に達しています`,
        400
      );
    }

    const insertRes = await pool.query(
      `INSERT INTO music_playlists (guild_id, owner_user_id, scope, name, url, source, artwork_url, track_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [guildId, session.discord_id, scope, rawName, checkedUrl.url, checkedUrl.source, artworkUrl, trackCount]
    );
    return NextResponse.json({ playlist: rowToMusicPlaylist(insertRes.rows[0]) });
  } catch (e) {
    console.error('Member music playlists POST error:', e);
    return jsonError('プレイリストを保存できませんでした', 500);
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  try {
    const pool = await getPool(guildId);
    if (!(await canUseActivityMusic(pool, guildId, member))) {
      return jsonError('音楽プレイヤーを操作する権限がありません', 403);
    }
    const urlObj = new URL(request.url);
    let idStr = urlObj.searchParams.get('id') ?? '';
    if (!idStr) {
      const body = await request.json().catch(() => ({}));
      idStr = body?.id != null ? String(body.id) : '';
    }
    if (!/^\d+$/.test(idStr)) {
      return jsonError('プレイリストIDが不正です', 400);
    }
    await ensureMusicSchema(pool);
    const delRes = await pool.query(
      `DELETE FROM music_playlists
       WHERE id = $1 AND guild_id = $2 AND (scope = 'guild' OR owner_user_id = $3)
       RETURNING id`,
      [idStr, guildId, session.discord_id]
    );
    if (!delRes.rows[0]) {
      return jsonError('プレイリストが見つからないか、削除権限がありません', 404);
    }
    return NextResponse.json({ success: true, id: String(delRes.rows[0].id) });
  } catch (e) {
    console.error('Member music playlists DELETE error:', e);
    return jsonError('プレイリストを削除できませんでした', 500);
  }
}
