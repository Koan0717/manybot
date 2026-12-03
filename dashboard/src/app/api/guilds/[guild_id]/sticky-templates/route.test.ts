/**
 * テンプレ設定の API のテスト。DB と Discord API は作り物にして、どのサーバーの設定を返すか・何を保存するか・
 * Bot にどんな依頼（panel_requests）を出すかを確かめる。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseStickyTemplate, removeRequestType } from '@/lib/stickyTemplates';

const G = '555555555555555555';
const C1 = '100000000000000001';
const C2 = '100000000000000002';
const OTHER = '900000000000000009';

/** sticky_templates と panel_requests だけを持つ、SQL を少しだけ解釈する作り物の DB */
const db = vi.hoisted(() => ({ rows: [] as any[], requests: [] as any[][], channels: null as string[] | null }));

vi.mock('@/lib/discordApi', () => ({
  botRequest: async () => {
    if (!db.channels) throw new Error('no token');
    return db.channels.map((id) => ({ id }));
  },
}));
vi.mock('@/lib/db', () => ({
  getPool: async () => ({
    query: async (sql: string, p: any[] = []) => {
      if (/^\s*(CREATE|ALTER)/.test(sql)) return { rows: [] };
      if (sql.startsWith('INSERT INTO panel_requests')) {
        db.requests.push(p);
        return { rows: [] };
      }
      if (sql.includes('FROM sticky_templates WHERE guild_id')) {
        return { rows: db.rows.filter((r) => r.guild_id === p[0] || (r.guild_id === null && p[1].includes(r.channel_id))) };
      }
      if (sql.startsWith('DELETE FROM sticky_templates')) {
        db.rows = db.rows.filter((r) => r.channel_id !== p[0]);
        return { rows: [] };
      }
      if (sql.includes('FROM sticky_templates WHERE channel_id')) return { rows: db.rows.filter((r) => r.channel_id === p[0]) };
      if (sql.startsWith('INSERT INTO sticky_templates')) {
        const [channel_id, guild_id, content, title, panel_description, panel_color] = p;
        const old = db.rows.find((r) => r.channel_id === channel_id);
        const row = { ...(old ?? { last_message_id: null, last_text_message_id: null, last_panel_message_id: null }), channel_id, guild_id, content, title, panel_description, panel_color };
        db.rows = [...db.rows.filter((r) => r.channel_id !== channel_id), row];
        return { rows: [] };
      }
      throw new Error(`想定していない SQL: ${sql}`);
    },
  }),
}));

import { DELETE, GET, POST } from './route';

const ctx = { params: { guild_id: G } };
const row = (over: any) => ({
  channel_id: C1, guild_id: G, content: '本文', title: null, panel_description: null, panel_color: null,
  last_message_id: null, last_text_message_id: null, last_panel_message_id: null, ...over,
});
const post = (body: any) => POST(new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) }), ctx);
const del = (channelId: string) => DELETE(new Request(`http://x/api?channel_id=${channelId}`, { method: 'DELETE' }), ctx);

beforeEach(() => {
  db.rows = [];
  db.requests = [];
  db.channels = [C1, C2];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('parseStickyTemplate', () => {
  it('整えて既定の色を入れる', () => {
    expect(parseStickyTemplate({ channel_id: C1, content: ' a\r\nb ', title: ' T ', panel_color: '#ABCDEF' })).toEqual({
      value: { channel_id: C1, content: 'a\nb', title: 'T', panel_description: '', panel_color: '#abcdef' },
    });
    expect(parseStickyTemplate({ channel_id: C1, panel_description: '説明' }).value!.panel_color).toBe('#f1c40f');
  });

  it.each([
    [{ channel_id: 'x', content: 'a' }, 'チャンネルを選んでください'],
    [{ channel_id: C1, content: '  ' }, 'テンプレートか説明パネルのどちらかを入力してください'],
    [{ channel_id: C1, content: 'a'.repeat(2001) }, 'テンプレートは2000文字までです'],
    [{ channel_id: C1, title: 'a'.repeat(257) }, '説明パネルのタイトルは256文字までです'],
    [{ channel_id: C1, panel_description: 'a'.repeat(4097) }, '説明パネルの本文は4096文字までです'],
    [{ channel_id: C1, content: 'a', panel_color: 'red' }, '線の色は #f1c40f の形で指定してください'],
  ])('おかしな内容は断る %#', (body, error) => {
    expect(parseStickyTemplate(body)).toEqual({ error });
  });

  it('前のメッセージを消す依頼', () => {
    expect(removeRequestType({})).toBe(null);
    expect(removeRequestType({ last_message_id: '1000000000000000001', last_panel_message_id: '1000000000000000002', last_text_message_id: null }))
      .toBe('sticky_template_remove:1000000000000000002,1000000000000000001');
  });
});

describe('GET', () => {
  it('このサーバーの設定と、コマンドで作った昔の設定（guild_id なし）を返す', async () => {
    db.rows = [row({ title: 'T', panel_color: '#ffffff' }), row({ channel_id: C2, guild_id: null, content: null }), row({ channel_id: OTHER, guild_id: null }), row({ channel_id: '7', guild_id: '1' })];
    const data = await (await GET(new Request('http://x'), ctx)).json();
    expect(data.templates).toEqual([
      { channel_id: C1, content: '本文', title: 'T', panel_description: '', panel_color: '#ffffff' },
      { channel_id: C2, content: '', title: '', panel_description: '', panel_color: '' },
    ]);
    db.channels = null;
    expect((await (await GET(new Request('http://x'), ctx)).json()).templates.map((t: any) => t.channel_id)).toEqual([C1]);
  });
});

describe('POST', () => {
  it('新しく保存して Bot に出し直しを頼む', async () => {
    const res = await post({ channel_id: C1, content: '名前：', title: '説明', panel_description: '本文', panel_color: '#ff0000' });
    expect(res.status).toBe(200);
    expect(db.rows).toEqual([row({ content: '名前：', title: '説明', panel_description: '本文', panel_color: '#ff0000' })]);
    expect(db.requests).toEqual([[G, C1, 'sticky_template']]);
  });

  it('編集では表示中のメッセージIDを残し、昔の設定にはサーバーを記録する', async () => {
    db.rows = [row({ guild_id: null, last_message_id: '1000000000000000001' })];
    await post({ channel_id: C1, content: '直した', original_channel_id: C1 });
    expect(db.rows[0]).toMatchObject({ guild_id: G, content: '直した', title: null, last_message_id: '1000000000000000001' });
  });

  it('チャンネルを変えたら前のチャンネルの設定を消し、表示中のメッセージを消すよう頼む', async () => {
    db.rows = [row({ last_message_id: '1000000000000000001', last_panel_message_id: '1000000000000000002' })];
    await post({ channel_id: C2, content: '本文', original_channel_id: C1 });
    expect(db.rows.map((r) => r.channel_id)).toEqual([C2]);
    expect(db.requests).toEqual([[G, C1, 'sticky_template_remove:1000000000000000002,1000000000000000001'], [G, C2, 'sticky_template']]);
  });

  it.each([
    ['入力がおかしい', () => ({ channel_id: C1 }), 'テンプレートか説明パネルのどちらかを入力してください'],
    ['このサーバーのチャンネルでない', () => ({ channel_id: OTHER, content: 'a' }), 'このサーバーのチャンネルではありません'],
    ['新規なのに既にある', () => { db.rows = [row({})]; return { channel_id: C1, content: 'a' }; }, 'そのチャンネルには既にテンプレートがあります。一覧から編集してください'],
    ['移した先に既にある', () => { db.rows = [row({}), row({ channel_id: C2 })]; return { channel_id: C2, content: 'a', original_channel_id: C1 }; }, 'そのチャンネルには既にテンプレートがあります'],
    ['別のサーバーの設定', () => { db.rows = [row({ guild_id: '1' })]; return { channel_id: C1, content: 'a', original_channel_id: C1 }; }, 'このチャンネルは別のサーバーの設定です'],
  ])('断る: %s', async (_, setup, error) => {
    const body = setup();
    const before = JSON.stringify(db.rows);
    const res = await post(body);
    expect([res.status, (await res.json()).error]).toEqual([400, error]);
    expect(JSON.stringify(db.rows)).toBe(before);
    expect(db.requests).toEqual([]);
  });
});

describe('DELETE', () => {
  it('設定を消し、表示中のメッセージを消すよう頼む', async () => {
    db.rows = [row({ last_message_id: '1000000000000000001' })];
    expect((await del(C1)).status).toBe(200);
    expect(db.rows).toEqual([]);
    expect(db.requests).toEqual([[G, C1, 'sticky_template_remove:1000000000000000001']]);
  });

  it('表示中のものが無ければ依頼しない。無い・別のサーバーの設定は 404', async () => {
    db.rows = [row({}), row({ channel_id: C2, guild_id: '1' })];
    await del(C1);
    expect(db.requests).toEqual([]);
    expect((await del(C1)).status).toBe(404);
    expect((await del(C2)).status).toBe(404);
    expect(db.rows.length).toBe(1);
  });
});
