import { describe, expect, it } from 'vitest';
import { applyEnchant, ascendGear, enhanceGear, exchangeColorless, levelUpGear } from './enchantServer';
import { fakePool } from './fakePool';
import { useConsumable } from './inventory';
import { BASE_ITEM_DEFS } from './items';
import { createListing } from './market';
import { buyListing } from './shop';
import { DEFAULT_RPG_SETTINGS } from './shared';

const sword = BASE_ITEM_DEFS.find((d) => d.id === 'iron_sword')!;
const potion = BASE_ITEM_DEFS.find((d) => d.type === 'consumable' && d.effect?.hp && !d.effect?.battle_only && !d.effect?.boss_only)!;
const smoke = BASE_ITEM_DEFS.find((d) => d.type === 'consumable' && d.effect?.escape)!;
const bossSeal = BASE_ITEM_DEFS.find((d) => d.type === 'consumable' && d.effect?.boss_only)!;

describe('強化工房（enhanceGear / applyEnchant）', () => {
  it('強化成功で enhance_lv が +1 され、通貨と素材が減る', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: BASE_ITEM_DEFS.map((d) => ({ data: d })) };
      if (/FROM rpg_inventory i/.test(sql)) return { rows: [{ id: '10', item_id: 'iron_sword', enhance_lv: 0, data: sword }] };
      if (/SELECT balance FROM users/.test(sql)) return { rows: [{ balance: 500 }] };
      if (/FROM rpg_inventory WHERE guild_id/.test(sql)) return { rows: [{ id: '20', qty: 3 }] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 400 }], rowCount: 1 };
    });
    const r = await enhanceGear(pool, '1', '2', '10', { roll: () => 0.1 });
    expect(r).toMatchObject({ ok: true, success: true, enhance_lv: 1, balance: 400 });
    expect(calls.some((c) => /UPDATE rpg_inventory SET enhance_lv = \$1/.test(c.sql) && c.params[0] === 1)).toBe(true);
  });

  it('強化失敗でも破損・強化値ダウンせず、通貨と素材のみ消費する', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: BASE_ITEM_DEFS.map((d) => ({ data: d })) };
      if (/FROM rpg_inventory i/.test(sql)) return { rows: [{ id: '10', item_id: 'iron_sword', enhance_lv: 5, data: sword }] };
      if (/SELECT balance FROM users/.test(sql)) return { rows: [{ balance: 2000 }] };
      if (/FROM rpg_inventory WHERE guild_id/.test(sql)) return { rows: [{ id: '20', qty: 5 }] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 1350 }], rowCount: 1 };
    });
    // +6 は成功率 70% → roll=0.95 で失敗
    const r = await enhanceGear(pool, '1', '2', '10', { roll: () => 0.95 });
    expect(r).toMatchObject({ ok: true, success: false, enhance_lv: 5, balance: 1350 });
    expect(calls.some((c) => /UPDATE rpg_inventory SET enhance_lv/.test(c.sql))).toBe(false);
    expect(calls.some((c) => /DELETE FROM rpg_inventory WHERE id = \$1/.test(c.sql) && c.params[0] === '10')).toBe(false);
  });

  it('最大 +10 の装備はそれ以上強化できない', async () => {
    const { pool } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: BASE_ITEM_DEFS.map((d) => ({ data: d })) };
      if (/FROM rpg_inventory i/.test(sql)) return { rows: [{ id: '10', item_id: 'iron_sword', enhance_lv: 10, data: sword }] };
    });
    const r = await enhanceGear(pool, '1', '2', '10');
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it('刻印は 100% 成功し、既存刻印を上書きできる', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: BASE_ITEM_DEFS.map((d) => ({ data: d })) };
      if (/FROM rpg_inventory i/.test(sql)) return { rows: [{ id: '10', item_id: 'iron_sword', enchant_id: 'frost', data: sword }] };
      if (/SELECT balance FROM users/.test(sql)) return { rows: [{ balance: 1000 }] };
      if (/FROM rpg_inventory WHERE guild_id/.test(sql)) return { rows: [{ id: '30', qty: 2 }] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 700 }], rowCount: 1 };
    });
    const r = await applyEnchant(pool, '1', '2', '10', 'flame');
    expect(r).toMatchObject({ ok: true, enchant_id: 'flame', balance: 700 });
    expect(calls.some((c) => /UPDATE rpg_inventory SET enchant_id = \$1/.test(c.sql) && c.params[0] === 'flame')).toBe(true);
  });
});

describe('装備レベルアップ・限界突破（levelUpGear / ascendGear）', () => {
  it('経験値素材で装備レベルが上がり、上限到達時はレベルアップを拒否して限界突破できる', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: BASE_ITEM_DEFS.map((d) => ({ data: d })) };
      if (/FROM rpg_inventory i/.test(sql)) return { rows: [{ id: '10', item_id: 'iron_sword', enhance_lv: 0, gear_lv: 1, gear_exp: 0, gear_asc: 0, data: sword }] };
      if (/SELECT balance FROM users/.test(sql)) return { rows: [{ balance: 500 }] };
      if (/FROM rpg_inventory WHERE guild_id/.test(sql)) return { rows: [{ id: '20', qty: 5 }] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 440 }], rowCount: 1 };
    });
    const up = await levelUpGear(pool, '1', '2', '10', { enhance_crystal: 1 });
    expect(up).toMatchObject({ ok: true, prev_lv: 1, added_exp: 600, balance: 440 });
    if (up.ok) expect(up.gear_lv).toBeGreaterThan(1);
    expect(calls.some((c) => /UPDATE rpg_inventory SET gear_lv = \$1, gear_exp = \$2, gear_asc = \$3/.test(c.sql))).toBe(true);

    const { pool: pCap } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: BASE_ITEM_DEFS.map((d) => ({ data: d })) };
      if (/FROM rpg_inventory i/.test(sql)) return { rows: [{ id: '10', item_id: 'iron_sword', enhance_lv: 0, gear_lv: 20, gear_exp: 0, gear_asc: 0, data: sword }] };
    });
    expect(await levelUpGear(pCap, '1', '2', '10', { enhance_shard: 1 })).toMatchObject({ ok: false, status: 400 });

    const { pool: pAsc, calls: ascCalls } = fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: BASE_ITEM_DEFS.map((d) => ({ data: d })) };
      if (/FROM rpg_inventory i/.test(sql)) return { rows: [{ id: '10', item_id: 'iron_sword', enhance_lv: 0, gear_lv: 20, gear_exp: 0, gear_asc: 0, data: sword }] };
      if (/SELECT balance FROM users/.test(sql)) return { rows: [{ balance: 2000 }] };
      if (/FROM rpg_inventory WHERE guild_id/.test(sql)) return { rows: [{ id: '21', qty: 10 }] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 1200 }], rowCount: 1 };
    });
    const asc = await ascendGear(pAsc, '1', '2', '10');
    expect(asc).toMatchObject({ ok: true, gear_asc: 1, prev_cap: 20, cap: 40, balance: 1200 });
    expect(ascCalls.some((c) => /UPDATE rpg_inventory SET gear_lv = \$1, gear_exp = \$2, gear_asc = \$3/.test(c.sql) && c.params[2] === 1)).toBe(true);
  });
});

describe('無色の庭 専用交換所（exchangeColorless）', () => {
  it('無色の庭以外の派閥は 403 で拒否される', async () => {
    const { pool } = fakePool(() => undefined);
    expect(await exchangeColorless(pool, '1', '2', 'ex_ether_core', 'fire')).toMatchObject({ ok: false, status: 403 });
    expect(await exchangeColorless(pool, '1', '2', 'ex_ether_core', 'none')).toMatchObject({ ok: false, status: 403 });
  });
});

describe('第2弾: 派閥限定購入・派閥割引・市場出品制限・消耗品使用', () => {
  it('派閥限定商品は他派閥だと 403、対象派閥＋割引対象カテゴリは 15% 引きで買える', async () => {
    const row = {
      id: '8',
      item_id: 'iron_sword',
      shop_id: 'arms_forge',
      faction_only: 'fire',
      price: 200,
      stock: null,
      min_rank: 'none',
      sort: 0,
      is_active: true,
      data: sword,
    };
    const { pool: p1 } = fakePool((sql) => (/FROM rpg_shop/.test(sql) ? { rows: [row] } : undefined));
    expect(await buyListing(p1, '1', '2', '8', 'none', 'ice')).toMatchObject({ ok: false, status: 403 });

    const { pool: p2, calls } = fakePool((sql) => {
      if (/FROM rpg_shop/.test(sql)) return { rows: [row] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 830 }], rowCount: 1 };
    });
    const ok = await buyListing(p2, '1', '2', '8', 'none', 'fire');
    expect(ok).toMatchObject({ ok: true, paid: 170, balance: 830 });
    expect(calls.some((c) => /UPDATE users SET balance = balance - \$1/.test(c.sql) && c.params[0] === 170)).toBe(true);
  });

  it('強化・エンチャント・レベル育成済み装備は市場出品を 400 で拒否する', async () => {
    const { pool } = fakePool((sql) => {
      if (/COUNT\(\*\)::int AS n FROM rpg_market_listings/.test(sql)) return { rows: [{ n: 0 }] };
      if (/FROM rpg_inventory i/.test(sql)) return { rows: [{ id: '10', item_id: 'iron_sword', qty: 1, enhance_lv: 1, enchant_id: null, gear_lv: 1, gear_asc: 0, data: sword }] };
    });
    const r = await createListing(pool, '1', '2', { inv_id: '10', qty: 1, price: 500 }, DEFAULT_RPG_SETTINGS);
    expect(r).toMatchObject({ ok: false, status: 400, error: '強化・エンチャント済みの装備は市場に出品できません' });

    const { pool: pLv } = fakePool((sql) => {
      if (/COUNT\(\*\)::int AS n FROM rpg_market_listings/.test(sql)) return { rows: [{ n: 0 }] };
      if (/FROM rpg_inventory i/.test(sql)) return { rows: [{ id: '11', item_id: 'iron_sword', qty: 1, enhance_lv: 0, enchant_id: null, gear_lv: 5, gear_asc: 0, data: sword }] };
    });
    const rLv = await createListing(pLv, '1', '2', { inv_id: '11', qty: 1, price: 500 }, DEFAULT_RPG_SETTINGS);
    expect(rLv).toMatchObject({ ok: false, status: 400 });
  });

  it('消耗品使用: 戦闘専用・ボス専用をサーバー側で検証し、使用時に1個減らす', async () => {
    // 戦闘専用アイテムをフィールドで使おうとすると 400
    const { pool: p1 } = fakePool((sql) =>
      /FROM rpg_inventory i/.test(sql) ? { rows: [{ id: '50', item_id: smoke.id, qty: 2, data: smoke }] } : undefined
    );
    expect(await useConsumable(p1, '1', '2', '50', { inBattle: false, isBoss: false })).toMatchObject({ ok: false, status: 400 });

    // ボス専用アイテムを通常戦で使おうとすると 400
    const { pool: p2 } = fakePool((sql) =>
      /FROM rpg_inventory i/.test(sql) ? { rows: [{ id: '51', item_id: bossSeal.id, qty: 1, data: bossSeal }] } : undefined
    );
    expect(await useConsumable(p2, '1', '2', '51', { inBattle: true, isBoss: false })).toMatchObject({ ok: false, status: 400 });

    // 回復薬をフィールドで使うと成功して残り 1 個
    const { pool: p3, calls } = fakePool((sql) =>
      /FROM rpg_inventory i/.test(sql) ? { rows: [{ id: '52', item_id: potion.id, qty: 2, data: potion }] } : undefined
    );
    const ok = await useConsumable(p3, '1', '2', '52', { inBattle: false, isBoss: false });
    expect(ok).toMatchObject({ ok: true, remaining_qty: 1, item: { id: potion.id } });
    expect(calls.some((c) => /UPDATE rpg_inventory SET qty = qty - 1/.test(c.sql))).toBe(true);
  });
});
