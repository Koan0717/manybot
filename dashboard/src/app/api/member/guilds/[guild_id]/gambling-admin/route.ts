import { NextResponse } from 'next/server';
import { createSession, getSessionCookieOptions } from '@/lib/auth';
import { memberDisplayName } from '@/lib/discordApi';
import { requireGuildMember } from '@/lib/memberAuth';
import { isGuildGambleManager } from '@/lib/memberAdmin';

export const dynamic = 'force-dynamic';

const SESSION_TTL = '12h';

/**
 * GET /api/member/guilds/[guild_id]/gambling-admin
 * ログイン中のメンバーが、そのサーバーの賭博統括ロールを持っているか。
 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  try {
    return NextResponse.json({ is_gamble_manager: await isGuildGambleManager(access.guildId, access.member) });
  } catch (e) {
    console.error('member gambling-admin check failed:', e);
    return NextResponse.json({ error: '賭博統括ロールを確認できませんでした' }, { status: 500 });
  }
}

/**
 * POST /api/member/guilds/[guild_id]/gambling-admin
 * 賭博統括ロールを持つメンバーに、そのサーバーのギャンブル専用（role: 'gambling'）セッションを発行する。
 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, member, session } = access;
  try {
    if (!(await isGuildGambleManager(guildId, member))) {
      return NextResponse.json({ error: 'このサーバーの賭博統括ロールを持っていません' }, { status: 403 });
    }
    const token = await createSession(
      {
        username: memberDisplayName(member) || session.username || session.discord_id,
        role: 'gambling',
        guild_id: guildId,
        discord_id: session.discord_id,
      },
      SESSION_TTL
    );
    const cookieOptions = getSessionCookieOptions();
    const response = NextResponse.json({ success: true, token, redirect: `/dashboard/${guildId}/gambling` });
    response.headers.append(
      'Set-Cookie',
      `${cookieOptions.name}=${token}; Path=${cookieOptions.path}; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${12 * 60 * 60}`
    );
    return response;
  } catch (e) {
    console.error('member gambling-admin login failed:', e);
    return NextResponse.json({ error: 'カジノ設定に入れませんでした' }, { status: 500 });
  }
}
