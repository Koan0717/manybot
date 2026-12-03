import { describe, expect, it } from 'vitest';
import { fakePool } from './fakePool';
import { buyMarketListing, cancelListing, createListing, expireListings, listMarket } from './market';
import { BASE_ITEM_DEFS } from './items';
import { normalizeRpgSettings } from './shared';

const settings = normalizeRpgSettings({ is_enabled: true, market_fee_pct: 5, market_days: 7 });
const def = (id: string) => BASE_ITEM_DEFS.find((d) => d.id === id)!;
const defRows = () => BASE_ITEM_DEFS.map((d) => ({ data: d }));
const has = (calls: { sql: string }[], re: RegExp) => calls.some((c) => re.test(c.sql));
const titleId = BASE_ITEM_DEFS.find((d) => d.type === 'title')!.id;

interface W {
  inv?: { id: string; item_id: string; qty: number } | null;
  equipped?: string | null;
  banned?: boolean;
  active?: number;
  listing?: any;
  balanceOk?: boolean;
}
function world(w: W = {}) {
  return fakePool((sql) => {
    if (/FROM rpg_market_bans/.test(sql)) return { rows: w.banned ? [{ ok: 1 }] : [] };
    if (/FROM rpg_item_defs/.test(sql) && !/JOIN/.test(sql)) return { rows: defRows() };
    if (/FROM rpg_inventory i/.test(sql) && /FOR UPDATE/.test(sql)) return { rows: w.inv ? [{ ...w.inv, data: def(w.inv.item_id) }] : [] };
    if (/SELECT equip_weapon/.test(sql)) return { rows: [{ equip_weapon: w.equipped ?? null, equip_armor: null, equip_title: null }] };
    if (/COUNT\(\*\)/.test(sql) && /rpg_market_listings/.test(sql)) return { rows: [{ n: w.active ?? 0 }] };
    if (/INSERT INTO rpg_market_listings/.test(sql)) return { rows: [{ id: '30' }] };
    if (/FROM rpg_market_listings/.test(sql) && /SKIP LOCKED/.test(sql)) return { rows: w.listing ? [w.listing] : [] };
    if (/FROM rpg_market_listings/.test(sql) && /FOR UPDATE/.test(sql)) return { rows: w.listing ? [w.listing] : [] };
    if (/UPDATE rpg_market_listings/.test(sql) && /RETURNING/.test(sql)) return { rows: [{ id: w.listing?.id }], rowCount: 1 };
    if (/UPDATE users SET balance = balance - /.test(sql)) return w.balanceOk === false ? { rows: [], rowCount: 0 } : { rows: [{ balance: 100 }], rowCount: 1 };
    if (/UPDATE users SET balance = balance \+ /.test(sql)) return { rows: [{ balance: 999 }], rowCount: 1 };
  });
}
const listing = (extra: any = {}) => ({
  id: '30',
  seller_id: '7',
  item_id: 'herb',
  qty: 3,
  price: 1000,
  fee_pct: 5,
  status: 'active',
  expired: false,
  ...extra,
});

describe('出品', () => {
  it('装備の順番待ちを取ってから装備中かを確かめる', async () => {
    const { pool, calls } = world({ inv: { id: '1', item_id: 'iron_sword', qty: 1 } });
    expect((await createListing(pool, 'g', '2', { inv_id: '1', qty: 1, price: 500 }, settings, 'student')).ok).toBe(true);
    const lock = calls.findIndex((c) => /pg_advisory_xact_lock/.test(c.sql) && c.params.includes('equip:g:2'));
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(calls.findIndex((c) => /SELECT equip_weapon/.test(c.sql)));
  });
  it('素材は持っている数まで。出したぶんだけ持ち物から減らし、手数料率と期限を固定して記録する', async () => {
    const { pool, calls } = world({ inv: { id: '1', item_id: 'herb', qty: 5 } });
    const r = await createListing(pool, 'g', '2', { inv_id: '1', qty: 3, price: 500 }, settings, 'merchant');
    expect(r).toMatchObject({ ok: true, id: '30' });
    expect(calls.some((c) => /UPDATE rpg_inventory SET qty = qty - \$1/.test(c.sql) && c.params[0] === 3)).toBe(true);
    const ins = calls.find((c) => /INSERT INTO rpg_market_listings/.test(c.sql))!;
    expect(ins.params).toEqual(['g', '2', 'herb', 3, 500, 2, 7]);
    expect(calls.some((c) => /INSERT INTO rpg_market_log/.test(c.sql) && c.params.includes('list'))).toBe(true);
    expect(has(calls, /COMMIT/)).toBe(true);
  });
  it('全部出したら行を消す', async () => {
    const { pool, calls } = world({ inv: { id: '1', item_id: 'herb', qty: 3 } });
    expect((await createListing(pool, 'g', '2', { inv_id: '1', qty: 3, price: 500 }, settings, 'student')).ok).toBe(true);
    expect(calls.some((c) => /DELETE FROM rpg_inventory/.test(c.sql) && c.params.includes('1'))).toBe(true);
  });
  it('足りない数・称号・装備中・武器を2個・おかしな値段は断り、何も動かさない', async () => {
    const cases: [W, any, number][] = [
      [{ inv: { id: '1', item_id: 'herb', qty: 2 } }, { inv_id: '1', qty: 3, price: 10 }, 400],
      [{ inv: { id: '1', item_id: titleId, qty: 1 } }, { inv_id: '1', qty: 1, price: 10 }, 400],
      [{ inv: { id: '1', item_id: 'iron_sword', qty: 1 }, equipped: '1' }, { inv_id: '1', qty: 1, price: 10 }, 400],
      [{ inv: { id: '1', item_id: 'iron_sword', qty: 1 } }, { inv_id: '1', qty: 2, price: 10 }, 400],
      [{ inv: { id: '1', item_id: 'herb', qty: 5 } }, { inv_id: '1', qty: 1, price: 0 }, 400],
      [{ inv: { id: '1', item_id: 'herb', qty: 5 } }, { inv_id: '1', qty: 1.5, price: 10 }, 400],
      [{ inv: null }, { inv_id: '1', qty: 1, price: 10 }, 404],
      [{ inv: { id: '1', item_id: 'herb', qty: 5 }, banned: true }, { inv_id: '1', qty: 1, price: 10 }, 403],
      [{ inv: { id: '1', item_id: 'herb', qty: 5 }, active: 20 }, { inv_id: '1', qty: 1, price: 10 }, 400],
    ];
    for (const [w, body, status] of cases) {
      const { pool, calls } = world(w);
      const r = await createListing(pool, 'g', '2', body, settings, 'student');
      expect(r, JSON.stringify(body)).toMatchObject({ ok: false, status });
      expect(has(calls, /INSERT INTO rpg_market_listings|DELETE FROM rpg_inventory|UPDATE rpg_inventory/)).toBe(false);
    }
  });
});

describe('購入', () => {
  it('素材が持てる数（9999）を超えるなら買えず、お金も動かない', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_market_bans/.test(sql)) return { rows: [] };
      if (/FROM rpg_item_defs/.test(sql) && !/JOIN/.test(sql)) return { rows: defRows() };
      if (/FROM rpg_market_listings/.test(sql) && /FOR UPDATE/.test(sql)) return { rows: [listing({ qty: 50 })] };
      if (/SUM\(qty\)/.test(sql)) return { rows: [{ n: 9990 }] };
      if (/UPDATE users/.test(sql)) return { rows: [{ balance: 1 }], rowCount: 1 };
    });
    expect(await buyMarketListing(pool, 'g', '2', '30')).toMatchObject({ ok: false, status: 400 });
    expect(has(calls, /UPDATE users|INSERT INTO rpg_inventory|UPDATE rpg_inventory|UPDATE rpg_market_listings/)).toBe(false);
  });
  it('買う人の残高を減らし、売る人に代金（手数料を引く）を足し、品物を移す（1つのトランザクション）', async () => {
    const { pool, calls } = world({ listing: listing() });
    const r = await buyMarketListing(pool, 'g', '2', '30');
    expect(r).toMatchObject({ ok: true, balance: 100, fee: 50, paid: 950 });
    const sel = calls.find((c) => /FROM rpg_market_listings/.test(c.sql) && /FOR UPDATE/.test(c.sql))!;
    expect(sel.params).toEqual(['30', 'g']);
    expect(calls.some((c) => /balance = balance - /.test(c.sql) && c.params[0] === 1000 && c.params[2] === '2')).toBe(true);
    expect(calls.some((c) => /balance = balance \+ /.test(c.sql) && c.params[0] === 950 && c.params[2] === '7')).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_inventory/.test(c.sql) && c.params.includes('2') && c.params.includes('herb'))).toBe(true);
    expect(calls.some((c) => /UPDATE rpg_market_listings SET status = 'sold'/.test(c.sql))).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_market_log/.test(c.sql) && c.params.includes('buy'))).toBe(true);
    expect(has(calls, /COMMIT/)).toBe(true);
  });
  it('自分の出品・売れた後・期限切れ・残高不足・利用停止は断り、お金も品物も動かない', async () => {
    const cases: [W, string, number][] = [
      [{ listing: listing({ seller_id: '2' }) }, '2', 400],
      [{ listing: listing({ status: 'sold' }) }, '2', 409],
      [{ listing: listing({ expired: true }) }, '2', 409],
      [{ listing: null }, '2', 404],
      [{ listing: listing(), balanceOk: false }, '2', 400],
      [{ listing: listing(), banned: true }, '2', 403],
    ];
    for (const [w, me, status] of cases) {
      const { pool, calls } = world(w);
      expect(await buyMarketListing(pool, 'g', me, '30')).toMatchObject({ ok: false, status });
      expect(has(calls, /balance = balance \+|INSERT INTO rpg_inventory|SET status = 'sold'/)).toBe(false);
    }
    expect(await buyMarketListing(world().pool, 'g', '2', 'abc')).toMatchObject({ ok: false, status: 404 });
  });
});

describe('取り下げ・期限切れ', () => {
  it('自分の出品だけ取り下げられ、品物が戻る', async () => {
    const { pool, calls } = world({ listing: listing({ seller_id: '2' }) });
    expect(await cancelListing(pool, 'g', '2', '30')).toMatchObject({ ok: true });
    const sel = calls.find((c) => /FROM rpg_market_listings/.test(c.sql) && /FOR UPDATE/.test(c.sql))!;
    expect(sel.sql).toMatch(/seller_id = \$3/);
    expect(calls.some((c) => /status = \$2/.test(c.sql) && c.params.includes('cancelled'))).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_inventory/.test(c.sql) && c.params.includes('herb'))).toBe(true);
    expect(await cancelListing(world({ listing: null }).pool, 'g', '2', '30')).toMatchObject({ ok: false, status: 404 });
    expect(await cancelListing(world({ listing: listing({ seller_id: '2', status: 'sold' }) }).pool, 'g', '2', '30')).toMatchObject({ ok: false, status: 409 });
  });
  it('期限切れは持ち主に戻す（ほかの処理が持っている行は飛ばす）', async () => {
    const { pool, calls } = world({ listing: listing() });
    await expireListings(pool, 'g');
    const sel = calls.find((c) => /SKIP LOCKED/.test(c.sql))!;
    expect(sel.sql).toMatch(/expires_at < NOW\(\)/);
    expect(calls.some((c) => /status = \$2/.test(c.sql) && c.params.includes('expired'))).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_inventory/.test(c.sql) && c.params.includes('7'))).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_market_log/.test(c.sql) && c.params.includes('expire'))).toBe(true);
  });
  it('一覧を開くと期限切れを先に片づける', async () => {
    const { pool, calls } = world();
    const r = await listMarket(pool, 'g', '2', settings, 'student');
    expect(r).toMatchObject({ banned: false, fee_pct: 5, days: 7 });
    expect(has(calls, /SKIP LOCKED/)).toBe(true);
  });
});

describe('後回しにした問題', () => {
  it('2人の残高は user_id の順にまとめてロックしてから動かす（互いに買い合ってもデッドロックしない）', async () => {
    const { pool, calls } = world({ listing: listing({ seller_id: '7' }) });
    expect((await buyMarketListing(pool, 'g', '9', '30')).ok).toBe(true);
    const lock = calls.findIndex((c) => /FROM users/.test(c.sql) && /FOR UPDATE/.test(c.sql));
    expect(lock).toBeGreaterThan(-1);
    expect(calls[lock].params).toEqual(['g', ['7', '9']]);
    expect(lock).toBeLessThan(calls.findIndex((c) => /UPDATE users SET balance = balance - /.test(c.sql)));
  });
  it('デッドロックで止められたら 409（もう一度）を返す', async () => {
    const { pool } = fakePool((sql) => {
      if (/FROM rpg_market_bans/.test(sql)) return { rows: [] };
      if (/FROM rpg_item_defs/.test(sql) && !/JOIN/.test(sql)) return { rows: defRows() };
      if (/FROM rpg_market_listings/.test(sql) && /FOR UPDATE/.test(sql)) return { rows: [listing({ item_id: 'iron_sword', qty: 1 })] };
      if (/FROM users/.test(sql) && /FOR UPDATE/.test(sql)) throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
    });
    expect(await buyMarketListing(pool, 'g', '9', '30')).toMatchObject({ ok: false, status: 409 });
  });
  it('利用停止中の人の出品は買えず、一覧にも出ない', async () => {
    const { pool, calls } = fakePool((sql, params) => {
      if (/FROM rpg_market_bans/.test(sql)) return { rows: params[1] === '7' ? [{ ok: 1 }] : [] };
      if (/FROM rpg_item_defs/.test(sql) && !/JOIN/.test(sql)) return { rows: defRows() };
      if (/FROM rpg_market_listings/.test(sql) && /FOR UPDATE/.test(sql) && !/SKIP LOCKED/.test(sql)) return { rows: [listing()] };
      if (/UPDATE users/.test(sql)) return { rows: [{ balance: 1 }], rowCount: 1 };
    });
    expect(await buyMarketListing(pool, 'g', '9', '30')).toMatchObject({ ok: false, status: 409 });
    expect(has(calls, /UPDATE users|INSERT INTO rpg_inventory|UPDATE rpg_inventory|UPDATE rpg_market_listings/)).toBe(false);
    await listMarket(pool, 'g', '9', settings, 'student');
    const q = calls.find((c) => /FROM rpg_market_listings l/.test(c.sql))!;
    expect(q.sql).toMatch(/rpg_market_bans/);
  });
  it('期限切れは 50 件ずつ、残りが無くなるまで戻す', async () => {
    let n = 0;
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql) && !/JOIN/.test(sql)) return { rows: defRows() };
      if (/SKIP LOCKED/.test(sql)) return { rows: n++ === 0 ? Array.from({ length: 50 }, (_, i) => listing({ id: String(100 + i) })) : [] };
      if (/UPDATE rpg_market_listings/.test(sql)) return { rows: [{ id: 'x' }], rowCount: 1 };
    });
    await expireListings(pool, 'g');
    expect(calls.filter((c) => /SKIP LOCKED/.test(c.sql)).length).toBe(2);
  });
  it('持ち主に戻す素材は持てる数を超えても消さない', async () => {
    const { pool, calls } = world({ listing: listing() });
    expect((await cancelListing(pool, 'g', '7', '30')).ok).toBe(true);
    const add = calls.find((c) => /rpg_inventory SET qty/.test(c.sql))!;
    expect(add.sql).not.toMatch(/LEAST/);
  });
});
