import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VC_SIZE_PANEL_CONFIG } from '@/lib/vcSizePanel';

const calls: { sql: string; params: any[] }[] = [];
let storedValue: string | null = null;
let nextId = 100;

vi.mock('@/lib/db', () => ({
  getPool: async () => ({
    query: async (sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      if (/SELECT setting_value FROM bot_settings/.test(sql)) {
        return { rows: storedValue !== null ? [{ setting_value: storedValue }] : [] };
      }
      if (/INSERT INTO panel_requests/.test(sql)) {
        return { rows: [{ id: nextId++ }] };
      }
      return { rows: [] };
    },
  }),
}));

import { GET, POST } from './route';

describe('vc-size-panel API', () => {
  beforeEach(() => {
    calls.length = 0;
    storedValue = null;
    nextId = 100;
  });

  it('GET: 未設定時は既定値を返す', async () => {
    const res = await GET(new Request('http://localhost/api/guilds/1/vc-size-panel'), { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.config).toEqual(DEFAULT_VC_SIZE_PANEL_CONFIG);
  });

  it('GET: 保存済み設定を正規化して返す', async () => {
    storedValue = JSON.stringify({
      panel_title: 'カスタムVCパネル',
      sizes: { small: { user_limit: 2, category_mode: 'custom', category_id: '555555555555555555' } },
    });
    const res = await GET(new Request('http://localhost/api/guilds/1/vc-size-panel'), { params: { guild_id: '123456789012345678' } });
    const data = await res.json();
    expect(data.config.panel_title).toBe('カスタムVCパネル');
    expect(data.config.sizes.small.user_limit).toBe(2);
    expect(data.config.sizes.small.category_mode).toBe('custom');
    expect(data.config.sizes.small.category_id).toBe('555555555555555555');
  });

  it('POST save: 設定を保存して reload_bot_settings を積む', async () => {
    const req = new Request('http://localhost/api/guilds/1/vc-size-panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        config: {
          ...DEFAULT_VC_SIZE_PANEL_CONFIG,
          panel_title: '保存テスト',
        },
      }),
    });
    const res = await POST(req, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.sync_request_id).toBe(100);
    expect(calls.some((c) => /INSERT INTO bot_settings/.test(c.sql) && c.params[1] === 'VC_SIZE_PANEL_CONFIG')).toBe(true);
    expect(calls.some((c) => /INSERT INTO panel_requests/.test(c.sql) && c.params[2] === 'reload_bot_settings')).toBe(true);
  });

  it('POST save: バリデーションエラー時は400を返す', async () => {
    const req = new Request('http://localhost/api/guilds/1/vc-size-panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        config: {
          sizes: {
            small: { enabled: true, category_mode: 'custom', category_id: '' },
          },
        },
      }),
    });
    const res = await POST(req, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(400);
    expect(calls.some((c) => /INSERT INTO bot_settings/.test(c.sql))).toBe(false);
  });

  it('POST deploy_panel: 不正なチャンネルIDは400、正常なら設定保存+設置リクエストを積む', async () => {
    const badReq = new Request('http://localhost/api/guilds/1/vc-size-panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'deploy_panel', channel_id: 'bad' }),
    });
    expect((await POST(badReq, { params: { guild_id: '123456789012345678' } })).status).toBe(400);

    const okReq = new Request('http://localhost/api/guilds/1/vc-size-panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'deploy_panel',
        channel_id: '999999999999999999',
        config: DEFAULT_VC_SIZE_PANEL_CONFIG,
      }),
    });
    const res = await POST(okReq, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.sync_request_id).toBe(101);
    expect(calls.some((c) => /INSERT INTO bot_settings/.test(c.sql) && c.params[1] === 'VC_SIZE_PANEL_CONFIG')).toBe(true);
    expect(calls.some((c) => /INSERT INTO panel_requests/.test(c.sql) && c.params[2] === 'reload_bot_settings')).toBe(true);
    expect(calls.some((c) => /INSERT INTO panel_requests/.test(c.sql) && c.params[1] === '999999999999999999' && c.params[2] === 'vc_size_panel')).toBe(true);
  });
});
