import { describe, expect, it } from 'vitest';
import { fakePool } from './fakePool';
import { BASE_ITEM_DEFS } from './items';
import { loadStaffView, revertSale, staffAction, staffRole } from './staff';

const defRows = () => BASE_ITEM_DEFS.map((d) => ({ data: d }));
const has = (calls: { sql: string }[], re: RegExp) => calls.some((c) => re.test(c.sql));
const EMP = '111111111111111111';
const MGR = '222222222222222222';
const ADM = '333333333333333333';

interface W {
  listing?: any;
  /** 買った人の持ち物（その品物の行） */
  buyerInv?: { id: string; qty: number }[];
  equipped?: string | null;
  sellerOk?: boolean;
}
function world(w: W = {}) {
  return fakePool((sql) => {
    if (/FROM shop_settings/.test(sql)) return { rows: [{ employee_role_id: EMP, manager_role_id: MGR }] };
    if (/FROM bot_settings/.test(sql)) return { rows: [{ setting_value: JSON.stringify([ADM]) }] };
    if (/FROM rpg_item_defs/.test(sql) && !/JOIN/.test(sql)) return { rows: defRows() };
    if (/FROM rpg_market_listings/.test(sql) && /FOR UPDATE/.test(sql)) return { rows: w.listing ? [w.listing] : [] };
    if (/UPDATE rpg_market_listings/.test(sql) && /RETURNING/.test(sql)) return { rows: [{ id: w.listing?.id }], rowCount: 1 };
    if (/FROM rpg_inventory/.test(sql) && /FOR UPDATE/.test(sql)) return { rows: w.buyerInv ?? [] };
    if (/SELECT equip_weapon/.test(sql)) return { rows: [{ equip_weapon: w.equipped ?? null, equip_armor: null, equip_title: null }] };
    if (/UPDATE users SET balance = balance - /.test(sql)) return w.sellerOk === false ? { rows: [], rowCount: 0 } : { rows: [{ balance: 5 }], rowCount: 1 };
    if (/UPDATE users SET balance = balance \+ /.test(sql)) return { rows: [{ balance: 999 }], rowCount: 1 };
    if (/INSERT INTO rpg_shop/.test(sql)) return { rows: [{ id: 9 }] };
    if (/DELETE FROM rpg_shop|DELETE FROM rpg_market_bans/.test(sql)) return { rows: [], rowCount: 1 };
    if (/FROM rpg_shop s/.test(sql))
      return {
        rows: [
          { id: 9, item_id: 'herb', price: 10, stock: null, min_rank: 'none', sort: 0, is_active: true, data: BASE_ITEM_DEFS.find((d) => d.id === 'herb') },
        ],
      };
  });
}
const sold = (extra: any = {}) => ({
  id: '30',
  seller_id: '7',
  buyer_id: '8',
  item_id: 'herb',
  qty: 3,
  price: 1000,
  fee_pct: 5,
  status: 'sold',
  expired: false,
  ...extra,
});
const MOVES = /UPDATE users|INSERT INTO rpg_inventory|DELETE FROM rpg_inventory|UPDATE rpg_inventory|UPDATE rpg_market_listings/;

describe('役割', () => {
  it('統括ロール → manager、運営は manager、従業員ロールやほかは null', async () => {
    const { pool } = world();
    expect(await staffRole(pool, 'g', [MGR])).toBe('manager');
    expect(await staffRole(pool, 'g', [EMP])).toBeNull();
    expect(await staffRole(pool, 'g', [ADM])).toBe('manager');
    expect(await staffRole(pool, 'g', ['444444444444444444'])).toBeNull();
  });
  it('従業員ロールは表示ONで viewer、編集ONで employee', async () => {
    const { pool: viewPool } = fakePool((sql) => {
      if (/FROM shop_settings/.test(sql)) return { rows: [{ employee_role_id: EMP, manager_role_id: MGR }] };
      if (/FROM bot_settings/.test(sql)) {
        return {
          rows: [
            { setting_key: 'ADMIN_ROLE_IDS', setting_value: JSON.stringify([ADM]) },
            { setting_key: 'SHOP_RPG_EMPLOYEE_VIEW', setting_value: 'true' },
            { setting_key: 'SHOP_RPG_EMPLOYEE_EDIT', setting_value: 'false' },
          ],
        };
      }
    });
    expect(await staffRole(viewPool, 'g', [EMP])).toBe('viewer');

    const { pool: editPool } = fakePool((sql) => {
      if (/FROM shop_settings/.test(sql)) return { rows: [{ employee_role_id: EMP, manager_role_id: MGR }] };
      if (/FROM bot_settings/.test(sql)) {
        return {
          rows: [
            { setting_key: 'ADMIN_ROLE_IDS', setting_value: JSON.stringify([ADM]) },
            { setting_key: 'SHOP_RPG_EMPLOYEE_VIEW', setting_value: 'false' },
            { setting_key: 'SHOP_RPG_EMPLOYEE_EDIT', setting_value: 'true' },
          ],
        };
      }
    });
    expect(await staffRole(editPool, 'g', [EMP])).toBe('employee');
  });
  it('ショップの設定が無いサーバーでは運営だけ', async () => {
    const { pool } = fakePool((sql) => {
      if (/FROM shop_settings/.test(sql)) throw Object.assign(new Error('no table'), { code: '42P01' });
      if (/FROM bot_settings/.test(sql)) return { rows: [] };
    });
    expect(await staffRole(pool, 'g', [EMP])).toBeNull();
  });
});

describe('操作の権限', () => {
  it('役割の無い人や閲覧のみは何もできない', async () => {
    const { pool, calls } = world({ listing: sold() });
    expect(await staffAction(pool, 'g', '5', null, { action: 'market_remove', id: '30' })).toMatchObject({ ok: false, status: 403 });
    expect(await staffAction(pool, 'g', '5', 'viewer', { action: 'market_remove', id: '30' })).toMatchObject({ ok: false, status: 403 });
    expect(has(calls, MOVES)).toBe(false);
  });
  it('従業員は取り消し・利用停止ができない', async () => {
    for (const body of [
      { action: 'market_revert', id: '30' },
      { action: 'ban', user_id: '888888888888888888' },
      { action: 'unban', user_id: '888888888888888888' },
    ]) {
      const { pool, calls } = world({ listing: sold() });
      expect(await staffAction(pool, 'g', '5', 'employee', body), body.action).toMatchObject({ ok: false, status: 403 });
      expect(has(calls, MOVES)).toBe(false);
      expect(has(calls, /rpg_market_bans/)).toBe(false);
    }
  });
  it('知らない操作は 400', async () => {
    const { pool } = world();
    expect(await staffAction(pool, 'g', '5', 'manager', { action: 'drop_table' })).toMatchObject({ ok: false, status: 400 });
  });
});

describe('従業員の操作', () => {
  it('出品の取り下げは品物を持ち主に戻し、市場と従業員の記録に残す', async () => {
    const { pool, calls } = world({ listing: sold({ status: 'active', buyer_id: null }) });
    expect(await staffAction(pool, 'g', '5', 'employee', { action: 'market_remove', id: '30', reason: '規約違反' })).toMatchObject({ ok: true });
    expect(calls.some((c) => /UPDATE rpg_market_listings/.test(c.sql) && c.params.includes('removed'))).toBe(true);
    expect(calls.some((c) => /rpg_inventory/.test(c.sql) && /INSERT|UPDATE/.test(c.sql) && c.params.includes('7'))).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_market_log/.test(c.sql) && c.params.includes('remove'))).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_staff_log/.test(c.sql) && c.params.includes('market_remove'))).toBe(true);
  });
  it('売れた出品は取り下げられない', async () => {
    const { pool, calls } = world({ listing: sold() });
    expect(await staffAction(pool, 'g', '5', 'employee', { action: 'market_remove', id: '30' })).toMatchObject({ ok: false, status: 409 });
    expect(has(calls, MOVES)).toBe(false);
  });
  it('運営ショップに出品を足すと記録が残る', async () => {
    const { pool, calls } = world();
    await staffAction(pool, 'g', '5', 'employee', {
      action: 'shop_save',
      id: null,
      listing: { item_id: 'herb', price: 10, stock: null, min_rank: 'none', sort: 0, is_active: true },
    });
    expect(has(calls, /INSERT INTO rpg_shop/)).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_staff_log/.test(c.sql) && c.params.includes('shop_save'))).toBe(true);
  });
  it('運営ショップの出品をやめると記録が残る', async () => {
    const { pool, calls } = world();
    expect(await staffAction(pool, 'g', '5', 'employee', { action: 'shop_delete', id: '9' })).toMatchObject({ ok: true });
    expect(has(calls, /DELETE FROM rpg_shop/)).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_staff_log/.test(c.sql) && c.params.includes('shop_delete'))).toBe(true);
  });
});

describe('統括の操作', () => {
  it('利用停止・解除は記録が残る', async () => {
    const { pool, calls } = world();
    expect(await staffAction(pool, 'g', '5', 'manager', { action: 'ban', user_id: '888888888888888888', reason: '詐欺' })).toMatchObject({ ok: true });
    expect(calls.some((c) => /INSERT INTO rpg_market_bans/.test(c.sql) && c.params.includes('888888888888888888'))).toBe(true);
    expect(await staffAction(pool, 'g', '5', 'manager', { action: 'unban', user_id: '888888888888888888' })).toMatchObject({ ok: true });
    expect(calls.some((c) => /DELETE FROM rpg_market_bans/.test(c.sql))).toBe(true);
    expect(calls.filter((c) => /INSERT INTO rpg_staff_log/.test(c.sql)).length).toBe(2);
  });
  it('おかしなユーザー ID は断る', async () => {
    const { pool, calls } = world();
    expect(await staffAction(pool, 'g', '5', 'manager', { action: 'ban', user_id: 'abc' })).toMatchObject({ ok: false, status: 400 });
    expect(has(calls, /INSERT INTO rpg_market_bans|DELETE FROM rpg_market_bans|INSERT INTO rpg_staff_log/)).toBe(false);
  });
});

describe('取引の取り消し', () => {
  it('買った人から品物と代金を戻し、売った人から代金を引いて品物を返す', async () => {
    const { pool, calls } = world({ listing: sold(), buyerInv: [{ id: '50', qty: 5 }] });
    const r = await revertSale(pool, 'g', '5', '30', '誤購入');
    expect(r).toMatchObject({ ok: true });
    // 売った人からは手数料を引いた代金（1000 - 50）
    expect(calls.some((c) => /balance = balance - /.test(c.sql) && c.params[0] === 950 && c.params.includes('7'))).toBe(true);
    // 買った人には払った代金を全部
    expect(calls.some((c) => /balance = balance \+ /.test(c.sql) && c.params[0] === 1000 && c.params.includes('8'))).toBe(true);
    expect(calls.some((c) => /UPDATE rpg_inventory SET qty = qty - \$1/.test(c.sql) && c.params[0] === 3)).toBe(true);
    expect(calls.some((c) => /UPDATE rpg_market_listings/.test(c.sql) && /reverted/.test(c.sql + c.params.join(',')))).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_market_log/.test(c.sql) && c.params.includes('revert'))).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_staff_log/.test(c.sql) && c.params.includes('market_revert'))).toBe(true);
  });
  it('買った人が品物を持っていない（足りない）ときは何も動かさず理由を返す', async () => {
    for (const inv of [[], [{ id: '50', qty: 2 }]]) {
      const { pool, calls } = world({ listing: sold(), buyerInv: inv });
      const r = await revertSale(pool, 'g', '5', '30');
      expect(r).toMatchObject({ ok: false, status: 409 });
      expect((r as any).error).toMatch(/買った人/);
      expect(has(calls, MOVES)).toBe(false);
    }
  });
  it('買った人の装備の順番待ちを取ってから装備中かを確かめる', async () => {
    const { pool, calls } = world({ listing: sold({ item_id: 'iron_sword', qty: 1 }), buyerInv: [{ id: '50', qty: 1 }] });
    expect(await revertSale(pool, 'g', '5', '30')).toMatchObject({ ok: true });
    const lock = calls.findIndex((c) => /pg_advisory_xact_lock/.test(c.sql) && c.params.includes('equip:g:8'));
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(calls.findIndex((c) => /SELECT equip_weapon/.test(c.sql)));
  });
  it('買った人が装備しているときも戻せない', async () => {
    const { pool, calls } = world({ listing: sold({ item_id: 'iron_sword', qty: 1 }), buyerInv: [{ id: '50', qty: 1 }], equipped: '50' });
    const r = await revertSale(pool, 'g', '5', '30');
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect(has(calls, MOVES)).toBe(false);
  });
  it('売った人の残高が足りないときは何も動かさず理由を返す', async () => {
    const { pool, calls } = world({ listing: sold(), buyerInv: [{ id: '50', qty: 5 }], sellerOk: false });
    const r = await revertSale(pool, 'g', '5', '30');
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect((r as any).error).toMatch(/売った人/);
    // 売った人の残高を引けなかった時点で止まる（その前は確かめるだけ）
    expect(has(calls, /balance = balance \+|INSERT INTO rpg_inventory|DELETE FROM rpg_inventory|UPDATE rpg_inventory|UPDATE rpg_market_listings/)).toBe(false);
  });
  it('売れていない出品は取り消せない', async () => {
    const { pool, calls } = world({ listing: sold({ status: 'active' }) });
    expect(await revertSale(pool, 'g', '5', '30')).toMatchObject({ ok: false, status: 409 });
    expect(has(calls, MOVES)).toBe(false);
  });
});

describe('後回しにした問題', () => {
  const between = (calls: { sql: string }[], re: RegExp) => {
    const i = calls.findIndex((c) => re.test(c.sql));
    const b = calls.map((c) => c.sql).lastIndexOf('BEGIN', i);
    const log = calls.findIndex((c, k) => k > i && /INSERT INTO rpg_staff_log/.test(c.sql));
    const commit = calls.findIndex((c, k) => k > log && /COMMIT/.test(c.sql));
    return i > -1 && b > -1 && b < i && log > i && commit > log;
  };
  it('運営ショップの保存・やめる・利用停止は、変更と記録を同じトランザクションで書く', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql) && !/JOIN/.test(sql)) return { rows: defRows() };
      if (/INSERT INTO rpg_shop/.test(sql)) return { rows: [{ id: 9 }] };
      if (/FROM rpg_shop s/.test(sql))
        return {
          rows: [
            { id: 9, item_id: 'herb', price: 10, stock: null, min_rank: 'none', sort: 0, is_active: true, data: BASE_ITEM_DEFS.find((d) => d.id === 'herb') },
          ],
        };
      if (/DELETE FROM rpg_shop|DELETE FROM rpg_market_bans/.test(sql)) return { rows: [], rowCount: 1 };
    });
    await staffAction(pool, 'g', '5', 'manager', {
      action: 'shop_save',
      id: null,
      listing: { item_id: 'herb', price: 10, stock: null, min_rank: 'none', sort: 0, is_active: true },
    });
    expect(between(calls, /INSERT INTO rpg_shop/)).toBe(true);
    await staffAction(pool, 'g', '5', 'manager', { action: 'shop_delete', id: '9' });
    expect(between(calls, /DELETE FROM rpg_shop/)).toBe(true);
    await staffAction(pool, 'g', '5', 'manager', { action: 'ban', user_id: '888888888888888888' });
    expect(between(calls, /INSERT INTO rpg_market_bans/)).toBe(true);
    await staffAction(pool, 'g', '5', 'manager', { action: 'unban', user_id: '888888888888888888' });
    expect(between(calls, /DELETE FROM rpg_market_bans/)).toBe(true);
  });
  it('無い出品をやめる・止めていない人を解除するのは 404 で、記録しない', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/DELETE FROM/.test(sql)) return { rows: [], rowCount: 0 };
    });
    expect(await staffAction(pool, 'g', '5', 'manager', { action: 'shop_delete', id: '9' })).toMatchObject({ ok: false, status: 404 });
    expect(await staffAction(pool, 'g', '5', 'manager', { action: 'unban', user_id: '888888888888888888' })).toMatchObject({ ok: false, status: 404 });
    expect(has(calls, /INSERT INTO rpg_staff_log/)).toBe(false);
  });
  it('ショップ管理を開くと期限切れを先に戻す', async () => {
    const { pool, calls } = world();
    await loadStaffView(pool, 'g', 'employee');
    expect(has(calls, /SKIP LOCKED/)).toBe(true);
  });
});
