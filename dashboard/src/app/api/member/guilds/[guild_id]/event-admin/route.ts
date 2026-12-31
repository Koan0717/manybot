import { NextResponse } from 'next/server';
import { createSession, getSessionCookieOptions } from '@/lib/auth';
import { memberDisplayName } from '@/lib/discordApi';
import { requireGuildMember } from '@/lib/memberAuth';
import { isGuildEventManager } from '@/lib/memberAdmin';

export const dynamic = 'force-dynamic';

const SESSION_TTL = '12h';

/**
 * GET /api/member/guilds/[guild_id]/event-admin
 * ログイン中のメンバーが、そのサーバーのイベンター統括ロール（または運営管理者ロール）を持っているか。
 */
export async function GET(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  try {
    return NextResponse.json({ is_event_manager: await isGuildEventManager(access.guildId, access.member) });
  } catch (e) {
    console.error('member event-admin check failed:', e);
    return NextResponse.json({ error: 'イベンター統括ロールを確認できませんでした' }, { status: 500 });
  }
}

/**
 * POST /api/member/guilds/[guild_id]/event-admin
 * イベンター統括ロール（または運営管理者ロール）を持つメンバーに、
 * そのサーバーのイベンター管理専用（role: 'eventer'）セッションを発行する。
 */
export async function POST(request: Request, { params }: { params: { guild_id: string } }) {
  const access = await requireGuildMember(request, params.guild_id);
  if (!access.ok) return access.response;
  const { guildId, member, session } = access;
  try {
    if (!(await isGuildEventManager(guildId, member))) {
      return NextResponse.json({ error: 'このサーバーのイベンター統括ロールを持っていません' }, { status: 403 });
    }
    const token = await createSession(
      {
        username: memberDisplayName(member) || session.username || session.discord_id,
        role: 'eventer',
        guild_id: guildId,
        discord_id: session.discord_id,
      },
      SESSION_TTL
    );
    const cookieOptions = getSessionCookieOptions();
    const response = NextResponse.json({ success: true, token, redirect: `/dashboard/${guildId}/eventer` });
    response.headers.append(
      'Set-Cookie',
      `${cookieOptions.name}=${token}; Path=${cookieOptions.path}; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${12 * 60 * 60}`
    );
    return response;
  } catch (e) {
    console.error('member event-admin login failed:', e);
    return NextResponse.json({ error: 'イベンター設定に入れませんでした' }, { status: 500 });
  }
}
