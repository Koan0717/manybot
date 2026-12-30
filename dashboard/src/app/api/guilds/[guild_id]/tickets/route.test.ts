import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { sql: string; params: any[] }[] = [];
let storedRows: any[] = [];
let nextId = 50;

vi.mock('@/lib/db', () => ({
  getPool: async () => ({
    query: async (sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      if (/SELECT id, channel_id, panel_title/.test(sql)) {
        return { rows: storedRows };
      }
      if (/UPDATE custom_ticket_panels SET/.test(sql)) {
        return { rows: [{ id: params[9] }] };
      }
      if (/INSERT INTO custom_ticket_panels/.test(sql)) {
        return { rows: [{ id: nextId++ }] };
      }
      return { rows: [] };
    },
  }),
}));

import { GET, POST } from './route';

describe('tickets API stamp_first_free_enabled', () => {
  beforeEach(() => {
    calls.length = 0;
    storedRows = [];
    nextId = 50;
  });

  it('GET: stamp_first_free_enabled を boolean で返す', async () => {
    storedRows = [
      { id: 1, channel_id: '100', panel_type: 'stamp', stamp_payment_enabled: true, stamp_first_free_enabled: true },
      { id: 2, channel_id: '101', panel_type: 'stamp', stamp_payment_enabled: true, stamp_first_free_enabled: false },
      { id: 3, channel_id: '102', panel_type: 'stamp', stamp_payment_enabled: false, stamp_first_free_enabled: null },
    ];
    const res = await GET(new Request('http://localhost/api/guilds/123456789012345678/tickets'), {
      params: { guild_id: '123456789012345678' },
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.map((p: any) => p.stamp_first_free_enabled)).toEqual([true, false, false]);
    expect(calls.some((c) => /stamp_first_free_enabled BOOLEAN DEFAULT FALSE/.test(c.sql))).toBe(true);
    expect(calls.some((c) => /CREATE TABLE IF NOT EXISTS stamp_ticket_usages/.test(c.sql))).toBe(true);
  });

  it('POST save (INSERT): stamp_first_free_enabled を $21 で保存して返す', async () => {
    const req = new Request('http://localhost/api/guilds/123456789012345678/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        panel: {
          channel_id: '999999999999999999',
          panel_title: 'スタンプ制作依頼',
          panel_description: '説明',
          button_label: 'スタンプを依頼する',
          button_emoji: '🎨',
          panel_type: 'stamp',
          ticket_prefix: 'stamp',
          stamp_payment_enabled: true,
          stamp_first_free_enabled: true,
          stamp_price_mode: 'uniform',
          stamp_default_price: 500,
          stamp_staff_prices: {},
        },
      }),
    });
    const res = await POST(req, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.stamp_first_free_enabled).toBe(true);

    const insertCall = calls.find((c) => /INSERT INTO custom_ticket_panels/.test(c.sql));
    expect(insertCall).toBeDefined();
    expect(insertCall!.sql).toContain('stamp_first_free_enabled');
    expect(insertCall!.sql).toContain('$21');
    expect(insertCall!.params[20]).toBe(true);
  });

  it('POST save (UPDATE): panel_id 指定時に stamp_first_free_enabled を $21 で更新して返す', async () => {
    const req = new Request('http://localhost/api/guilds/123456789012345678/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        panel: {
          panel_id: 7,
          channel_id: '999999999999999999',
          panel_title: 'スタンプ制作依頼',
          panel_description: '説明',
          button_label: 'スタンプを依頼する',
          button_emoji: '🎨',
          panel_type: 'stamp',
          ticket_prefix: 'stamp',
          stamp_payment_enabled: true,
          stamp_first_free_enabled: false,
          stamp_price_mode: 'uniform',
          stamp_default_price: 500,
          stamp_staff_prices: {},
        },
      }),
    });
    const res = await POST(req, { params: { guild_id: '123456789012345678' } });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.updated).toBe(true);
    expect(data.stamp_first_free_enabled).toBe(false);

    const updateCall = calls.find((c) => /UPDATE custom_ticket_panels SET/.test(c.sql));
    expect(updateCall).toBeDefined();
    expect(updateCall!.sql).toContain('stamp_first_free_enabled = $21');
    expect(updateCall!.params[20]).toBe(false);
  });

  it('GET: stamp_price_items と stamp_staff_item_prices を正規化して返し、スキーマ保証を実行する', async () => {
    storedRows = [
      {
        id: 5,
        channel_id: '100',
        panel_type: 'stamp',
        stamp_payment_enabled: true,
        stamp_first_free_enabled: true,
        stamp_price_items: [
          { id: 'poster', name: 'ポスター', price: 1000, first_free_eligible: false },
          { id: 'stamp', name: 'スタンプ', price: 500 },
        ],
        stamp_staff_item_prices: {
          '111': { poster: 1200, deleted_item: 999 },
        },
      },
    ];
    const res = await GET(new Request('http://localhost/api/guilds/123456789012345678/tickets'), {
      params: { guild_id: '123456789012345678' },
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data[0].stamp_price_items).toEqual([
      { id: 'poster', name: 'ポスター', price: 1000, first_free_eligible: false },
      { id: 'stamp', name: 'スタンプ', price: 500, first_free_eligible: true },
    ]);
    expect(data[0].stamp_staff_item_prices).toEqual({
      '111': { poster: 1200 },
    });
    expect(calls.some((c) => /stamp_price_items JSONB DEFAULT '\[\]'::jsonb/.test(c.sql))).toBe(true);
    expect(calls.some((c) => /stamp_staff_item_prices JSONB DEFAULT '\{\}'::jsonb/.test(c.sql))).toBe(true);
    expect(calls.some((c) => /ALTER TABLE stamp_ticket_usages ADD COLUMN IF NOT EXISTS item_id TEXT/.test(c.sql))).toBe(true);
    expect(calls.some((c) => /ALTER TABLE stamp_ticket_usages ADD COLUMN IF NOT EXISTS item_name TEXT/.test(c.sql))).toBe(true);
  });

  it('POST save (INSERT / UPDATE): stamp_price_items ($22) と stamp_staff_item_prices ($23) を保存し削除済み項目キーを除外する', async () => {
    const insertReq = new Request('http://localhost/api/guilds/123456789012345678/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        panel: {
          channel_id: '999999999999999999',
          panel_title: '制作依頼',
          panel_type: 'stamp',
          stamp_payment_enabled: true,
          stamp_first_free_enabled: true,
          stamp_price_mode: 'per_staff',
          stamp_default_price: 500,
          stamp_staff_prices: {},
          stamp_price_items: [
            { id: 'poster', name: 'ポスター', price: 1000, first_free_eligible: false },
            { id: 'header', name: 'ヘッダー', price: 800, first_free_eligible: true },
          ],
          stamp_staff_item_prices: {
            '111': { poster: 1500, old_item: 900 },
          },
        },
      }),
    });
    const insertRes = await POST(insertReq, { params: { guild_id: '123456789012345678' } });
    expect(insertRes.status).toBe(200);
    const insertData = await insertRes.json();
    expect(insertData.stamp_price_items).toEqual([
      { id: 'poster', name: 'ポスター', price: 1000, first_free_eligible: false },
      { id: 'header', name: 'ヘッダー', price: 800, first_free_eligible: true },
    ]);
    expect(insertData.stamp_staff_item_prices).toEqual({ '111': { poster: 1500 } });

    const insertCall = calls.find((c) => /INSERT INTO custom_ticket_panels/.test(c.sql))!;
    expect(insertCall.sql).toContain('$22::jsonb, $23::jsonb');
    expect(JSON.parse(insertCall.params[21])).toEqual(insertData.stamp_price_items);
    expect(JSON.parse(insertCall.params[22])).toEqual({ '111': { poster: 1500 } });

    const updateReq = new Request('http://localhost/api/guilds/123456789012345678/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        panel: {
          panel_id: 9,
          channel_id: '999999999999999999',
          panel_title: '制作依頼',
          panel_type: 'stamp',
          stamp_payment_enabled: true,
          stamp_first_free_enabled: false,
          stamp_price_mode: 'per_staff',
          stamp_price_items: [],
          stamp_staff_item_prices: { '111': { poster: 1500 } },
        },
      }),
    });
    const updateRes = await POST(updateReq, { params: { guild_id: '123456789012345678' } });
    expect(updateRes.status).toBe(200);
    const updateData = await updateRes.json();
    expect(updateData.stamp_price_items).toEqual([]);
    expect(updateData.stamp_staff_item_prices).toEqual({});

    const updateCall = calls.find((c) => /UPDATE custom_ticket_panels SET/.test(c.sql))!;
    expect(updateCall.sql).toContain('stamp_price_items = $22::jsonb, stamp_staff_item_prices = $23::jsonb');
    expect(updateCall.params[20]).toBe(false);
    expect(JSON.parse(updateCall.params[21])).toEqual([]);
    expect(JSON.parse(updateCall.params[22])).toEqual({});
  });

  it('POST save: 空名や重複名の項目がある場合は 400 を返す', async () => {
    const emptyReq = new Request('http://localhost/api/guilds/123456789012345678/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        panel: {
          channel_id: '999999999999999999',
          panel_title: '制作依頼',
          panel_type: 'stamp',
          stamp_payment_enabled: true,
          stamp_price_items: [{ id: 'a', name: '  ', price: 500 }],
        },
      }),
    });
    const emptyRes = await POST(emptyReq, { params: { guild_id: '123456789012345678' } });
    expect(emptyRes.status).toBe(400);
    expect((await emptyRes.json()).error).toBe('項目1 の名前を入力してください');

    const dupReq = new Request('http://localhost/api/guilds/123456789012345678/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        panel: {
          channel_id: '999999999999999999',
          panel_title: '制作依頼',
          panel_type: 'stamp',
          stamp_payment_enabled: true,
          stamp_price_items: [
            { id: 'a', name: 'ポスター', price: 1000 },
            { id: 'b', name: 'ポスター', price: 1200 },
          ],
        },
      }),
    });
    const dupRes = await POST(dupReq, { params: { guild_id: '123456789012345678' } });
    expect(dupRes.status).toBe(400);
    expect((await dupRes.json()).error).toBe('項目名「ポスター」が重複しています');
  });
});
