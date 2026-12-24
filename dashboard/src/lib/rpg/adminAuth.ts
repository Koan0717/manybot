import { NextResponse } from 'next/server';
import type { Pool } from 'pg';
import { getRequestSession, isSuperAdminSession } from '@/lib/auth';
import { loadRpgSettings } from '@/lib/rpg/server';
import type { RpgSettings } from '@/lib/rpg/shared';

export type RpgAdminAccessResult =
  | { ok: true; isSuperAdmin: boolean; settings: RpgSettings }
  | { ok: false; response: NextResponse };

/**
 * RPG管理APIのアクセス確認。
 * - 全体管理者: RPGがOFFのサーバーでも操作でき、公開ON/OFFも切り替えられる。
 * - 運営管理者（subadmin）: 自分のサーバーかつ RPG設定が ON のときだけ操作できる。
 * - その他のロール・他サーバー: 拒否する。
 */
export async function requireRpgAdminAccess(
  request: Request,
  pool: Pool,
  guildId: string,
  options?: { allowRoles?: string[] }
): Promise<RpgAdminAccessResult> {
  const session = await getRequestSession(request);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: '認証が必要です。ログインしてください。' }, { status: 401 }),
    };
  }

  const isSuperAdmin = isSuperAdminSession(session);
  if (!isSuperAdmin) {
    const allowedRoles = ['subadmin', ...(options?.allowRoles ?? [])];
    if (!allowedRoles.includes(session.role) || (session.guild_id && session.guild_id !== guildId)) {
      return {
        ok: false,
        response: NextResponse.json({ error: 'RPGゲーム設定を操作する権限がありません' }, { status: 403 }),
      };
    }
  }

  const settings = await loadRpgSettings(pool, guildId);
  if (!isSuperAdmin && !settings.is_enabled) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'このサーバーではRPGゲームが有効になっていません' }, { status: 403 }),
    };
  }

  return { ok: true, isSuperAdmin, settings };
}

/** 運営（subadmin）が保存するときは公開ON/OFF（is_enabled）を変更させない */
export function applyRpgSettingsUpdate(
  current: RpgSettings,
  rawBody: Record<string, unknown>,
  isSuperAdmin: boolean
): Record<string, unknown> {
  return isSuperAdmin ? rawBody : { ...rawBody, is_enabled: current.is_enabled };
}
