import { describe, expect, it } from 'vitest';
import { fakePool } from './fakePool';
import { buyListing, sanitizeListing } from './shop';
import { BASE_ITEM_DEFS } from './items';

const sword = BASE_ITEM_DEFS.find((d) => d.id === 'iron_sword')!;
const listingRow = (over: Record<string, any> = {}) => ({
  id: '7',
  item_id: 'iron_sword',
  price: 300,
  stock: 2,
  min_rank: 'none',
  is_active: true,
  data: sword,
  ...over,
});
const has = (calls: { sql: string }[], re: RegExp) => calls.some((c) => re.test(c.sql));

describe('運営ショップで買う', () => {
  it('残高が足りなければ在庫も持ち物も変わらない', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_shop/.test(sql)) return { rows: [listingRow()] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [], rowCount: 0 };
    });
    const r = await buyListing(pool, '1', '2', '7', 'main');
    expect(r).toMatchObject({ ok: false, error: '通貨が足りません' });
    expect(has(calls, /UPDATE rpg_shop SET stock/)).toBe(false);
    expect(has(calls, /INSERT INTO rpg_inventory/)).toBe(false);
  });
  it('売り切れなら通貨を取らない', async () => {
    const { pool, calls } = fakePool((sql) => (/FROM rpg_shop/.test(sql) ? { rows: [listingRow({ stock: 0 })] } : undefined));
    expect(await buyListing(pool, '1', '2', '7', 'main')).toMatchObject({ ok: false, status: 409 });
    expect(has(calls, /UPDATE users SET balance/)).toBe(false);
  });
  it('ランクが足りなければ買えない', async () => {
    const { pool, calls } = fakePool((sql) => (/FROM rpg_shop/.test(sql) ? { rows: [listingRow({ min_rank: 'sub' })] } : undefined));
    expect(await buyListing(pool, '1', '2', '7', 'new')).toMatchObject({ ok: false, status: 403 });
    expect(has(calls, /UPDATE users SET balance/)).toBe(false);
  });
  it('無い・非表示の出品は 404', async () => {
    const { pool } = fakePool(() => undefined);
    expect(await buyListing(pool, '1', '2', '7', 'main')).toMatchObject({ ok: false, status: 404 });
    const hidden = fakePool((sql) => (/FROM rpg_shop/.test(sql) ? { rows: [listingRow({ is_active: false })] } : undefined));
    expect(await buyListing(hidden.pool, '1', '2', '7', 'main')).toMatchObject({ ok: false, status: 404 });
  });
  it('買えたら在庫が1減り持ち物が増える', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_shop/.test(sql)) return { rows: [listingRow()] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 700 }], rowCount: 1 };
    });
    const r = await buyListing(pool, '1', '2', '7', 'none');
    expect(r).toMatchObject({ ok: true, balance: 700, item: { id: 'iron_sword' } });
    expect(calls.some((c) => /UPDATE rpg_shop SET stock = stock - \$3/.test(c.sql) && c.params[2] === 1)).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_inventory/.test(c.sql) && c.params.includes('iron_sword'))).toBe(true);
    expect(calls.some((c) => /FROM rpg_shop/.test(c.sql) && /FOR UPDATE/.test(c.sql))).toBe(true);
  });
  it('無制限在庫は在庫を減らさない', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_shop/.test(sql)) return { rows: [listingRow({ stock: null })] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 700 }], rowCount: 1 };
    });
    expect((await buyListing(pool, '1', '2', '7', 'none')).ok).toBe(true);
    expect(has(calls, /UPDATE rpg_shop SET stock/)).toBe(false);
  });
});

describe('出品の検査', () => {
  const known = new Set(['iron_sword']);
  it('知らない品物・負の値段は断り、在庫の空は無制限', () => {
    expect(sanitizeListing({ item_id: 'nope', price: 1 }, known)).toBeNull();
    expect(sanitizeListing({ item_id: 'iron_sword', price: -1 }, known)).toBeNull();
    expect(sanitizeListing({ item_id: 'iron_sword', price: 100, stock: null, min_rank: 'sub' }, known)).toMatchObject({
      item_id: 'iron_sword',
      price: 100,
      stock: null,
      min_rank: 'sub',
      sort: 0,
      is_active: true,
    });
  });
});
