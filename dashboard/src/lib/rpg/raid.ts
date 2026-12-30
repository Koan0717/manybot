/**
 * 討伐戦レイド（Guild Raid）の純粋ロジック（DOM / DB 非依存）。
 * - 毎週月曜 JST 0時ローテーション（全4種ボス）
 * - 1人1日3回出撃、最大10ターンのサーバー検証シミュレーション
 * - 非同期支援パーティ（最大2名）で光(+25%回復)・土(-15%被ダメ)の第3弾特権が発動
 * - 第2弾の boss_only 消耗品（烈火の決戦印など）を使用可能
 */
import { SeededRng } from './battle/rng';
import type { RpgFactionState } from './factions';
import type { RpgConsumableEffect } from './items';
import {
  estimateAttackSpellScore,
  estimateHealSpellScore,
  hasAnyStatus,
  tickStatusEffects,
  type EndgameFighter,
  type EndgameStatusEffects,
} from './endgame';

export const RAID_DAILY_LIMIT = 3;
export const RAID_MAX_TURNS = 10;
export const RAID_PARTICIPATE_CURRENCY = 150;
export const RAID_DEFEAT_CURRENCY = 1000;
export const RAID_DEFEAT_CRESTS = 3;

export type RaidStrategy = 'offense' | 'balanced' | 'guard';

export interface RaidBossDef {
  id: string;
  name: string;
  title: string;
  color: string;
  image: string;
  atk: number;
  def: number;
  mag: number;
  status_skill?: 'poison' | 'seal' | 'weaken';
  desc: string;
}

export const RAID_BOSSES: RaidBossDef[] = [
  {
    id: 'raid_star_dragon',
    name: '星喰いの巨竜・アストラ',
    title: '星辰を呑む古竜',
    color: '#ff6a3d',
    image: '/rpg/raids/raid_astra.png',
    atk: 42,
    def: 18,
    mag: 44,
    desc: '灼熱の星炎で挑戦者を焼き払う古竜。',
  },
  {
    id: 'raid_nox_abyss',
    name: '虚無の王ノクス・覚醒',
    title: '深淵より蘇りし虚無',
    color: '#a855f7',
    image: '/rpg/raids/raid_nox.png',
    atk: 38,
    def: 20,
    mag: 48,
    status_skill: 'seal',
    desc: '魔法を封じる虚無の波動を放つ覚醒体。',
  },
  {
    id: 'raid_frost_titan',
    name: '氷獄の魔神・グラキエス',
    title: '絶対零度の守護者',
    color: '#7dd3fc',
    image: '/rpg/raids/raid_glacies.png',
    atk: 40,
    def: 26,
    mag: 38,
    status_skill: 'poison',
    desc: '硬い氷殻と凍傷毒で長期戦を強いる魔神。',
  },
  {
    id: 'raid_thunder_valkyrie',
    name: '雷帝ヴァルキリー',
    title: '蒼雷を纏う戦乙女',
    color: '#fde047',
    image: '/rpg/raids/raid_valkyrie.png',
    atk: 46,
    def: 16,
    mag: 42,
    status_skill: 'weaken',
    desc: '高速連撃と衰弱の雷槍で攻め立てる戦乙女。',
  },
];

export function raidBossForWeek(weekKey: string): RaidBossDef {
  let hash = 0;
  for (let i = 0; i < weekKey.length; i++) hash = (hash * 31 + weekKey.charCodeAt(i)) >>> 0;
  return RAID_BOSSES[hash % RAID_BOSSES.length];
}

export function calcRaidMaxHp(activePlayers: number): number {
  const base = Math.max(1, activePlayers) * 12000;
  return Math.max(30000, Math.min(500000, base));
}

export interface RaidAlly {
  name: string;
  faction: RpgFactionState;
}

export interface RaidSimResult {
  total_damage: number;
  turns: number;
  survived: boolean;
  light_party_active: boolean;
  earth_party_active: boolean;
  logs: string[];
}

/** 10ターン制レイドバトルをサーバー側で決定論的にシミュレーションする */
export function simulateRaidAttack(params: {
  fighter: EndgameFighter;
  boss: RaidBossDef;
  allies: RaidAlly[];
  strategy: RaidStrategy;
  consumable?: { name: string; effect: RpgConsumableEffect } | null;
  seed: number;
}): RaidSimResult {
  const { fighter, boss, allies, strategy, consumable } = params;
  const rng = new SeededRng(params.seed);

  const partyFactions: RpgFactionState[] = [fighter.faction, ...allies.map((a) => a.faction)];
  const hasParty = allies.length > 0;
  // 光の第3弾特権: パーティ参戦時に回復効果 +25%
  const lightPartyActive = hasParty && partyFactions.includes('light');
  // 土の第3弾特権: パーティ参戦時に味方全体の被ダメ -15%
  const earthPartyActive = hasParty && partyFactions.includes('earth');

  const healMult = fighter.heal_rate + (lightPartyActive ? 0.25 : 0);
  const partyDefMult = earthPartyActive ? 0.85 : 1;

  let hp = fighter.maxhp;
  let mp = fighter.maxmp;
  let atkBuff = 0;
  let defBuff = 0;
  let bossDebuff = 0;
  let endureUsed = false;
  let status: EndgameStatusEffects = {};
  let totalDamage = 0;
  let turns = 0;
  const logs: string[] = [];

  if (lightPartyActive) logs.push('光の特権発動: パーティ回復効果 +25%！');
  if (earthPartyActive) logs.push('土の特権発動: 不動の守護陣（被ダメージ -15%）！');

  // 持ち込み消耗品を1ターン目開始時に使用
  if (consumable) {
    const ef = consumable.effect;
    if (ef.atk_buff) atkBuff = Math.max(atkBuff, ef.atk_buff);
    if (ef.def_buff) defBuff = Math.max(defBuff, ef.def_buff);
    if (ef.debuff) bossDebuff = Math.max(bossDebuff, ef.debuff);
    if (ef.hp) hp = Math.min(fighter.maxhp, hp + Math.round(ef.hp * healMult));
    if (ef.mp) mp = Math.min(fighter.maxmp, mp + ef.mp);
    if (ef.dmg) {
      const dmg = Math.max(1, Math.round((ef.dmg + fighter.mag * 0.8 - boss.def * 0.25) * 1.15));
      totalDamage += dmg;
      logs.push(`${consumable.name}を使用！ ${boss.name}に ${dmg} ダメージ！`);
    } else {
      logs.push(`${consumable.name}を使用して戦闘開始！`);
    }
  }

  const attackSpells = fighter.spells
    .filter((s) => s.kind === 'attack')
    .sort((a, b) => estimateAttackSpellScore(b, fighter, boss.def, 0.75) - estimateAttackSpellScore(a, fighter, boss.def, 0.75));
  const healSpells = fighter.spells
    .filter((s) => s.kind === 'heal')
    .sort((a, b) => estimateHealSpellScore(b, fighter) - estimateHealSpellScore(a, fighter));

  for (let t = 1; t <= RAID_MAX_TURNS && hp > 0; t++) {
    turns = t;
    const pAtkMult = (atkBuff > 0 ? 1.2 : 1) * ((status.weaken ?? 0) > 0 ? 0.8 : 1) * (strategy === 'offense' ? 1.12 : strategy === 'guard' ? 0.9 : 1);
    const bDefMult = bossDebuff > 0 ? 0.8 : 1;

    // 行動選択
    const needHeal = hp < fighter.maxhp * (strategy === 'guard' ? 0.6 : strategy === 'balanced' ? 0.4 : 0.25);
    const canCast = (status.seal ?? 0) <= 0;
    const healSp = canCast ? healSpells.find((s) => mp >= s.mp) : undefined;
    const atkSp = canCast ? attackSpells.find((s) => mp >= s.mp) : undefined;

    if (needHeal && healSp) {
      mp -= healSp.mp;
      const baseHeal = Math.round((healSp.power + fighter.mag * 0.6) * healMult);
      const pctHeal = healSp.self_heal_pct ? Math.round(fighter.maxhp * healSp.self_heal_pct * healMult) : 0;
      const heal = baseHeal + pctHeal;
      hp = Math.min(fighter.maxhp, hp + heal);
      if (healSp.self_buff === 'atk') atkBuff = Math.max(atkBuff, 3);
      if (healSp.self_buff === 'def') defBuff = Math.max(defBuff, 3);
      logs.push(`T${t}: ${healSp.name}で HP+${heal} 回復。`);
    } else if (atkSp && (strategy !== 'guard' || t % 2 === 1)) {
      mp -= atkSp.mp;
      let dmg = 0;
      if (atkSp.hybrid) {
        const raw = atkSp.power + fighter.atk * (atkSp.atk_scale ?? 0.6) + fighter.mag * (atkSp.mag_scale ?? 0.6) - boss.def * (atkSp.def_scale ?? 0.35) * bDefMult;
        dmg = Math.max(10, Math.round(raw * pAtkMult * (0.9 + rng.next() * 0.2)));
      } else {
        const raw = atkSp.power + fighter.mag * (atkSp.mag_scale ?? 0.75) - boss.def * (atkSp.def_scale ?? 0.25) * bDefMult;
        dmg = Math.max(10, Math.round(raw * pAtkMult * (0.9 + rng.next() * 0.2)));
      }
      if (atkSp.pct_hp) dmg += Math.round(25 + fighter.level * 1.5); // レイドボス用割合ダメージ上限
      totalDamage += dmg;
      if (atkSp.self_heal_pct) hp = Math.min(fighter.maxhp, hp + Math.round(fighter.maxhp * atkSp.self_heal_pct * healMult));
      if (atkSp.self_buff === 'def') defBuff = Math.max(defBuff, 3);
      if (atkSp.self_buff === 'atk') atkBuff = Math.max(atkBuff, 3);
      if (atkSp.debuff) bossDebuff = Math.max(bossDebuff, 3);
      logs.push(`T${t}: ${atkSp.name}で ${dmg} ダメージ！`);
    } else {
      const base = Math.max(8, Math.round((fighter.atk * pAtkMult - boss.def * 0.35 * bDefMult) * (0.9 + rng.next() * 0.2)));
      const crit = rng.next() < 0.12;
      const dmg = crit ? Math.round(base * 1.5) : base;
      totalDamage += dmg;
      logs.push(`T${t}: 通常攻撃で ${dmg} ダメージ${crit ? '（会心！）' : ''}。`);
    }

    // 支援仲間の追撃ダメージ＆回復サポート
    if (allies.length > 0 && t % 2 === 0) {
      const allyDmg = Math.round((18 + fighter.level * 1.2) * allies.length * (0.9 + rng.next() * 0.2));
      totalDamage += allyDmg;
      if (lightPartyActive) {
        const allyHeal = Math.round(fighter.maxhp * 0.08 * healMult);
        hp = Math.min(fighter.maxhp, hp + allyHeal);
        logs.push(`T${t}: 支援パーティの援護攻撃 ${allyDmg}＋光支援回復 HP+${allyHeal}！`);
      } else {
        logs.push(`T${t}: 支援パーティの援護攻撃で ${allyDmg} ダメージ！`);
      }
    }

    // ボス反撃
    const bAtkMult = bossDebuff > 0 ? 0.8 : 1;
    const stratDefMult = strategy === 'guard' ? 0.75 : strategy === 'offense' ? 1.15 : 1;
    const pDefMult = (defBuff > 0 ? 0.8 : 1) * partyDefMult * stratDefMult;
    const bDmg = Math.max(4, Math.round((boss.atk * bAtkMult - fighter.def * 0.45) * pDefMult * (0.9 + rng.next() * 0.2)));
    hp = Math.max(0, hp - bDmg);

    if (boss.status_skill && rng.next() < 0.2 && hp > 0) {
      if (consumable?.effect.cure && hasAnyStatus(status)) {
        status = {};
      } else {
        status[boss.status_skill] = Math.max(status[boss.status_skill] ?? 0, boss.status_skill === 'seal' ? 2 : 3);
      }
    }

    if (hp > 0) {
      const ticked = tickStatusEffects(hp, fighter.maxhp, status);
      hp = ticked.hp;
      status = ticked.status;
    }

    if (hp === 0 && fighter.endure_once && !endureUsed) {
      hp = 1;
      endureUsed = true;
      logs.push(`T${t}: 土の不動で HP1 で踏みとどまった！`);
    }

    if (atkBuff > 0) atkBuff--;
    if (defBuff > 0) defBuff--;
    if (bossDebuff > 0) bossDebuff--;
  }

  return {
    total_damage: totalDamage,
    turns,
    survived: hp > 0,
    light_party_active: lightPartyActive,
    earth_party_active: earthPartyActive,
    logs: logs.slice(0, 24),
  };
}
