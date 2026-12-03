import { describe, expect, it } from 'vitest';
import { fakePool } from './fakePool';
import { claimDrops, craft, gatherAt, learnTome, listRecipes } from './craftServer';
import { normalizeRpgSettings } from './shared';
import { BASE_ITEM_DEFS } from './items';
import { BASE_RECIPES } from './crafting';

const def = (id: string) => BASE_ITEM_DEFS.find((d) => d.id === id)!;
const has = (calls: { sql: string }[], re: RegExp) => calls.some((c) => re.test(c.sql));
const recipeRows = () => BASE_RECIPES.map((r) => ({ data: r }));
const defRows = () => BASE_ITEM_DEFS.map((d) => ({ data: d }));

/** 鉄の剣のレシピ: 鉄鉱石4・樫の木材1 */
function craftPool(inv: { id: string; item_id: string; qty: number }[], opts: { balance?: number | null; recipe?: any } = {}) {
  return fakePool((sql) => {
    if (/FROM rpg_recipes/.test(sql)) return { rows: opts.recipe ? [{ data: opts.recipe }] : recipeRows() };
    if (/FROM rpg_item_defs/.test(sql)) return { rows: defRows() };
    if (/FROM rpg_inventory/.test(sql) && /FOR UPDATE/.test(sql)) return { rows: inv };
    if (/UPDATE users SET balance/.test(sql))
      return opts.balance === null ? { rows: [], rowCount: 0 } : { rows: [{ balance: opts.balance ?? 900 }], rowCount: 1 };
  });
}

describe('レシピの一覧', () => {
  it('最初に基本レシピを入れ、非表示は出さない', async () => {
    const hidden = { ...BASE_RECIPES[0], is_active: false };
    const { pool, calls } = fakePool((sql) => {
      if (/SELECT data FROM rpg_recipes/.test(sql)) return { rows: [{ data: hidden }, ...recipeRows().slice(1)] };
      if (/FROM rpg_item_defs/.test(sql)) return { rows: defRows() };
    });
    const list = await listRecipes(pool, '1');
    expect(list.find((r) => r.id === hidden.id)).toBeUndefined();
    expect(list.length).toBe(BASE_RECIPES.length - 1);
    expect(has(calls, /INSERT INTO rpg_recipes/)).toBe(true);
    expect((await listRecipes(pool, '1', { includeHidden: true })).length).toBe(BASE_RECIPES.length);
  });
});

describe('作る', () => {
  it('素材が足りれば減らして品物を足す（0 になった行は消す）', async () => {
    const { pool, calls } = craftPool([
      { id: '1', item_id: 'iron_ore', qty: 3 },
      { id: '2', item_id: 'iron_ore', qty: 2 },
      { id: '3', item_id: 'oak_wood', qty: 1 },
    ]);
    const r = await craft(pool, '1', '2', 'craft_iron_sword', 'none');
    expect(r).toMatchObject({ ok: true, item: { id: 'iron_sword' }, qty: 1, balance: null });
    expect(calls.some((c) => /DELETE FROM rpg_inventory/.test(c.sql) && c.params.includes('1'))).toBe(true);
    expect(calls.some((c) => /UPDATE rpg_inventory SET qty = qty - /.test(c.sql) && c.params.includes('2') && c.params.includes(1))).toBe(true);
    expect(calls.some((c) => /DELETE FROM rpg_inventory/.test(c.sql) && c.params.includes('3'))).toBe(true);
    expect(calls.some((c) => /INSERT INTO rpg_inventory/.test(c.sql) && c.params.includes('iron_sword'))).toBe(true);
    expect(has(calls, /UPDATE users SET balance/)).toBe(false);
    expect(has(calls, /COMMIT/)).toBe(true);
  });
  it('素材が足りなければ何も動かない', async () => {
    const { pool, calls } = craftPool([{ id: '1', item_id: 'iron_ore', qty: 3 }]);
    expect(await craft(pool, '1', '2', 'craft_iron_sword', 'none')).toMatchObject({ ok: false, status: 400, error: '素材が足りません' });
    expect(has(calls, /DELETE FROM rpg_inventory|UPDATE rpg_inventory|INSERT INTO rpg_inventory/)).toBe(false);
  });
  it('通貨が足りなければ素材も品物も動かない', async () => {
    const { pool, calls } = craftPool(
      [
        { id: '1', item_id: 'magic_crystal', qty: 2 },
        { id: '2', item_id: 'wisp_dust', qty: 2 },
      ],
      { balance: null }
    );
    expect(await craft(pool, '1', '2', 'craft_tome_frost', 'none')).toMatchObject({ ok: false, error: '通貨が足りません' });
    expect(has(calls, /DELETE FROM rpg_inventory|UPDATE rpg_inventory|INSERT INTO rpg_inventory/)).toBe(false);
  });
  it('通貨がかかるレシピは払った残高を返す', async () => {
    const { pool } = craftPool(
      [
        { id: '1', item_id: 'magic_crystal', qty: 2 },
        { id: '2', item_id: 'wisp_dust', qty: 5 },
      ],
      { balance: 400 }
    );
    expect(await craft(pool, '1', '2', 'craft_tome_frost', 'none')).toMatchObject({ ok: true, balance: 400, item: { id: 'tome_frost' } });
  });
  it('無い・非表示のレシピは 404、ランク不足は 403', async () => {
    const inv = [
      { id: '1', item_id: 'magic_crystal', qty: 9 },
      { id: '2', item_id: 'oak_wood', qty: 9 },
    ];
    expect(await craft(craftPool(inv).pool, '1', '2', 'nope', 'main')).toMatchObject({ ok: false, status: 404 });
    expect(await craft(craftPool(inv).pool, '1', '2', 'BAD!', 'main')).toMatchObject({ ok: false, status: 404 });
    const hidden = craftPool(inv, { recipe: { ...BASE_RECIPES[0], is_active: false } });
    expect(await craft(hidden.pool, '1', '2', BASE_RECIPES[0].id, 'main')).toMatchObject({ ok: false, status: 404 });
    const low = craftPool(inv);
    expect(await craft(low.pool, '1', '2', 'craft_crystal_wand', 'new')).toMatchObject({ ok: false, status: 403 });
    expect(has(low.calls, /FOR UPDATE/)).toBe(false);
  });
});

describe('魔導書を使う', () => {
  const tomeRow = (over: Record<string, any> = {}) => ({ id: '9', item_id: 'tome_frost', data: def('tome_frost'), ...over });
  it('自分の魔導書なら消して覚える', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_inventory/.test(sql)) return { rows: [tomeRow()] };
      if (/SELECT spells FROM rpg_profiles/.test(sql)) return { rows: [{ spells: ['tome_cure'] }] };
    });
    const r = await learnTome(pool, '1', '2', '9');
    expect(r).toMatchObject({ ok: true, spell: { id: 'srv_tome_frost', name: 'フロスト' } });
    expect(calls.some((c) => /DELETE FROM rpg_inventory/.test(c.sql) && c.params.includes('9'))).toBe(true);
    expect(calls.some((c) => /UPDATE rpg_profiles SET spells/.test(c.sql) && c.params.includes('tome_frost'))).toBe(true);
    const sel = calls.find((c) => /FROM rpg_inventory/.test(c.sql))!;
    expect(sel.sql).toMatch(/user_id = \$3/);
    expect(sel.sql).toMatch(/FOR UPDATE/);
  });
  it('覚え済みなら 409 で何も減らさない', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_inventory/.test(sql)) return { rows: [tomeRow()] };
      if (/SELECT spells FROM rpg_profiles/.test(sql)) return { rows: [{ spells: ['tome_frost'] }] };
    });
    expect(await learnTome(pool, '1', '2', '9')).toMatchObject({ ok: false, status: 409, error: 'もう覚えています' });
    expect(has(calls, /DELETE FROM rpg_inventory|UPDATE rpg_profiles SET spells/)).toBe(false);
  });
  it('他人・無い行は 404、魔導書でなければ 400', async () => {
    expect(await learnTome(fakePool(() => undefined).pool, '1', '2', '9')).toMatchObject({ ok: false, status: 404 });
    expect(await learnTome(fakePool(() => undefined).pool, '1', '2', 'x')).toMatchObject({ ok: false, status: 404 });
    const sword = fakePool((sql) => (/FROM rpg_inventory/.test(sql) ? { rows: [tomeRow({ item_id: 'iron_sword', data: def('iron_sword') })] } : undefined));
    expect(await learnTome(sword.pool, '1', '2', '9')).toMatchObject({ ok: false, status: 400 });
    expect(has(sword.calls, /DELETE FROM rpg_inventory/)).toBe(false);
  });
});

const settings = normalizeRpgSettings({ is_enabled: true, drop_daily_limit: 5, gather_cooldown_min: 60 });

describe('戦闘で落とす素材', () => {
  const dropPool = (counted: boolean) =>
    fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: defRows() };
      if (/INSERT INTO rpg_drop_days/.test(sql)) return counted ? { rows: [{ count: 2 }], rowCount: 1 } : { rows: [], rowCount: 0 };
    });
  it('サーバーが決めた素材を足し、残り回数を返す', async () => {
    const { pool, calls } = dropPool(true);
    const r = await claimDrops(pool, '1', '2', ['wolf'], settings, () => 0);
    expect(r).toEqual({ items: [{ item_id: 'wolf_fang', qty: 1, name: '狼の牙' }], left: 3 });
    const cnt = calls.find((c) => /INSERT INTO rpg_drop_days/.test(c.sql))!;
    expect(cnt.sql).toMatch(/count < \$4/);
    expect(cnt.params).toContain(5);
    expect(calls.some((c) => /INSERT INTO rpg_inventory|UPDATE rpg_inventory/.test(c.sql))).toBe(true);
  });
  it('1日の上限に達していたら何も足さない', async () => {
    const { pool, calls } = dropPool(false);
    expect(await claimDrops(pool, '1', '2', ['wolf'], settings, () => 0)).toEqual({ items: [], left: 0 });
    expect(has(calls, /INSERT INTO rpg_inventory|UPDATE rpg_inventory/)).toBe(false);
  });
  it('何も落ちなければ回数を使わない。知らない敵・配列でない入力は空', async () => {
    for (const input of [['wolf'], ['nope'], 'wolf', null, [{ x: 1 }]]) {
      const { pool, calls } = dropPool(true);
      const r = await claimDrops(pool, '1', '2', input, settings, () => (Array.isArray(input) && input[0] === 'wolf' ? 0.99 : 0));
      expect(r.items).toEqual([]);
      expect(has(calls, /INTO rpg_drop_days|INSERT INTO rpg_inventory|UPDATE rpg_inventory/)).toBe(false);
    }
  });
  it('上限 0 なら落とさない', async () => {
    const { pool, calls } = dropPool(true);
    expect((await claimDrops(pool, '1', '2', ['wolf'], { ...settings, drop_daily_limit: 0 }, () => 0)).items).toEqual([]);
    expect(has(calls, /INTO rpg_drop_days/)).toBe(false);
  });
});

describe('採集', () => {
  const gatherPool = (ok: boolean, waitMin = 12) =>
    fakePool((sql) => {
      if (/FROM rpg_item_defs/.test(sql)) return { rows: defRows() };
      if (/INSERT INTO rpg_gathers/.test(sql)) return ok ? { rows: [{ ok: 1 }], rowCount: 1 } : { rows: [], rowCount: 0 };
      if (/SELECT .* FROM rpg_gathers/.test(sql)) return { rows: [{ wait_min: waitMin }] };
    });
  it('待ち時間が過ぎていれば採れる', async () => {
    const { pool, calls } = gatherPool(true);
    expect(await gatherAt(pool, '1', '2', 'forest_herb1', settings)).toEqual({ ok: true, item_id: 'herb', qty: 2, name: '薬草' });
    const g = calls.find((c) => /INSERT INTO rpg_gathers/.test(c.sql))!;
    expect(g.sql).toMatch(/make_interval/);
    expect(g.params).toContain(60);
    expect(has(calls, /INSERT INTO rpg_inventory|UPDATE rpg_inventory/)).toBe(true);
  });
  it('待ち時間中は 429 と残り分', async () => {
    const { pool, calls } = gatherPool(false, 12);
    expect(await gatherAt(pool, '1', '2', 'forest_herb1', settings)).toMatchObject({
      ok: false,
      status: 429,
      wait_min: 12,
      error: 'まだ採れません（あと 12 分）',
    });
    expect(has(calls, /INSERT INTO rpg_inventory|UPDATE rpg_inventory/)).toBe(false);
  });
  it('知らない場所は 404', async () => {
    const { pool, calls } = gatherPool(true);
    expect(await gatherAt(pool, '1', '2', 'nope', settings)).toMatchObject({ ok: false, status: 404 });
    expect(await gatherAt(pool, '1', '2', 42 as any, settings)).toMatchObject({ ok: false, status: 404 });
    expect(has(calls, /INTO rpg_gathers/)).toBe(false);
  });
});

describe('職業とクラフト', () => {
  it('鍛冶師は武器のレシピの素材が少なくて済む（鉄鉱石 4→4、ここでは 5 個のレシピで 4 個）', async () => {
    const rec = { ...BASE_RECIPES.find((r) => r.id === 'craft_iron_sword')!, inputs: [{ item_id: 'iron_ore', qty: 5 }] };
    const { pool, calls } = craftPool([{ id: '1', item_id: 'iron_ore', qty: 4 }], { recipe: rec });
    const r = await craft(pool, '1', '2', 'craft_iron_sword', 'none', 'smith');
    expect(r.ok).toBe(true);
    expect(calls.some((c) => /DELETE FROM rpg_inventory/.test(c.sql) && c.params.includes('1'))).toBe(true);
    const { pool: p2 } = craftPool([{ id: '1', item_id: 'iron_ore', qty: 4 }], { recipe: rec });
    expect(await craft(p2, '1', '2', 'craft_iron_sword', 'none', 'mage')).toMatchObject({ ok: false, error: '素材が足りません' });
  });
});
