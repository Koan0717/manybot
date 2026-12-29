/**
 * PvP（闘技場）の戦闘ルール。DOM も DB も使わない純粋な関数で、乱数は対戦ごとの種から作る。
 * サーバーが勝敗を計算し、ブラウザは返ってきた出来事（PvpEvent）を演出するだけ。
 * 2人同時の対人戦を作るときは、resolveTurn(state, moveA, moveB) に2人の行動を渡せばよい。
 */
import type { FactionSkillSpec, RpgFactionState } from '../factions';
import { ATTRS, SPELLS, statsAt } from '../game/data';
import type { RpgLearnedSpell } from '../server';
import type { RpgAttr } from '../shared';
import type { RpgAlloc } from '../stats';
import { SeededRng } from './rng';

/** レベル未指定時のフォールバック値（既存テスト互換用） */
export const PVP_BASE_LEVEL = 10;

export type PvpMode = 'ai' | 'realtime';

/** 戦闘力の簡易指標（一覧表示用） */
export function calcFighterPower(s: { maxhp: number; atk: number; def: number; mag: number; spd: number }): number {
  return Math.round(s.maxhp * 0.5 + s.atk * 3 + s.mag * 3 + s.def * 2 + s.spd * 2);
}
/** これだけ続いたら HP の割合で決着 */
export const PVP_MAX_TURNS = 30;
/** バフ・デバフの継続ターン数（付与ターン＋次2ターン） */
const BUFF_TURNS = 3;

export interface PvpSpell {
  id: string;
  name: string;
  mp: number;
  kind: 'attack' | 'heal';
  power: number;
  color: string;
  hybrid?: boolean;
  atk_scale?: number;
  mag_scale?: number;
  def_scale?: number;
  pct_hp?: number;
  self_heal_pct?: number;
  self_buff?: 'atk' | 'def';
  debuff?: boolean;
}

export interface PvpFighter {
  user_id: string;
  name: string;
  attr: RpgAttr;
  lv?: number;
  maxhp: number;
  maxmp: number;
  atk: number;
  def: number;
  mag: number;
  spd: number;
  spells: PvpSpell[];
  /** 回復魔法の倍率（光・妖聖 1.15） */
  heal_rate?: number;
  /** 派閥（未設定は旧データ互換） */
  faction?: RpgFactionState;
  /** 致命傷を1回だけ HP1 で耐える（土の派閥） */
  endure_once?: boolean;
  /** 1ターン目の先制判定の素早さ補正（雷の派閥 0.2） */
  first_strike_bonus?: number;
}

export interface PvpFighterState extends PvpFighter {
  hp: number;
  mp: number;
  /** このターン防御している */
  guard: boolean;
  atk_buff_turns?: number;
  def_buff_turns?: number;
  debuff_turns?: number;
  endure_used?: boolean;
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
  | { t: 'attack'; by: PvpSide; dmg: number; crit: boolean; endured?: boolean }
  | { t: 'miss'; by: PvpSide }
  | {
      t: 'spell';
      by: PvpSide;
      spell_id: string;
      name: string;
      color: string;
      dmg?: number;
      heal?: number;
      self_heal?: number;
      buff?: 'atk' | 'def';
      debuff?: boolean;
      endured?: boolean;
    }
  | { t: 'guard'; by: PvpSide; mp: number }
  | { t: 'surrender'; by: PvpSide }
  | { t: 'timeout' }
  | { t: 'end'; winner: PvpSide | 'draw' };

export function buildFighter(p: {
  user_id: string;
  name: string;
  attr: RpgAttr;
  lv?: number;
  bonus: RpgAlloc;
  learned: RpgLearnedSpell[];
  heal_rate?: number;
  spd_bonus?: number;
  faction?: RpgFactionState;
  faction_skill?: FactionSkillSpec | null;
  faction_spells?: FactionSkillSpec[];
  endure_once?: boolean;
  first_strike_bonus?: number;
}): PvpFighter {
  const lv = Math.max(1, Math.floor(p.lv ?? PVP_BASE_LEVEL));
  const s = statsAt(p.attr, lv);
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
  const pushFactionSkill = (sk: FactionSkillSpec) => {
    if (spells.some((x) => x.id === sk.id)) return;
    spells.push({
      id: sk.id,
      name: sk.name,
      mp: sk.mp,
      kind: sk.kind,
      power: sk.power,
      color: sk.color,
      ...(sk.hybrid ? { hybrid: true } : {}),
      ...(sk.atk_scale !== undefined ? { atk_scale: sk.atk_scale } : {}),
      ...(sk.mag_scale !== undefined ? { mag_scale: sk.mag_scale } : {}),
      ...(sk.def_scale !== undefined ? { def_scale: sk.def_scale } : {}),
      ...(sk.pct_hp !== undefined ? { pct_hp: sk.pct_hp } : {}),
      ...(sk.self_heal_pct !== undefined ? { self_heal_pct: sk.self_heal_pct } : {}),
      ...(sk.self_buff ? { self_buff: sk.self_buff } : {}),
      ...(sk.debuff ? { debuff: true } : {}),
    });
  };
  if (p.faction_skill) pushFactionSkill(p.faction_skill);
  for (const sk of p.faction_spells ?? []) pushFactionSkill(sk);
  const atLeast1 = (v: number) => Math.max(1, Math.floor(v));
  return {
    user_id: p.user_id,
    name: p.name,
    attr: p.attr,
    ...(p.lv !== undefined ? { lv } : {}),
    maxhp: atLeast1(s.hp + p.bonus.hp),
    maxmp: atLeast1(s.mp),
    atk: atLeast1(s.atk + p.bonus.atk),
    def: atLeast1(s.def + p.bonus.def),
    mag: atLeast1(s.mag + p.bonus.mag),
    spd: atLeast1(s.spd + (p.spd_bonus ?? 0)),
    spells,
    ...(p.heal_rate && p.heal_rate !== 1 ? { heal_rate: p.heal_rate } : {}),
    ...(p.faction ? { faction: p.faction } : {}),
    ...(p.endure_once ? { endure_once: true } : {}),
    ...(p.first_strike_bonus ? { first_strike_bonus: p.first_strike_bonus } : {}),
  };
}

const fresh = (f: PvpFighter): PvpFighterState => ({
  ...f,
  spells: f.spells.map((x) => ({ ...x })),
  hp: f.maxhp,
  mp: f.maxmp,
  guard: false,
  atk_buff_turns: 0,
  def_buff_turns: 0,
  debuff_turns: 0,
  endure_used: false,
});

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

const spellBaseHit = (sp: PvpSpell, atk: number, mag: number, def: number) => {
  if (sp.pct_hp && !sp.hybrid && sp.power <= 0 && !sp.atk_scale && !sp.mag_scale) return 0;
  return sp.power + atk * (sp.atk_scale ?? 0) + mag * (sp.mag_scale ?? 1.1) - def * (sp.def_scale ?? 0.25);
};

const estimateSpellDmg = (sp: PvpSpell, self: PvpFighterState, foe: PvpFighterState) => {
  const base = Math.max(0, spellBaseHit(sp, self.atk, self.mag, foe.def));
  const pctCap = Math.max(1, Math.floor(foe.maxhp * 0.15));
  const pct = sp.pct_hp ? Math.max(1, Math.min(pctCap, Math.round(foe.hp * sp.pct_hp))) : 0;
  const extra = (sp.debuff && !(foe.debuff_turns && foe.debuff_turns > 0) ? 10 : 0) + (sp.self_buff === 'def' && !(self.def_buff_turns && self.def_buff_turns > 0) ? 8 : 0);
  return base + pct + extra;
};

/** コンピューターの行動 */
export function chooseAiMove(self: PvpFighterState, foe: PvpFighterState, rng: SeededRng): PvpMove {
  const usable = self.spells.filter((x) => x.mp <= self.mp);
  const heals = usable.filter((x) => x.kind === 'heal').sort((x, y) => y.power - x.power);
  if (self.hp < self.maxhp * 0.4 && heals.length && rng.next() < 0.8) return { kind: 'spell', spell_id: heals[0].id };
  const buffHeal = heals.find((x) => x.self_buff && (x.self_buff === 'atk' ? (self.atk_buff_turns ?? 0) <= 0 : (self.def_buff_turns ?? 0) <= 0));
  if (buffHeal && self.hp < self.maxhp * 0.85 && rng.next() < 0.45) return { kind: 'spell', spell_id: buffHeal.id };
  if (rng.next() < 0.08) return { kind: 'guard' };
  const attacks = usable.filter((x) => x.kind === 'attack').sort((x, y) => estimateSpellDmg(y, self, foe) - estimateSpellDmg(x, self, foe));
  const physical = self.atk - foe.def * 0.5;
  if (attacks.length && estimateSpellDmg(attacks[0], self, foe) > physical * 1.1 && rng.next() < 0.85) return { kind: 'spell', spell_id: attacks[0].id };
  return { kind: 'attack' };
}

const clone = (s: PvpBattle): PvpBattle => JSON.parse(JSON.stringify(s));
const other = (side: PvpSide): PvpSide => (side === 'a' ? 'b' : 'a');

const attackMult = (me: PvpFighterState, foe: PvpFighterState) =>
  ((me.atk_buff_turns ?? 0) > 0 ? 1.2 : 1) * ((me.debuff_turns ?? 0) > 0 ? 0.85 : 1) * ((foe.def_buff_turns ?? 0) > 0 ? 0.8 : 1) * ((foe.debuff_turns ?? 0) > 0 ? 1.15 : 1);

/** 受けるダメージ（防御中は半分、切り上げ、最低 1）。土の不動の加護は HP>=2 からの致死ダメを1回だけ HP1 で耐える */
function hurt(target: PvpFighterState, dmg: number): { dmg: number; endured: boolean } {
  const d = target.guard ? Math.max(1, Math.ceil(dmg / 2)) : Math.max(1, dmg);
  if (target.endure_once && !target.endure_used && target.hp >= 2 && d >= target.hp) {
    target.hp = 1;
    target.endure_used = true;
    return { dmg: d, endured: true };
  }
  const real = Math.min(target.hp, d);
  target.hp -= real;
  return { dmg: d, endured: false };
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
    const raw = Math.round((me.atk - foe.def * 0.5) * (0.85 + rng.next() * 0.3) * (crit ? 1.8 : 1) * attackMult(me, foe));
    const hit = hurt(foe, raw);
    events.push({ t: 'attack', by: side, dmg: hit.dmg, crit, ...(hit.endured ? { endured: true } : {}) });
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
    // 回復魔法には攻魔バフを乗せない（光パッシブ＋自己バフの無限ループ防止）
    me.hp = Math.min(me.maxhp, me.hp + Math.round((sp.power + me.mag * 0.8) * (me.heal_rate ?? 1)));
    let buff: 'atk' | 'def' | undefined;
    if (sp.self_buff === 'atk') {
      me.atk_buff_turns = BUFF_TURNS;
      buff = 'atk';
    } else if (sp.self_buff === 'def') {
      me.def_buff_turns = BUFF_TURNS;
      buff = 'def';
    }
    events.push({ t: 'spell', by: side, spell_id: sp.id, name: sp.name, color: sp.color, heal: me.hp - before, ...(buff ? { buff } : {}) });
    return;
  }
  const hasBase = !(sp.pct_hp && !sp.hybrid && sp.power <= 0 && !sp.atk_scale && !sp.mag_scale);
  const baseDmg = hasBase ? Math.max(0, Math.round(spellBaseHit(sp, me.atk, me.mag, foe.def) * (0.9 + rng.next() * 0.2) * attackMult(me, foe))) : 0;
  // 割合ダメージ部分は固定値（乱数・防御バフ・デバフ無視、PvP 上限は maxhp の 15%、guard 中のみ半減）
  const pctCap = Math.max(1, Math.floor(foe.maxhp * 0.15));
  const pctDmg = sp.pct_hp ? Math.max(1, Math.min(pctCap, Math.round(foe.hp * sp.pct_hp))) : 0;
  const totalRaw = hasBase ? Math.max(1, baseDmg) + pctDmg : pctDmg;
  const hit = hurt(foe, totalRaw);

  let selfHeal = 0;
  if (sp.self_heal_pct) {
    const before = me.hp;
    me.hp = Math.min(me.maxhp, me.hp + Math.round(me.maxhp * sp.self_heal_pct));
    selfHeal = me.hp - before;
  }
  let buff: 'atk' | 'def' | undefined;
  if (sp.self_buff === 'atk') {
    me.atk_buff_turns = BUFF_TURNS;
    buff = 'atk';
  } else if (sp.self_buff === 'def') {
    me.def_buff_turns = BUFF_TURNS;
    buff = 'def';
  }
  let debuff = false;
  if (sp.debuff && foe.hp > 0) {
    foe.debuff_turns = BUFF_TURNS;
    debuff = true;
  }
  events.push({
    t: 'spell',
    by: side,
    spell_id: sp.id,
    name: sp.name,
    color: sp.color,
    dmg: hit.dmg,
    ...(selfHeal > 0 ? { self_heal: selfHeal } : {}),
    ...(buff ? { buff } : {}),
    ...(debuff ? { debuff: true } : {}),
    ...(hit.endured ? { endured: true } : {}),
  });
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
  // ターン開始時に既存バフ・デバフの残りターンを1減算（行動順による非対称を防ぐ）
  for (const side of ['a', 'b'] as const) {
    const f = s[side];
    f.atk_buff_turns = Math.max(0, (f.atk_buff_turns ?? 0) - 1);
    f.def_buff_turns = Math.max(0, (f.def_buff_turns ?? 0) - 1);
    f.debuff_turns = Math.max(0, (f.debuff_turns ?? 0) - 1);
  }
  for (const side of ['a', 'b'] as const) {
    if (moves[side].kind !== 'guard') continue;
    const f = s[side];
    f.guard = true;
    const gain = Math.min(f.maxmp - f.mp, Math.ceil(f.maxmp * 0.1));
    f.mp += gain;
    events.push({ t: 'guard', by: side, mp: gain });
  }
  const spdA = s.a.spd * (s.turn === 0 ? 1 + (s.a.first_strike_bonus ?? 0) : 1);
  const spdB = s.b.spd * (s.turn === 0 ? 1 + (s.b.first_strike_bonus ?? 0) : 1);
  const aFirst = spdA * (0.8 + rng.next() * 0.4) >= spdB * (0.8 + rng.next() * 0.4);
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
