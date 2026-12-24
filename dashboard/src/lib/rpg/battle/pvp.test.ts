import { describe, expect, it } from 'vitest';
import { SeededRng } from './rng';
import { PVP_MAX_TURNS, buildFighter, chooseAiMove, playVsAi, resolveTurn, sanitizeMove, startBattle, type PvpBattle, type PvpFighterState } from './pvp';
import { FACTION_DEFS } from '../factions';

const zero = { hp: 0, atk: 0, mag: 0, def: 0 };
const fighter = (id: string, attr: 'fire' | 'water' | 'wind' | 'light' = 'fire', bonus = zero) =>
  buildFighter({ user_id: id, name: id, attr, bonus, learned: [] });

describe('SeededRng', () => {
  it('同じ種なら同じ列', () => {
    const a = new SeededRng(42);
    const b = new SeededRng(42);
    const xs = [a.next(), a.next(), a.next()];
    expect([b.next(), b.next(), b.next()]).toEqual(xs);
    for (const x of xs) expect(x >= 0 && x < 1).toBe(true);
    expect(new SeededRng(43).next()).not.toBe(xs[0]);
  });
});

describe('buildFighter', () => {
  it('属性の基本能力に上乗せを足し、Lv1 の魔法と覚えた魔法を持つ', () => {
    const base = fighter('a');
    const f = buildFighter({
      user_id: 'a',
      name: 'A',
      attr: 'fire',
      bonus: { hp: 10, atk: 5, mag: 0, def: 0 },
      learned: [{ id: 'srv_tome_frost', name: 'フロスト', mp: 5, kind: 'attack', target: 'one', power: 24, desc: '', color: '#8fd0ff' }],
    });
    expect(f.atk).toBe(base.atk + 5);
    expect(f.maxhp).toBe(base.maxhp + 10);
    expect(f.spells.map((s) => s.id)).toEqual(['fire', 'srv_tome_frost']);
    expect(fighter('w', 'water').spells.map((s) => s.id)).toEqual(['aqua', 'heal']);
  });
  it('マイナスの上乗せでも 1 未満にならない', () => {
    const f = buildFighter({ user_id: 'a', name: 'A', attr: 'fire', bonus: { hp: -999, atk: -999, mag: -999, def: -999 }, learned: [] });
    expect(Math.min(f.maxhp, f.atk, f.mag, f.def)).toBe(1);
  });
});

describe('resolveTurn', () => {
  const start = () => startBattle(fighter('a'), fighter('b'), 12345);

  it('同じ種・同じ行動なら同じ結果で、入力を変えない', () => {
    const s = start();
    const copy = JSON.parse(JSON.stringify(s));
    const r1 = resolveTurn(s, { kind: 'attack' }, { kind: 'attack' });
    const r2 = resolveTurn(s, { kind: 'attack' }, { kind: 'attack' });
    expect(r1).toEqual(r2);
    expect(s).toEqual(copy);
    expect(r1.state.turn).toBe(1);
    expect(r1.state.rng).not.toBe(s.rng);
  });

  it('防御するとダメージが半分になり MP が戻る', () => {
    const s = start();
    s.a.mp = 0;
    // 同じ乱数で、防御あり・なしの b の攻撃を比べる
    const guarded = resolveTurn(s, { kind: 'guard' }, { kind: 'spell', spell_id: 'fire' });
    const plain = resolveTurn(s, { kind: 'attack' }, { kind: 'spell', spell_id: 'fire' });
    const g = guarded.events.find((e) => e.t === 'spell' && e.by === 'b') as any;
    const p = plain.events.find((e) => e.t === 'spell' && e.by === 'b') as any;
    expect(guarded.events[0]).toMatchObject({ t: 'guard', by: 'a' });
    expect(g.dmg).toBeLessThan(p.dmg);
    expect(guarded.state.a.mp).toBe(Math.ceil(s.a.maxmp * 0.1));
  });

  it('降参すると相手の勝ち', () => {
    const r = resolveTurn(start(), { kind: 'surrender' }, { kind: 'attack' });
    expect(r.state.over).toBe(true);
    expect(r.state.winner).toBe('b');
    expect(r.events.at(-1)).toEqual({ t: 'end', winner: 'b' });
  });

  it('HP が 0 になったら終わり、倒れた側は動かない', () => {
    const s = start();
    s.b.hp = 1;
    s.b.def = 1;
    let r = { state: s, events: [] as any[] };
    for (let i = 0; i < 10 && !r.state.over; i++) r = resolveTurn(r.state, { kind: 'attack' }, { kind: 'guard' });
    expect(r.state.over).toBe(true);
    expect(r.state.winner).toBe('a');
    expect(r.state.b.hp).toBe(0);
  });

  it(`${PVP_MAX_TURNS} ターンで終わり、HP の割合が高い方が勝つ・同じなら引き分け`, () => {
    const s = start();
    s.turn = PVP_MAX_TURNS - 1;
    const r = resolveTurn(s, { kind: 'guard' }, { kind: 'guard' });
    expect(r.state.over).toBe(true);
    expect(r.state.winner).toBe('draw');
    expect(r.events.map((e) => e.t)).toEqual(['guard', 'guard', 'timeout', 'end']);
    const s2 = start();
    s2.turn = PVP_MAX_TURNS - 1;
    s2.a.hp = Math.floor(s2.a.maxhp / 2);
    expect(resolveTurn(s2, { kind: 'guard' }, { kind: 'guard' }).state.winner).toBe('b');
  });

  it('終わった対戦は変わらない', () => {
    const s: PvpBattle = { ...start(), over: true, winner: 'a' };
    const r = resolveTurn(s, { kind: 'attack' }, { kind: 'attack' });
    expect(r.events).toEqual([]);
    expect(r.state).toEqual(s);
  });

  it('回復魔法は最大 HP まで', () => {
    const s = startBattle(fighter('a', 'water'), fighter('b'), 7);
    s.a.hp = s.a.maxhp - 3;
    const r = resolveTurn(s, { kind: 'spell', spell_id: 'heal' }, { kind: 'guard' });
    const ev = r.events.find((e) => e.t === 'spell') as any;
    expect(ev.heal).toBe(3);
    expect(r.state.a.mp).toBe(s.a.mp - 4);
  });

  it('playVsAi は b の行動を選んで1ターン進める', () => {
    const r = playVsAi(start(), { kind: 'attack' });
    expect(r.state.turn).toBe(1);
    expect(r.events.some((e) => 'by' in e && e.by === 'b')).toBe(true);
  });
});

describe('sanitizeMove', () => {
  const f = (): PvpFighterState => ({ ...fighter('a', 'water'), hp: 10, mp: 3, guard: false });
  it('持っていない魔法・MP 不足・知らない行動は null', () => {
    expect(sanitizeMove(f(), { kind: 'attack' })).toEqual({ kind: 'attack' });
    expect(sanitizeMove(f(), { kind: 'guard' })).toEqual({ kind: 'guard' });
    expect(sanitizeMove(f(), { kind: 'surrender' })).toEqual({ kind: 'surrender' });
    expect(sanitizeMove(f(), { kind: 'spell', spell_id: 'aqua' })).toEqual({ kind: 'spell', spell_id: 'aqua' });
    expect(sanitizeMove(f(), { kind: 'spell', spell_id: 'heal' })).toBeNull(); // MP 4 > 3
    expect(sanitizeMove(f(), { kind: 'spell', spell_id: 'flare' })).toBeNull();
    expect(sanitizeMove(f(), { kind: 'item' })).toBeNull();
    expect(sanitizeMove(f(), null)).toBeNull();
  });
});

describe('chooseAiMove', () => {
  it('MP の足りない魔法は選ばない', () => {
    const self: PvpFighterState = { ...fighter('a', 'water'), hp: 1, mp: 0, guard: false };
    const foe: PvpFighterState = { ...fighter('b'), hp: 50, mp: 10, guard: false };
    const rng = new SeededRng(1);
    for (let i = 0; i < 50; i++) {
      const m = chooseAiMove(self, foe, rng);
      expect(m.kind === 'attack' || m.kind === 'guard').toBe(true);
    }
  });
  it('HP が少なく回復できるときは回復することがある', () => {
    const self: PvpFighterState = { ...fighter('a', 'water'), hp: 1, mp: 20, guard: false };
    const foe: PvpFighterState = { ...fighter('b'), hp: 50, mp: 10, guard: false };
    const rng = new SeededRng(3);
    const moves = Array.from({ length: 20 }, () => chooseAiMove(self, foe, rng));
    expect(moves.some((m) => m.kind === 'spell' && m.spell_id === 'heal')).toBe(true);
  });
});

describe('派閥（PvP）', () => {
  it('光・妖聖の回復倍率は 1.15 倍', () => {
    const base = (rate?: number) => {
      const f = buildFighter({ user_id: 'a', name: 'A', attr: 'water', bonus: zero, learned: [], heal_rate: rate });
      const s = startBattle(f, fighter('b'), 7);
      s.a.hp = 1;
      return (resolveTurn(s, { kind: 'spell', spell_id: 'heal' }, { kind: 'guard' }).events.find((e) => e.t === 'spell') as any).heal;
    };
    expect(base(1.15)).toBe(Math.round(base() * 1.15));
  });

  it('buildFighter に派閥スキルと spd_bonus を渡せる', () => {
    const base = fighter('a');
    const f = buildFighter({
      user_id: 'a',
      name: 'A',
      attr: 'fire',
      bonus: zero,
      learned: [],
      spd_bonus: 4,
      faction: 'thunder',
      faction_skill: FACTION_DEFS.thunder.skill,
      first_strike_bonus: 0.2,
    });
    expect(f.spd).toBe(base.spd + 4);
    expect(f.faction).toBe('thunder');
    expect(f.first_strike_bonus).toBe(0.2);
    expect(f.spells.some((sp) => sp.id === 'fac_thunder')).toBe(true);
  });

  it('光（fac_light）は回復＋攻魔バフを付与し、攻撃ダメを約1.2倍にするが回復魔法は上がらない', () => {
    const a = buildFighter({ user_id: 'a', name: 'A', attr: 'water', bonus: zero, learned: [], heal_rate: 1.15, faction: 'light', faction_skill: FACTION_DEFS.light.skill });
    const b = fighter('b');
    const s = startBattle(a, b, 11);
    s.a.hp = 10;
    const t1 = resolveTurn(s, { kind: 'spell', spell_id: 'fac_light' }, { kind: 'guard' });
    const spEv = t1.events.find((e) => e.t === 'spell') as any;
    expect(spEv.buff).toBe('atk');
    expect(t1.state.a.atk_buff_turns).toBe(3);

    const noBuff = startBattle(a, b, 42);
    const withBuff = { ...noBuff, a: { ...noBuff.a, atk_buff_turns: 2 } };
    const d0 = (resolveTurn(noBuff, { kind: 'spell', spell_id: 'aqua' }, { kind: 'guard' }).events.find((e) => e.t === 'spell') as any).dmg;
    const d1 = (resolveTurn(withBuff, { kind: 'spell', spell_id: 'aqua' }, { kind: 'guard' }).events.find((e) => e.t === 'spell') as any).dmg;
    expect(d1).toBeGreaterThan(d0);

    const hNoBuff = { ...noBuff, a: { ...noBuff.a, hp: 1 } };
    const hWithBuff = { ...noBuff, a: { ...noBuff.a, hp: 1, atk_buff_turns: 2 } };
    const h0 = (resolveTurn(hNoBuff, { kind: 'spell', spell_id: 'heal' }, { kind: 'guard' }).events.find((e) => e.t === 'spell') as any).heal;
    const h1 = (resolveTurn(hWithBuff, { kind: 'spell', spell_id: 'heal' }, { kind: 'guard' }).events.find((e) => e.t === 'spell') as any).heal;
    expect(h1).toBe(h0);
  });

  it('氷（fac_ice）は弱体デバフを付与し、対象の与ダメ減・被ダメ増になる', () => {
    const a = buildFighter({ user_id: 'a', name: 'A', attr: 'fire', bonus: zero, learned: [], faction: 'ice', faction_skill: FACTION_DEFS.ice.skill });
    const b = fighter('b');
    const s = startBattle(a, b, 5);
    const t1 = resolveTurn(s, { kind: 'spell', spell_id: 'fac_ice' }, { kind: 'guard' });
    expect((t1.events.find((e) => e.t === 'spell') as any).debuff).toBe(true);
    expect(t1.state.b.debuff_turns).toBe(3);

    const plain = startBattle(a, b, 21);
    const debuffed = { ...plain, b: { ...plain.b, debuff_turns: 2 } };
    const myAtk0 = (resolveTurn(plain, { kind: 'spell', spell_id: 'fire' }, { kind: 'spell', spell_id: 'fire' }).events.find((e) => e.t === 'spell' && e.by === 'a') as any).dmg;
    const myAtk1 = (resolveTurn(debuffed, { kind: 'spell', spell_id: 'fire' }, { kind: 'spell', spell_id: 'fire' }).events.find((e) => e.t === 'spell' && e.by === 'a') as any).dmg;
    const foeAtk0 = (resolveTurn(plain, { kind: 'spell', spell_id: 'fire' }, { kind: 'spell', spell_id: 'fire' }).events.find((e) => e.t === 'spell' && e.by === 'b') as any).dmg;
    const foeAtk1 = (resolveTurn(debuffed, { kind: 'spell', spell_id: 'fire' }, { kind: 'spell', spell_id: 'fire' }).events.find((e) => e.t === 'spell' && e.by === 'b') as any).dmg;
    expect(myAtk1).toBeGreaterThan(myAtk0);
    expect(foeAtk1).toBeLessThan(foeAtk0);
  });

  it('バフ・デバフは各ターン開始時に1減算され、行動順によらず同じターン数で切れる', () => {
    const a = buildFighter({ user_id: 'a', name: 'A', attr: 'water', bonus: zero, learned: [], faction: 'light', faction_skill: FACTION_DEFS.light.skill });
    const b = fighter('b');
    const s = startBattle(a, b, 7);
    s.a.spd = 999;
    s.b.spd = 1;
    const t1 = resolveTurn(s, { kind: 'spell', spell_id: 'fac_light' }, { kind: 'guard' }).state;
    expect(t1.a.atk_buff_turns).toBe(3);
    const t2 = resolveTurn(t1, { kind: 'guard' }, { kind: 'guard' }).state;
    expect(t2.a.atk_buff_turns).toBe(2);
    const t3 = resolveTurn(t2, { kind: 'guard' }, { kind: 'guard' }).state;
    expect(t3.a.atk_buff_turns).toBe(1);
    const t4 = resolveTurn(t3, { kind: 'guard' }, { kind: 'guard' }).state;
    expect(t4.a.atk_buff_turns).toBe(0);
  });

  it('雷（fac_thunder）は攻撃＋最大HP12%の自己小回復し、1ターン目の先制補正が効く', () => {
    const a = buildFighter({ user_id: 'a', name: 'A', attr: 'fire', bonus: zero, learned: [], faction: 'thunder', faction_skill: FACTION_DEFS.thunder.skill, first_strike_bonus: 0.2 });
    const b = fighter('b');
    const s = startBattle(a, b, 13);
    s.a.hp = 10;
    const t1 = resolveTurn(s, { kind: 'spell', spell_id: 'fac_thunder' }, { kind: 'guard' });
    const spEv = t1.events.find((e) => e.t === 'spell') as any;
    expect(spEv.dmg).toBeGreaterThan(0);
    expect(spEv.self_heal).toBe(Math.round(a.maxhp * 0.12));

    // 同じ基礎 SPD でも first_strike_bonus により1ターン目の先攻が有利
    let firstCount = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const m = startBattle(a, b, seed);
      m.a.spd = 10;
      m.b.spd = 10;
      const ev = resolveTurn(m, { kind: 'attack' }, { kind: 'attack' }).events[0];
      if ('by' in ev && ev.by === 'a') firstCount++;
    }
    expect(firstCount).toBeGreaterThan(60);
  });

  it('割合ダメージ（fac_earth）は固定値（上限15% maxHP）で防御バフ・デバフを無視し、guard 時のみ半減する', () => {
    const a = buildFighter({ user_id: 'a', name: 'A', attr: 'fire', bonus: zero, learned: [], faction: 'earth', faction_skill: FACTION_DEFS.earth.skill });
    const b = buildFighter({ user_id: 'b', name: 'B', attr: 'fire', bonus: { hp: 200, atk: 0, mag: 0, def: 100 }, learned: [] });
    const s0 = startBattle(a, b, 9);
    s0.b.def_buff_turns = 2;
    const s1 = startBattle(a, b, 9);
    s1.b.debuff_turns = 2;

    const dDef = (resolveTurn(s0, { kind: 'spell', spell_id: 'fac_earth' }, { kind: 'attack' }).events.find((e) => e.t === 'spell' && e.by === 'a') as any).dmg;
    const dDeb = (resolveTurn(s1, { kind: 'spell', spell_id: 'fac_earth' }, { kind: 'attack' }).events.find((e) => e.t === 'spell' && e.by === 'a') as any).dmg;
    const expected = Math.max(1, Math.min(Math.max(1, Math.floor(b.maxhp * 0.15)), Math.round(b.maxhp * 0.1)));
    expect(dDef).toBe(expected);
    expect(dDeb).toBe(expected);

    const sGuard = startBattle(a, b, 9);
    const dGuard = (resolveTurn(sGuard, { kind: 'spell', spell_id: 'fac_earth' }, { kind: 'guard' }).events.find((e) => e.t === 'spell' && e.by === 'a') as any).dmg;
    expect(dGuard).toBe(Math.max(1, Math.ceil(expected / 2)));

    // 残り HP 1 でも最低 1 ダメージ
    const sLow = startBattle(a, b, 9);
    sLow.b.hp = 1;
    const dLow = (resolveTurn(sLow, { kind: 'spell', spell_id: 'fac_earth' }, { kind: 'attack' }).events.find((e) => e.t === 'spell' && e.by === 'a') as any).dmg;
    expect(dLow).toBe(1);
  });

  it('土の不動の加護（endure_once）は HP>=2 からの致死ダメを1回だけ HP1 で耐える', () => {
    const a = buildFighter({ user_id: 'a', name: 'A', attr: 'fire', bonus: { hp: 0, atk: 500, mag: 0, def: 0 }, learned: [] });
    const b = buildFighter({ user_id: 'b', name: 'B', attr: 'fire', bonus: zero, learned: [], faction: 'earth', endure_once: true });
    const s = startBattle(a, b, 1);
    s.a.spd = 999;
    s.b.spd = 1;
    s.b.hp = 2;
    const t1 = resolveTurn(s, { kind: 'spell', spell_id: 'fire' }, { kind: 'guard' });
    expect(t1.state.b.hp).toBe(1);
    expect(t1.state.b.endure_used).toBe(true);
    expect((t1.events.find((e) => e.t === 'spell') as any).endured).toBe(true);
    expect(t1.state.over).toBe(false);

    // 2回目は耐えない
    const t2 = resolveTurn(t1.state, { kind: 'spell', spell_id: 'fire' }, { kind: 'guard' });
    expect(t2.state.b.hp).toBe(0);
    expect(t2.state.over).toBe(true);
    expect(t2.state.winner).toBe('a');

    // HP=1 からの被弾では発動しない
    const sOne = startBattle(a, b, 1);
    sOne.a.spd = 999;
    sOne.b.spd = 1;
    sOne.b.hp = 1;
    const tOne = resolveTurn(sOne, { kind: 'spell', spell_id: 'fire' }, { kind: 'guard' });
    expect(tOne.state.b.hp).toBe(0);
    expect(tOne.state.over).toBe(true);
  });

  it('旧形式の PvpBattle（新フィールド無し）でもエラー・NaN なしで進行できる', () => {
    const legacy: PvpBattle = JSON.parse(JSON.stringify(startBattle(fighter('a'), fighter('b'), 12)));
    delete legacy.a.atk_buff_turns;
    delete legacy.a.def_buff_turns;
    delete legacy.a.debuff_turns;
    delete legacy.a.endure_used;
    delete legacy.a.endure_once;
    const r = playVsAi(legacy, { kind: 'attack' });
    expect(Number.isNaN(r.state.a.hp)).toBe(false);
    expect(Number.isNaN(r.state.b.hp)).toBe(false);
    expect(r.state.turn).toBe(1);
  });
});
