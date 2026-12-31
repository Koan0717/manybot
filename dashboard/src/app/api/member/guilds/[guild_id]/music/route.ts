import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { jsonError, requireGuildMember } from '@/lib/memberAuth';
import {
  canUseActivityMusic,
  ensureMusicSchema,
  isBotHeartbeatOnline,
  rowToMusicPlaylist,
  rowToMusicState,
} from '@/lib/music';

export const dynamic = 'force-dynamic';

type Ctx = { params: { guild_id: string } };

export async function GET(request: Request, { params }: Ctx) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, session, member } = access;
  try {
    const pool = await getPool(guildId);
    const allowed = await canUseActivityMusic(pool, guildId, member);
    if (!allowed) {
      return NextResponse.json({ allowed: false });
    }
    await ensureMusicSchema(pool);
    const [stateRes, playlistsRes, botOnline] = await Promise.all([
      pool.query('SELECT * FROM music_state WHERE guild_id = $1', [guildId]),
      pool.query(
        `SELECT * FROM music_playlists
         WHERE guild_id = $1 AND (scope = 'guild' OR (scope = 'personal' AND owner_user_id = $2))
         ORDER BY updated_at DESC, id DESC`,
        [guildId, session.discord_id]
      ),
      isBotHeartbeatOnline(pool, guildId),
    ]);
    return NextResponse.json({
      allowed: true,
      state: rowToMusicState(stateRes.rows[0] ?? null),
      playlists: playlistsRes.rows.map(rowToMusicPlaylist),
      bot_online: botOnline,
      server_time: new Date().toISOString(),
    });
  } catch (e) {
    console.error('Member music GET error:', e);
    return jsonError('音楽プレイヤーの状態を取得できませんでした', 500);
  }
}
