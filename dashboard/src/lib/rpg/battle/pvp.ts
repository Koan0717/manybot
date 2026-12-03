/**
 * PvP（闘技場）の戦闘ルール。DOM も DB も使わない純粋な関数で、乱数は対戦ごとの種から作る。
 * サーバーが勝敗を計算し、ブラウザは返ってきた出来事（PvpEvent）を演出するだけ。
 * 2人同時の対人戦を作るときは、resolveTurn(state, moveA, moveB) に2人の行動を渡せばよい。
 */
import { ATTRS, SPELLS, statsAt } from '../game/data';
import type { RpgLearnedSpell } from '../server';
import type { RpgAttr } from '../shared';
import type { RpgAlloc } from '../stats';
import { SeededRng } from './rng';

/** PvP の基本能力に使うレベル（ストーリーのレベルは使わない） */
export const PVP_BASE_LEVEL = 10;
/** これだけ続いたら HP の割合で決着 */
export const PVP_MAX_TURNS = 30;

export interface PvpSpell {
  id: string;
  name: string;
  mp: number;
  kind: 'attack' | 'heal';
  power: number;
  color: string;
}

export interface PvpFighter {
  user_id: string;
  name: string;
  attr: RpgAttr;
  maxhp: number;
  maxmp: number;
  atk: number;
  def: number;
  mag: number;
  spd: number;
  spells: PvpSpell[];
  /** 回復魔法の倍率（僧侶） */
  heal_rate?: number;
}

export interface PvpFighterState extends PvpFighter {
  hp: number;
  mp: number;
  /** このターン防御している */
  guard: boolean;
}

export type PvpSide = 'a' | 'b';

export interface PvpBattle {
  v: 1;
  turn: number;
  /** 乱数の状態（ブラウザには渡さない） */
  rng: number;
  a: PvpFighterState;
  b: PvpFighterState;
  over: boolean;
  winner: PvpSide | 'draw' | null;
}

export type PvpMove = { kind: 'attack' } | { kind: 'guard' } | { kind: 'spell'; spell_id: string } | { kind: 'surrender' };

export type PvpEvent =
  | { t: 'attack'; by: PvpSide; dmg: number; crit: boolean }
  | { t: 'miss'; by: PvpSide }
  | { t: 'spell'; by: PvpSide; spell_id: string; name: string; color: string; dmg?: number; heal?: number }
  | { t: 'guard'; by: PvpSide; mp: number }
  | { t: 'surrender'; by: PvpSide }
  | { t: 'timeout' }
  | { t: 'end'; winner: PvpSide | 'draw' };

export function buildFighter(p: { user_id: string; name: string; attr: RpgAttr; bonus: RpgAlloc; learned: RpgLearnedSpell[]; heal_rate?: number }): PvpFighter {
  const s = statsAt(p.attr, PVP_BASE_LEVEL);
  const spells: PvpSpell[] = ATTRS[p.attr].spells
    .filter((x) => x.lv === 1)
    .map((x) => {
      const d = SPELLS[x.id];
      return { id: x.id, name: d.name, mp: d.mp, kind: d.kind, power: d.power, color: d.color };
    });
  for (const l of p.learned) {
    if (spells.some((x) => x.id === l.id)) continue;
    spells.push({ id: l.id, name: l.name, mp: l.mp, kind: l.kind, power: l.power, color: l.color });
  }
  const atLeast1 = (v: number) => Math.max(1, Math.floor(v));
  return {
    user_id: p.user_id,
    name: p.name,
    attr: p.attr,
    maxhp: atLeast1(s.hp + p.bonus.hp),
    maxmp: atLeast1(s.mp),
    atk: atLeast1(s.atk + p.bonus.atk),
    def: atLeast1(s.def + p.bonus.def),
    mag: atLeast1(s.mag + p.bonus.mag),
    spd: atLeast1(s.spd),
    spells,
    ...(p.heal_rate && p.heal_rate !== 1 ? { heal_rate: p.heal_rate } : {}),
  };
}

const fresh = (f: PvpFighter): PvpFighterState => ({ ...f, spells: f.spells.map((x) => ({ ...x })), hp: f.maxhp, mp: f.maxmp, guard: false });

export function startBattle(a: PvpFighter, b: PvpFighter, seed: number): PvpBattle {
  return { v: 1, turn: 0, rng: seed >>> 0, a: fresh(a), b: fresh(b), over: false, winner: null };
}

/** 送られた行動を検査する。持っていない魔法・MP 不足・知らない行動は null */
export function sanitizeMove(f: PvpFighterState, raw: unknown): PvpMove | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.kind === 'attack' || r.kind === 'guard' || r.kind === 'surrender') return { kind: r.kind };
  if (r.kind === 'spell' && typeof r.spell_id === 'string') {
    const sp = f.spells.find((x) => x.id === r.spell_id);
    if (!sp || sp.mp > f.mp) return null;
    return { kind: 'spell', spell_id: sp.id };
  }
  return null;
}

const spellHit = (sp: PvpSpell, mag: number, def: number) => sp.power + mag * 1.1 - def * 0.25;

/** コンピューターの行動 */
export function chooseAiMove(self: PvpFighterState, foe: PvpFighterState, rng: SeededRng): PvpMove {
  const usable = self.spells.filter((x) => x.mp <= self.mp);
  const heals = usable.filter((x) => x.kind === 'heal').sort((x, y) => y.power - x.power);
  if (self.hp < self.maxhp * 0.4 && heals.length && rng.next() < 0.8) return { kind: 'spell', spell_id: heals[0].id };
  if (rng.next() < 0.08) return { kind: 'guard' };
  const attacks = usable.filter((x) => x.kind === 'attack').sort((x, y) => spellHit(y, self.mag, foe.def) - spellHit(x, self.mag, foe.def));
  const physical = self.atk - foe.def * 0.5;
  if (attacks.length && spellHit(attacks[0], self.mag, foe.def) > physical * 1.1 && rng.next() < 0.85) return { kind: 'spell', spell_id: attacks[0].id };
  return { kind: 'attack' };
}

const clone = (s: PvpBattle): PvpBattle => JSON.parse(JSON.stringify(s));
const other = (side: PvpSide): PvpSide => (side === 'a' ? 'b' : 'a');

/** 受けるダメージ（防御中は半分、切り上げ、最低 1） */
function hurt(target: PvpFighterState, dmg: number): number {
  const d = target.guard ? Math.max(1, Math.ceil(dmg / 2)) : Math.max(1, dmg);
  const real = Math.min(target.hp, d);
  target.hp -= real;
  return d;
}

function act(s: PvpBattle, side: PvpSide, move: PvpMove, rng: SeededRng, events: PvpEvent[]) {
  const me = s[side];
  const foe = s[other(side)];
  if (me.hp <= 0 || move.kind === 'guard' || move.kind === 'surrender') return;
  if (move.kind === 'attack') {
    const miss = rng.next() < Math.min(0.2, Math.max(0.03, (foe.spd - me.spd) * 0.01));
    if (miss) {
      events.push({ t: 'miss', by: side });
      return;
    }
    const crit = rng.next() < 0.07;
    const raw = Math.round((me.atk - foe.def * 0.5) * (0.85 + rng.next() * 0.3) * (crit ? 1.8 : 1));
    events.push({ t: 'attack', by: side, dmg: hurt(foe, raw), crit });
    return;
  }
  const sp = me.spells.find((x) => x.id === move.spell_id);
  if (!sp || sp.mp > me.mp) {
    // 前のターンで MP が減った・持っていない（ここには来ないはず）: 攻撃に切りかえる
    act(s, side, { kind: 'attack' }, rng, events);
    return;
  }
  me.mp -= sp.mp;
  if (sp.kind === 'heal') {
    const before = me.hp;
    me.hp = Math.min(me.maxhp, me.hp + Math.round((sp.power + me.mag * 0.8) * (me.heal_rate ?? 1)));
    events.push({ t: 'spell', by: side, spell_id: sp.id, name: sp.name, color: sp.color, heal: me.hp - before });
    return;
  }
  const raw = Math.round(spellHit(sp, me.mag, foe.def) * (0.9 + rng.next() * 0.2));
  events.push({ t: 'spell', by: side, spell_id: sp.id, name: sp.name, color: sp.color, dmg: hurt(foe, raw) });
}

function finish(s: PvpBattle, winner: PvpSide | 'draw', events: PvpEvent[]) {
  s.over = true;
  s.winner = winner;
  events.push({ t: 'end', winner });
}

/** 1ターン進める。2人の行動を受け取り、新しい状態と出来事を返す（入力は変えない） */
export function resolveTurn(input: PvpBattle, moveA: PvpMove, moveB: PvpMove): { state: PvpBattle; events: PvpEvent[] } {
  if (input.over) return { state: input, events: [] };
  const s = clone(input);
  const rng = new SeededRng(s.rng);
  const events: PvpEvent[] = [];
  const moves: Record<PvpSide, PvpMove> = { a: moveA, b: moveB };
  s.a.guard = false;
  s.b.guard = false;

  // 降参・防御はいつも先
  for (const side of ['a', 'b'] as const) {
    if (moves[side].kind === 'surrender') {
      events.push({ t: 'surrender', by: side });
      s.rng = rng.state;
      finish(s, other(side), events);
      return { state: s, events };
    }
  }
  for (const side of ['a', 'b'] as const) {
    if (moves[side].kind !== 'guard') continue;
    const f = s[side];
    f.guard = true;
    const gain = Math.min(f.maxmp - f.mp, Math.ceil(f.maxmp * 0.1));
    f.mp += gain;
    events.push({ t: 'guard', by: side, mp: gain });
  }
  const aFirst = s.a.spd * (0.8 + rng.next() * 0.4) >= s.b.spd * (0.8 + rng.next() * 0.4);
  const order: PvpSide[] = aFirst ? ['a', 'b'] : ['b', 'a'];
  for (const side of order) {
    act(s, side, moves[side], rng, events);
    if (s[other(side)].hp <= 0) {
      s.rng = rng.state;
      s.turn += 1;
      finish(s, side, events);
      return { state: s, events };
    }
  }
  s.turn += 1;
  s.rng = rng.state;
  if (s.turn >= PVP_MAX_TURNS) {
    events.push({ t: 'timeout' });
    const ra = s.a.hp / s.a.maxhp;
    const rb = s.b.hp / s.b.maxhp;
    finish(s, ra > rb ? 'a' : rb > ra ? 'b' : 'draw', events);
  }
  return { state: s, events };
}

/** b をコンピューターが動かして1ターン進める（非同期 PvP） */
export function playVsAi(s: PvpBattle, moveA: PvpMove): { state: PvpBattle; events: PvpEvent[] } {
  if (s.over) return { state: s, events: [] };
  const rng = new SeededRng(s.rng);
  const moveB = chooseAiMove(s.b, s.a, rng);
  return resolveTurn({ ...s, rng: rng.state }, moveA, moveB);
}
