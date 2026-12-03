import { describe, expect, it } from 'vitest';
import { fakePool } from './fakePool';
import { claimRewards, grantEvent, saveEvent } from './events';
import { BASE_ITEM_DEFS } from './items';

const defRows = BASE_ITEM_DEFS.map((d) => ({ data: d }));
const has = (calls: { sql: string }[], re: RegExp) => calls.some((c) => re.test(c.sql));

describe('イベント報酬を受け取る', () => {
  it('同じ報酬は2回受け取れない（受け取り済みにできた分だけ配る）', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: defRows };
      if (/UPDATE rpg_event_grants SET claimed_at/.test(sql)) return { rows: [], rowCount: 0 };
    });
    const r = await claimRewards(pool, '1', '2');
    expect(r.claimed).toEqual([]);
    expect(has(calls, /INSERT INTO rpg_inventory/)).toBe(false);
    expect(has(calls, /UPDATE users SET balance/)).toBe(false);
  });
  it('品物と通貨を配る', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: defRows };
      if (/UPDATE rpg_event_grants SET claimed_at/.test(sql)) return { rows: [{ event_id: '9' }], rowCount: 1 };
      if (/FROM rpg_events/.test(sql))
        return {
          rows: [
            {
              id: '9',
              name: '夏祭り',
              description: '',
              rewards: {
                items: [
                  { item_id: 'iron_sword', qty: 1 },
                  { item_id: 'herb', qty: 3 },
                ],
                currency: 500,
              },
            },
          ],
        };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 1500 }], rowCount: 1 };
    });
    const r = await claimRewards(pool, '1', '2');
    expect(r.claimed.map((c) => c.name)).toEqual(['夏祭り']);
    expect(r.claimed[0].item_labels).toEqual(['鉄の剣 ×1', '薬草 ×3']);
    expect(r.balance).toBe(1500);
    expect(calls.some((c) => /INSERT INTO rpg_inventory/.test(c.sql) && c.params.includes('iron_sword'))).toBe(true);
    expect(calls.some((c) => /UPDATE users SET balance/.test(c.sql) && c.params[0] === 500)).toBe(true);
  });
});

describe('イベント報酬を配る', () => {
  it('新しく増えたときだけ Bot に依頼する', async () => {
    const added = fakePool((sql) =>
      /INSERT INTO rpg_event_grants/.test(sql) ? { rows: [{ user_id: '1' }], rowCount: 1 } : /FROM rpg_events/.test(sql) ? { rows: [{ id: '9' }] } : undefined
    );
    expect(await grantEvent(added.pool, '1', '9', ['123456789012345678'])).toEqual({ added: 1 });
    expect(added.calls.some((c) => /INSERT INTO panel_requests/.test(c.sql) && c.params.includes('rpg_event_notify'))).toBe(true);
    const none = fakePool((sql) =>
      /INSERT INTO rpg_event_grants/.test(sql) ? { rows: [], rowCount: 0 } : /FROM rpg_events/.test(sql) ? { rows: [{ id: '9' }] } : undefined
    );
    expect(await grantEvent(none.pool, '1', '9', ['123456789012345678'])).toEqual({ added: 0 });
    expect(has(none.calls, /panel_requests/)).toBe(false);
  });
  it('不正なユーザーIDは無視する', async () => {
    const { pool, calls } = fakePool((sql) => (/FROM rpg_events/.test(sql) ? { rows: [{ id: '9' }] } : undefined));
    expect(await grantEvent(pool, '1', '9', ['abc', '12'])).toEqual({ added: 0 });
    expect(has(calls, /INSERT INTO rpg_event_grants/)).toBe(false);
  });
});

describe('イベントの保存', () => {
  it('知らない品物の報酬は断る', async () => {
    const { pool } = fakePool((sql) => (/FROM rpg_item_defs/.test(sql) ? { rows: defRows } : undefined));
    expect(await saveEvent(pool, '1', null, { name: '祭り', rewards: { items: [{ item_id: 'nope', qty: 1 }], currency: 0 } })).toBeNull();
    expect(await saveEvent(pool, '1', null, { name: '', rewards: { items: [], currency: 100 } })).toBeNull();
  });
});
