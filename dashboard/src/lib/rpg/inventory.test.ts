import { describe, expect, it } from 'vitest';
import { fakePool } from './fakePool';
import { addItems, equipItem, loadInventory } from './inventory';
import { BASE_ITEM_DEFS } from './items';
import { loadRpgProfile } from './server';
import { normalizeRpgSettings } from './shared';

const defs = new Map(BASE_ITEM_DEFS.map((d) => [d.id, d]));
const settings = normalizeRpgSettings({ is_enabled: true });
const sword = defs.get('iron_sword')!;
const wand = defs.get('crystal_wand')!; // サブ以上
const coat = defs.get('leather_coat')!;
const profileWrites = (calls: { sql: string }[]) => calls.filter((c) => /INSERT INTO rpg_profiles|UPDATE rpg_profiles/.test(c.sql));

describe('素材の持てる数', () => {
  it('ふつうは 9999 まで。ただし前より減らすことはない', async () => {
    const { pool, calls } = fakePool((sql) => (/UPDATE rpg_inventory/.test(sql) ? { rows: [{ id: '1' }], rowCount: 1 } : undefined));
    await addItems(pool, '1', '2', [{ item_id: 'herb', qty: 3 }], defs, 'test');
    expect(calls.find((c) => /UPDATE rpg_inventory/.test(c.sql))!.sql).toMatch(/GREATEST\(qty, LEAST\(9999, qty \+ \$4\)\)/);
  });
  it('uncapped なら超えても全部入れる', async () => {
    const { pool, calls } = fakePool(() => undefined);
    await addItems(pool, '1', '2', [{ item_id: 'herb', qty: 12000 }], defs, 'test', { uncapped: true });
    expect(calls.find((c) => /UPDATE rpg_inventory/.test(c.sql))!.sql).not.toMatch(/LEAST/);
    expect(calls.find((c) => /INSERT INTO rpg_inventory/.test(c.sql))!.params).toContain(12000);
  });
});

describe('装備', () => {
  it('装備は「装備の順番待ち」を取ってから、持ち物を確かめて書く（出品・取り消しと同時に走らない）', async () => {
    const { pool, calls } = fakePool((sql) => (/FROM rpg_inventory/.test(sql) ? { rows: [{ item_id: sword.id, data: sword }] } : undefined));
    expect(await equipItem(pool, '1', '2', 'weapon', '55', 'main')).toMatchObject({ ok: true });
    const lock = calls.findIndex((c) => /pg_advisory_xact_lock/.test(c.sql) && c.params.includes('equip:1:2'));
    const read = calls.findIndex((c) => /FROM rpg_inventory/.test(c.sql));
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(read);
    expect(calls.some((c) => /BEGIN/.test(c.sql))).toBe(true);
  });
  it('他人の持ち物は装備できない', async () => {
    const { pool, calls } = fakePool(() => undefined);
    const r = await equipItem(pool, '1', '2', 'weapon', '55', 'main');
    expect(r).toMatchObject({ ok: false, status: 404 });
    expect(profileWrites(calls).length).toBe(0);
  });
  it('ランクが足りない品物は装備できない', async () => {
    const { pool, calls } = fakePool((sql) => (/FROM rpg_inventory/.test(sql) ? { rows: [{ item_id: wand.id, data: wand }] } : undefined));
    const r = await equipItem(pool, '1', '2', 'weapon', '55', 'new');
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(profileWrites(calls).length).toBe(0);
  });
  it('種類の違う枠には装備できない', async () => {
    const { pool } = fakePool((sql) => (/FROM rpg_inventory/.test(sql) ? { rows: [{ item_id: coat.id, data: coat }] } : undefined));
    expect(await equipItem(pool, '1', '2', 'weapon', '55', 'main')).toMatchObject({ ok: false, status: 400 });
  });
  it('自分の武器なら装備でき、null なら外す', async () => {
    const { pool, calls } = fakePool((sql) => (/FROM rpg_inventory/.test(sql) ? { rows: [{ item_id: sword.id, data: sword }] } : undefined));
    expect(await equipItem(pool, '1', '2', 'weapon', '55', 'none')).toEqual({ ok: true });
    expect(profileWrites(calls)[0].sql).toMatch(/equip_weapon/);
    const off = fakePool(() => undefined);
    expect(await equipItem(off.pool, '1', '2', 'armor', null, 'none')).toEqual({ ok: true });
    expect(profileWrites(off.calls)[0].sql).toMatch(/equip_armor/);
  });
});

describe('持ち物を増やす', () => {
  it('素材は既存の行に足し、武器は個数ぶん行を作る', async () => {
    const { pool, calls } = fakePool((sql) => (/UPDATE rpg_inventory SET qty/.test(sql) ? { rows: [{ id: 1 }], rowCount: 1 } : undefined));
    await addItems(
      pool,
      '1',
      '2',
      [
        { item_id: 'herb', qty: 3 },
        { item_id: 'iron_sword', qty: 2 },
      ],
      defs,
      'test'
    );
    const upd = calls.filter((c) => /UPDATE rpg_inventory SET qty/.test(c.sql));
    expect(upd.length).toBe(1);
    expect(upd[0].params).toContain('herb');
    const ins = calls.filter((c) => /INSERT INTO rpg_inventory/.test(c.sql));
    expect(ins.length).toBe(1);
    expect(ins[0].params).toContain('iron_sword');
    expect(ins[0].params).toContain(2);
  });
  it('素材の行が無ければ作る', async () => {
    const { pool, calls } = fakePool(() => undefined);
    await addItems(pool, '1', '2', [{ item_id: 'herb', qty: 3 }], defs, 'test');
    expect(calls.some((c) => /INSERT INTO rpg_inventory/.test(c.sql) && c.params.includes('herb'))).toBe(true);
  });
  it('定義の無い品物は飛ばす', async () => {
    const { pool, calls } = fakePool(() => undefined);
    await addItems(pool, '1', '2', [{ item_id: 'ghost', qty: 1 }], defs, 'test');
    expect(calls.some((c) => /rpg_inventory/.test(c.sql) && c.params.includes('ghost'))).toBe(false);
  });
});

describe('持ち物の一覧', () => {
  it('非表示の品物も出し、定義が無ければ仮の名前', async () => {
    const hidden = { ...sword, is_active: false };
    const { pool } = fakePool((sql) => {
      if (/FROM rpg_inventory/.test(sql))
        return {
          rows: [
            { inv_id: '5', item_id: sword.id, qty: 1, data: hidden },
            { inv_id: '6', item_id: 'gone', qty: 1, data: null },
          ],
        };
      if (/FROM rpg_profiles/.test(sql)) return { rows: [{ alloc: {}, equip_weapon: '5', equip_armor: null, equip_title: null }] };
    });
    const items = await loadInventory(pool, '1', '2');
    expect(items[0]).toMatchObject({ inv_id: '5', equipped: true, item: { name: sword.name, is_active: false } });
    expect(items[1].item.name).toBe('（なくなった品物）');
  });
});

describe('素材の行が分かれない', () => {
  it('素材を足す前に、同じ人・同じ素材のロックを取る', async () => {
    const { pool, calls } = fakePool(() => undefined);
    await addItems(pool, '1', '2', [{ item_id: 'herb', qty: 2 }], defs, 'test');
    const lock = calls.findIndex((c) => /pg_advisory_xact_lock/.test(c.sql));
    const write = calls.findIndex((c) => /rpg_inventory/.test(c.sql));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(lock).toBeLessThan(write);
    expect(calls[lock].params).toEqual(['1', '2', 'herb']);
  });
});

describe('覚えた魔法', () => {
  it('プロフィールに srv_ 付きで出る（定義が無いものは出さない）', async () => {
    const tome = BASE_ITEM_DEFS.find((d) => d.id === 'tome_frost')!;
    const { pool } = fakePool((sql) => {
      if (/FROM rpg_profiles/.test(sql))
        return { rows: [{ alloc: {}, equip_weapon: null, equip_armor: null, equip_title: null, spells: ['tome_frost', 'gone'] }] };
      if (/FROM rpg_item_defs/.test(sql) && /ANY/.test(sql)) return { rows: [{ data: { ...tome, is_active: false } }] };
    });
    const p = await loadRpgProfile(pool, '1', '2', settings, 'none');
    expect(p.spells).toEqual([{ id: 'srv_tome_frost', ...tome.spell }]);
  });
});

describe('プロフィールの装備', () => {
  it('装備と gear_bonus を返す', async () => {
    const { pool } = fakePool((sql) => {
      if (/FROM rpg_profiles/.test(sql)) return { rows: [{ alloc: {}, equip_weapon: '5', equip_armor: '6', equip_title: null }] };
      if (/FROM rpg_inventory/.test(sql))
        return {
          rows: [
            { inv_id: '5', data: sword },
            { inv_id: '6', data: coat },
          ],
        };
    });
    const p = await loadRpgProfile(pool, '1', '2', settings, 'main');
    expect(p.equipment.weapon?.id).toBe('iron_sword');
    expect(p.equipment.armor?.id).toBe('leather_coat');
    expect(p.equipment.title).toBeNull();
    expect(p.gear_bonus).toEqual({ hp: 10, atk: 6, mag: 0, def: 4 });
    expect(p.gear_blocked).toEqual([]);
  });

  it('ランクが足りなくなった装備は上乗せされず、gear_blocked に出る（装備の記録は消さない）', async () => {
    const wand = defs.get('crystal_wand')!; // サブ以上
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_profiles/.test(sql)) return { rows: [{ alloc: {}, equip_weapon: '5', equip_armor: '6', equip_title: null }] };
      if (/FROM rpg_inventory/.test(sql))
        return {
          rows: [
            { inv_id: '5', data: wand },
            { inv_id: '6', data: coat },
          ],
        };
    });
    const low = await loadRpgProfile(pool, '1', '2', settings, 'new');
    expect(low.equipment.weapon).toBeNull();
    expect(low.gear_blocked).toEqual(['weapon']);
    expect(low.gear_bonus).toEqual({ hp: 10, atk: 0, mag: 0, def: 4 });
    expect(calls.some((c) => /UPDATE rpg_profiles|equip_weapon = /.test(c.sql))).toBe(false);
    const ok = await loadRpgProfile(pool, '1', '2', settings, 'sub');
    expect(ok.equipment.weapon?.id).toBe('crystal_wand');
    expect(ok.gear_blocked).toEqual([]);
  });
});
