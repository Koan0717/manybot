import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VC_SIZE_PANEL_CONFIG, createNewVcPanelItem } from '@/lib/vcSizePanel';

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
  const originalToken = process.env.DISCORD_BOT_TOKEN;
  const originalBotToken = process.env.BOT_TOKEN;

  beforeEach(() => {
    calls.length = 0;
    storedValue = null;
    nextId = 100;
    delete process.env.DISCORD_BOT_TOKEN;
    delete process.env.BOT_TOKEN;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalToken === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = originalToken;
    if (originalBotToken === undefined) delete process.env.BOT_TOKEN;
    else process.env.BOT_TOKEN = originalBotToken;
  });

  it('GET: 未設定時は既定値を返し、panel_channel_id も含める', async () => {
    const res = await GET(new Request('http://localhost/api/guilds/1/vc-size-panel'), { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.config).toEqual(DEFAULT_VC_SIZE_PANEL_CONFIG);
    expect(data.config.panel_channel_id).toBe('');
  });

  it('GET: 旧形式 sizes の保存済み設定と panel_channel_id を items 配列へ正規化して返す', async () => {
    storedValue = JSON.stringify({
      panel_title: 'カスタムVCパネル',
      panel_channel_id: '777777777777777777',
      sizes: { small: { user_limit: 2, category_mode: 'custom', category_id: '555555555555555555' } },
    });
    const res = await GET(new Request('http://localhost/api/guilds/1/vc-size-panel'), { params: { guild_id: '123456789012345678' } });
    const data = await res.json();
    expect(data.config.panel_title).toBe('カスタムVCパネル');
    expect(data.config.panel_channel_id).toBe('777777777777777777');
    expect(data.config.items[0].id).toBe('small');
    expect(data.config.items[0].user_limit).toBe(2);
    expect(data.config.items[0].category_mode).toBe('custom');
    expect(data.config.items[0].category_id).toBe('555555555555555555');
    expect(data.config.items).toHaveLength(3);
  });

  it('POST save: panel_channel_id と追加項目を保存して reload_bot_settings を積む', async () => {
    const extra = {
      ...createNewVcPanelItem(DEFAULT_VC_SIZE_PANEL_CONFIG.items.map((i) => i.id)),
      emoji: '🎮',
      label: 'ゲーム部屋',
      user_limit: 5,
    };
    const req = new Request('http://localhost/api/guilds/1/vc-size-panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        config: {
          ...DEFAULT_VC_SIZE_PANEL_CONFIG,
          panel_title: '保存テスト',
          panel_channel_id: '888888888888888888',
          items: [...DEFAULT_VC_SIZE_PANEL_CONFIG.items, extra],
        },
      }),
    });
    const res = await POST(req, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.config.panel_channel_id).toBe('888888888888888888');
    expect(data.config.items).toHaveLength(4);
    expect(data.config.items[3].label).toBe('ゲーム部屋');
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
          items: [{ id: 'small', enabled: true, category_mode: 'custom', category_id: '' }],
        },
      }),
    });
    const res = await POST(req, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(400);
    expect(calls.some((c) => /INSERT INTO bot_settings/.test(c.sql))).toBe(false);
  });

  it('POST deploy_panel (トークンあり): Discord REST API へ直接送信し、panel_channel_id も保存する', async () => {
    process.env.DISCORD_BOT_TOKEN = 'test-token';
    const discordCalls: { url: string; method: string; body: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const method = init.method || 'GET';
        const body = init.body ? JSON.parse(String(init.body)) : null;
        discordCalls.push({ url, method, body });
        if (url.endsWith('/channels')) {
          return {
            ok: true,
            json: async () => [
              { id: '999999999999999999', name: 'vc-panel', type: 0 },
              { id: '222222222222222222', name: '専用カテゴリ', type: 4 },
            ],
          } as Response;
        }
        return { ok: true, status: 200, text: async () => '{}' } as Response;
      })
    );

    const okReq = new Request('http://localhost/api/guilds/1/vc-size-panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'deploy_panel',
        channel_id: '999999999999999999',
        config: {
          ...DEFAULT_VC_SIZE_PANEL_CONFIG,
          items: [
            { ...DEFAULT_VC_SIZE_PANEL_CONFIG.items[0], category_mode: 'custom', category_id: '222222222222222222' },
            DEFAULT_VC_SIZE_PANEL_CONFIG.items[1],
            DEFAULT_VC_SIZE_PANEL_CONFIG.items[2],
          ],
        },
      }),
    });
    const res = await POST(okReq, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.deployed_directly).toBe(true);
    expect(data.config.panel_channel_id).toBe('999999999999999999');

    const msgCall = discordCalls.find((c) => c.url.endsWith('/channels/999999999999999999/messages'));
    expect(msgCall).toBeDefined();
    expect(msgCall!.body.embeds[0].fields[0].value).toContain('専用カテゴリ');
    expect(msgCall!.body.components[0].components[0].custom_id).toBe('vc_panel_item:small');
    expect(calls.some((c) => /INSERT INTO panel_requests/.test(c.sql) && c.params[2] === 'vc_size_panel')).toBe(false);
  });

  it('POST deploy_panel (トークンあり・フォーラム): /threads に送信する', async () => {
    process.env.DISCORD_BOT_TOKEN = 'test-token';
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        if (url.endsWith('/channels')) {
          return { ok: true, json: async () => [{ id: '999999999999999999', name: 'forum', type: 15 }] } as Response;
        }
        return { ok: true, status: 200, text: async () => '{}' } as Response;
      })
    );

    const req = new Request('http://localhost/api/guilds/1/vc-size-panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'deploy_panel',
        channel_id: '999999999999999999',
        config: DEFAULT_VC_SIZE_PANEL_CONFIG,
      }),
    });
    const res = await POST(req, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(200);
    expect(urls.some((u) => u.endsWith('/channels/999999999999999999/threads'))).toBe(true);
  });

  it('POST deploy_panel (トークンあり・Discord 403): 日本語エラーで400を返す', async () => {
    process.env.DISCORD_BOT_TOKEN = 'test-token';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/channels')) {
          return { ok: true, json: async () => [{ id: '999999999999999999', name: 'vc', type: 0 }] } as Response;
        }
        return { ok: false, status: 403, text: async () => '{"message":"Missing Permissions"}' } as Response;
      })
    );

    const req = new Request('http://localhost/api/guilds/1/vc-size-panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'deploy_panel',
        channel_id: '999999999999999999',
        config: DEFAULT_VC_SIZE_PANEL_CONFIG,
      }),
    });
    const res = await POST(req, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('権限');
  });

  it('POST deploy_panel (トークンなし): 不正IDは400、正常なら panel_requests へフォールバックする', async () => {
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
    expect(data.deployed_directly).toBe(false);
    expect(data.config.panel_channel_id).toBe('999999999999999999');
    expect(data.sync_request_id).toBe(101);
    expect(calls.some((c) => /INSERT INTO bot_settings/.test(c.sql) && c.params[1] === 'VC_SIZE_PANEL_CONFIG')).toBe(true);
    expect(calls.some((c) => /INSERT INTO panel_requests/.test(c.sql) && c.params[2] === 'reload_bot_settings')).toBe(true);
    expect(calls.some((c) => /INSERT INTO panel_requests/.test(c.sql) && c.params[1] === '999999999999999999' && c.params[2] === 'vc_size_panel')).toBe(true);
  });
});
