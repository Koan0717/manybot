/**
 * RPG 第3弾（エンドコンテンツ5種）の共通定義・純粋計算ロジック。
 * DOM / DB 非依存。
 */
import type { FactionSkillSpec, RpgFactionState } from './factions';
import { ATTRS, MAX_LEVEL, SPELLS, statsAt } from './game/data';
import type { RpgLearnedSpell } from './server';
import type { RpgAttr } from './shared';
import type { RpgAlloc } from './stats';
import type { PvpSpell } from './battle/pvp';

/** エンドコンテンツ解放に必要なストーリー章 */
export const ENDGAME_MIN_CHAPTER = 3;

export type EndgameStatusType = 'poison' | 'seal' | 'weaken';

export interface EndgameStatusEffects {
  poison?: number;
  seal?: number;
  weaken?: number;
}

export const STATUS_LABELS: Record<EndgameStatusType, string> = {
  poison: '毒',
  seal: '封印',
  weaken: '衰弱',
};

export interface EndgameFighter {
  user_id: string;
  name: string;
  attr: RpgAttr;
  level: number;
  maxhp: number;
  maxmp: number;
  atk: number;
  def: number;
  mag: number;
  spd: number;
  spells: PvpSpell[];
  heal_rate: number;
  faction: RpgFactionState;
  endure_once: boolean;
  first_strike_bonus: number;
}

/** JST の日付キー (YYYY-MM-DD) */
export function jstDateKey(now: Date = new Date()): string {
  const jst = new Date(now.getTime() + 9 * 3600 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** JST の ISO 週キー (YYYY-Www、月曜 0:00 JST 切替) */
export function jstWeekKey(now: Date = new Date()): string {
  const jst = new Date(now.getTime() + 9 * 3600 * 1000);
  const d = new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function toEndgameSpell(fs: FactionSkillSpec): PvpSpell {
  return {
    id: fs.id,
    name: fs.name,
    mp: fs.mp,
    kind: fs.kind,
    power: fs.power,
    color: fs.color,
    hybrid: fs.hybrid,
    atk_scale: fs.atk_scale,
    mag_scale: fs.mag_scale,
    def_scale: fs.def_scale,
    pct_hp: fs.pct_hp,
    self_heal_pct: fs.self_heal_pct,
    self_buff: fs.self_buff,
    debuff: fs.debuff,
  };
}

/** コロシアム・レイド AI の攻撃魔法優先度スコア */
export function estimateAttackSpellScore(
  sp: PvpSpell,
  fighter: Pick<EndgameFighter, 'atk' | 'mag'>,
  targetDef: number,
  defaultMagScale = 0.7
): number {
  const base = sp.hybrid
    ? sp.power + fighter.atk * (sp.atk_scale ?? 0.6) + fighter.mag * (sp.mag_scale ?? 0.6) - targetDef * (sp.def_scale ?? 0.35)
    : sp.power + fighter.mag * (sp.mag_scale ?? defaultMagScale) - targetDef * (sp.def_scale ?? 0.25);
  return base + (sp.pct_hp ? 40 : 0);
}

/** コロシアム・レイド AI の回復魔法優先度スコア */
export function estimateHealSpellScore(sp: PvpSpell, fighter: Pick<EndgameFighter, 'maxhp' | 'mag'>): number {
  return sp.power + fighter.mag * 0.6 + (sp.self_heal_pct ? fighter.maxhp * sp.self_heal_pct : 0);
}

/** エンドコンテンツ用の戦闘ステータスを構築（実レベル・VC振り分け・装備4枠＋強化・派閥・習得魔法・派閥レベル魔法を全反映） */
export function buildEndgameFighter(p: {
  user_id: string;
  name: string;
  attr: RpgAttr;
  level: number;
  bonus: RpgAlloc;
  spd_bonus?: number;
  learned: RpgLearnedSpell[];
  heal_rate?: number;
  faction?: RpgFactionState;
  faction_skill?: FactionSkillSpec | null;
  faction_spells?: FactionSkillSpec[];
  endure_once?: boolean;
  first_strike_bonus?: number;
}): EndgameFighter {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(p.level || 1)));
  const s = statsAt(p.attr, lv);
  const spells: PvpSpell[] = ATTRS[p.attr].spells
    .filter((x) => x.lv <= lv)
    .map((x) => {
      const sp = SPELLS[x.id];
      return { id: x.id, name: sp.name, mp: sp.mp, kind: sp.kind, power: sp.power, color: sp.color };
    });
  for (const l of p.learned) {
    if (spells.some((x) => x.id === l.id)) continue;
    spells.push({ id: l.id, name: l.name, mp: l.mp, kind: l.kind, power: l.power, color: l.color });
  }
  if (p.faction_skill && !spells.some((x) => x.id === p.faction_skill!.id)) {
    spells.push(toEndgameSpell(p.faction_skill));
  }
  for (const fs of p.faction_spells ?? []) {
    if (spells.some((x) => x.id === fs.id)) continue;
    spells.push(toEndgameSpell(fs));
  }
  return {
    user_id: p.user_id,
    name: p.name,
    attr: p.attr,
    level: lv,
    maxhp: Math.max(10, s.hp + p.bonus.hp),
    maxmp: Math.max(5, s.mp),
    atk: Math.max(1, s.atk + p.bonus.atk),
    def: Math.max(0, s.def + p.bonus.def),
    mag: Math.max(1, s.mag + p.bonus.mag),
    spd: Math.max(1, s.spd + (p.spd_bonus ?? 0)),
    spells,
    heal_rate: p.heal_rate ?? 1,
    faction: p.faction ?? 'none',
    endure_once: !!p.endure_once,
    first_strike_bonus: p.first_strike_bonus ?? 0,
  };
}

/** 状態異常のターン経過処理（毒ダメージ適用＆残りターン減少） */
export function tickStatusEffects(
  hp: number,
  maxhp: number,
  status: EndgameStatusEffects
): { hp: number; poisonDmg: number; status: EndgameStatusEffects } {
  let nextHp = hp;
  let poisonDmg = 0;
  const next: EndgameStatusEffects = {};
  if ((status.poison ?? 0) > 0) {
    poisonDmg = Math.max(1, Math.round(maxhp * 0.08));
    nextHp = Math.max(0, nextHp - poisonDmg);
    if (status.poison! - 1 > 0) next.poison = status.poison! - 1;
  }
  if ((status.seal ?? 0) > 1) next.seal = status.seal! - 1;
  if ((status.weaken ?? 0) > 1) next.weaken = status.weaken! - 1;
  return { hp: nextHp, poisonDmg, status: next };
}

export function hasAnyStatus(status: EndgameStatusEffects | undefined): boolean {
  if (!status) return false;
  return (status.poison ?? 0) > 0 || (status.seal ?? 0) > 0 || (status.weaken ?? 0) > 0;
}
