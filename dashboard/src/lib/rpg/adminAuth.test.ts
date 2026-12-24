import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionPayload } from '@/lib/auth';
import { fakePool } from './fakePool';
import { DEFAULT_RPG_SETTINGS } from './shared';

const authMock = vi.hoisted(() => ({
  getRequestSession: vi.fn<() => Promise<SessionPayload | null>>(),
}));

vi.mock('@/lib/db', () => ({ masterPool: {} }));
vi.mock('@/lib/auth', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...orig,
    getRequestSession: authMock.getRequestSession,
  };
});

import { isSuperAdminSession } from '@/lib/auth';
import { applyRpgSettingsUpdate, requireRpgAdminAccess } from './adminAuth';

const poolWithEnabled = (isEnabled: boolean) =>
  fakePool((sql) => {
    if (/SELECT data FROM rpg_settings/.test(sql)) {
      return { rows: [{ data: { is_enabled: isEnabled } }] };
    }
    return undefined;
  }).pool;

describe('isSuperAdminSession', () => {
  it('全体管理者のみ true を返す', () => {
    expect(isSuperAdminSession({ username: 'root', role: 'admin' })).toBe(true);
    expect(isSuperAdminSession({ username: 'sub', role: 'subadmin', guild_id: '55' })).toBe(false);
    expect(isSuperAdminSession({ username: 'ga', role: 'admin', guild_id: '55' })).toBe(false);
    expect(isSuperAdminSession({ username: 'ba', role: 'admin', bot_id: 'b1' })).toBe(false);
    expect(isSuperAdminSession(null)).toBe(false);
  });
});

describe('applyRpgSettingsUpdate', () => {
  it('運営は is_enabled を変更できない', () => {
    const current = { ...DEFAULT_RPG_SETTINGS, is_enabled: true };
    const updated = applyRpgSettingsUpdate(current, { is_enabled: false, exp_rate: 150 }, false);
    expect(updated.is_enabled).toBe(true);
    expect(updated.exp_rate).toBe(150);
  });

  it('全体管理者は is_enabled を変更できる', () => {
    const current = { ...DEFAULT_RPG_SETTINGS, is_enabled: true };
    const updated = applyRpgSettingsUpdate(current, { is_enabled: false, exp_rate: 150 }, true);
    expect(updated.is_enabled).toBe(false);
    expect(updated.exp_rate).toBe(150);
  });
});

describe('requireRpgAdminAccess', () => {
  const req = () => new Request('https://example.com/api/guilds/55/rpg');

  beforeEach(() => {
    authMock.getRequestSession.mockReset();
  });

  it('未認証なら 401', async () => {
    authMock.getRequestSession.mockResolvedValue(null);
    const res = await requireRpgAdminAccess(req(), poolWithEnabled(true), '55');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(401);
  });

  it('shop ロールは allowRoles なしなら 403、ありなら RPG ON の自サーバーのみ ok', async () => {
    authMock.getRequestSession.mockResolvedValue({ username: 's', role: 'shop', guild_id: '55' });
    const denied = await requireRpgAdminAccess(req(), poolWithEnabled(true), '55');
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.response.status).toBe(403);

    const ok = await requireRpgAdminAccess(req(), poolWithEnabled(true), '55', { allowRoles: ['shop'] });
    expect(ok.ok).toBe(true);

    const off = await requireRpgAdminAccess(req(), poolWithEnabled(false), '55', { allowRoles: ['shop'] });
    expect(off.ok).toBe(false);
    if (!off.ok) expect(off.response.status).toBe(403);
  });

  it('他サーバーの subadmin は 403', async () => {
    authMock.getRequestSession.mockResolvedValue({ username: 'sub', role: 'subadmin', guild_id: '99' });
    const res = await requireRpgAdminAccess(req(), poolWithEnabled(true), '55');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
  });

  it('RPGがOFFのサーバーでは subadmin は 403', async () => {
    authMock.getRequestSession.mockResolvedValue({ username: 'sub', role: 'subadmin', guild_id: '55' });
    const res = await requireRpgAdminAccess(req(), poolWithEnabled(false), '55');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
  });

  it('RPGがOFFのサーバーでも全体管理者は ok (isSuperAdmin: true)', async () => {
    authMock.getRequestSession.mockResolvedValue({ username: 'root', role: 'admin' });
    const res = await requireRpgAdminAccess(req(), poolWithEnabled(false), '55');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.isSuperAdmin).toBe(true);
      expect(res.settings.is_enabled).toBe(false);
    }
  });

  it('RPGがONのサーバーでは subadmin は ok (isSuperAdmin: false)', async () => {
    authMock.getRequestSession.mockResolvedValue({ username: 'sub', role: 'subadmin', guild_id: '55' });
    const res = await requireRpgAdminAccess(req(), poolWithEnabled(true), '55');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.isSuperAdmin).toBe(false);
      expect(res.settings.is_enabled).toBe(true);
    }
  });
});
