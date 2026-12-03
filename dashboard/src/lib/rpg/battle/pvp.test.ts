import { describe, expect, it } from 'vitest';
import { SeededRng } from './rng';
import { PVP_MAX_TURNS, buildFighter, chooseAiMove, playVsAi, resolveTurn, sanitizeMove, startBattle, type PvpBattle, type PvpFighterState } from './pvp';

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

describe('職業（PvP）', () => {
  it('僧侶の回復は 1.15 倍', () => {
    const base = (rate?: number) => {
      const f = buildFighter({ user_id: 'a', name: 'A', attr: 'water', bonus: zero, learned: [], heal_rate: rate });
      const s = startBattle(f, fighter('b'), 7);
      s.a.hp = 1;
      return (resolveTurn(s, { kind: 'spell', spell_id: 'heal' }, { kind: 'guard' }).events.find((e) => e.t === 'spell') as any).heal;
    };
    expect(base(1.15)).toBe(Math.round(base() * 1.15));
  });
});
