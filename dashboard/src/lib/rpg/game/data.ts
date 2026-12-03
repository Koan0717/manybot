import type { RpgAttr, RpgDifficulty, RpgFriend } from '../shared';
import type { Look } from './art';

// ───────────────────────── 属性・成長 ─────────────────────────

export interface AttrDef {
  name: string;
  color: string;
  desc: string;
  look: Look;
  /** Lv1 の能力と、1レベルごとの伸び */
  base: Stats;
  grow: Stats;
  spells: { lv: number; id: string }[];
}

export interface Stats {
  hp: number;
  mp: number;
  atk: number;
  def: number;
  mag: number;
  spd: number;
}

export const ATTRS: Record<RpgAttr, AttrDef> = {
  fire: {
    name: '炎',
    color: '#ff6a3d',
    desc: '情熱の炎。攻撃魔法が強く、敵をまとめて焼き払う。',
    look: { hair: '#c0392b', style: 'spiky', robe: '#7a1f2b', trim: '#f0a030' },
    base: { hp: 32, mp: 12, atk: 9, def: 6, mag: 10, spd: 7 },
    grow: { hp: 8, mp: 3.5, atk: 2.2, def: 1.8, mag: 2.6, spd: 1.4 },
    spells: [
      { lv: 1, id: 'fire' },
      { lv: 4, id: 'heal' },
      { lv: 6, id: 'firewall' },
      { lv: 12, id: 'flare' },
      { lv: 18, id: 'inferno' },
    ],
  },
  water: {
    name: '水',
    color: '#3da5ff',
    desc: '癒しの水。回復魔法が得意で、粘り強く戦える。',
    look: { hair: '#2c6fb8', style: 'long', robe: '#1f3f7a', trim: '#8fd0ff' },
    base: { hp: 34, mp: 15, atk: 7, def: 7, mag: 9, spd: 7 },
    grow: { hp: 8.5, mp: 4.2, atk: 1.8, def: 2, mag: 2.3, spd: 1.3 },
    spells: [
      { lv: 1, id: 'aqua' },
      { lv: 1, id: 'heal' },
      { lv: 7, id: 'highheal' },
      { lv: 11, id: 'tidal' },
      { lv: 17, id: 'fullheal' },
    ],
  },
  wind: {
    name: '風',
    color: '#5fd38a',
    desc: '自由な風。素早さに優れ、先手を取って攻め立てる。',
    look: { hair: '#3a9a5a', style: 'short', robe: '#1f5a3a', trim: '#c8f0a0' },
    base: { hp: 30, mp: 13, atk: 9, def: 5, mag: 9, spd: 11 },
    grow: { hp: 7.5, mp: 3.6, atk: 2.3, def: 1.6, mag: 2.3, spd: 2 },
    spells: [
      { lv: 1, id: 'wind' },
      { lv: 3, id: 'breeze' },
      { lv: 5, id: 'aero' },
      { lv: 12, id: 'tempest' },
      { lv: 16, id: 'highheal' },
    ],
  },
  light: {
    name: '光',
    color: '#ffd84a',
    desc: '導きの光。攻守のバランスが良く、聖なる魔法を操る。',
    look: { hair: '#e8c050', style: 'bun', robe: '#e8e4ee', trim: '#c9a227' },
    base: { hp: 32, mp: 13, atk: 8, def: 7, mag: 10, spd: 8 },
    grow: { hp: 8, mp: 3.8, atk: 2, def: 2, mag: 2.5, spd: 1.5 },
    spells: [
      { lv: 1, id: 'light' },
      { lv: 2, id: 'heal' },
      { lv: 9, id: 'holy' },
      { lv: 13, id: 'prism' },
      { lv: 15, id: 'highheal' },
    ],
  },
};

export const MAX_LEVEL = 50;
export const expToNext = (lv: number) => Math.floor(12 * Math.pow(lv, 1.85));

export function statsAt(attr: RpgAttr, lv: number): Stats {
  const a = ATTRS[attr];
  const s = (k: keyof Stats) => Math.floor(a.base[k] + a.grow[k] * (lv - 1));
  return { hp: s('hp'), mp: s('mp'), atk: s('atk'), def: s('def'), mag: s('mag'), spd: s('spd') };
}

// ───────────────────────── 魔法 ─────────────────────────

export interface SpellDef {
  name: string;
  mp: number;
  kind: 'attack' | 'heal';
  target: 'one' | 'all' | 'self';
  power: number;
  desc: string;
  color: string;
}

export const SPELLS: Record<string, SpellDef> = {
  fire: { name: 'ファイア', mp: 3, kind: 'attack', target: 'one', power: 14, desc: '炎で敵1体を攻撃', color: '#ff6a3d' },
  firewall: { name: 'フレイムウォール', mp: 7, kind: 'attack', target: 'all', power: 16, desc: '炎の壁で敵全体を攻撃', color: '#ff6a3d' },
  flare: { name: 'フレア', mp: 12, kind: 'attack', target: 'one', power: 55, desc: '灼熱の一撃で敵1体を攻撃', color: '#ffb21a' },
  inferno: { name: 'インフェルノ', mp: 20, kind: 'attack', target: 'all', power: 60, desc: '業火で敵全体を焼き尽くす', color: '#ff3d3d' },
  aqua: { name: 'アクア', mp: 3, kind: 'attack', target: 'one', power: 12, desc: '水流で敵1体を攻撃', color: '#3da5ff' },
  tidal: { name: 'タイダルウェイブ', mp: 14, kind: 'attack', target: 'all', power: 36, desc: '大波で敵全体を攻撃', color: '#3da5ff' },
  wind: { name: 'ウィンド', mp: 3, kind: 'attack', target: 'one', power: 13, desc: '風の刃で敵1体を攻撃', color: '#5fd38a' },
  aero: { name: 'エアロ', mp: 6, kind: 'attack', target: 'all', power: 14, desc: '旋風で敵全体を攻撃', color: '#5fd38a' },
  tempest: { name: 'テンペスト', mp: 14, kind: 'attack', target: 'all', power: 40, desc: '嵐で敵全体を攻撃', color: '#5fd38a' },
  light: { name: 'ライト', mp: 3, kind: 'attack', target: 'one', power: 13, desc: '光の矢で敵1体を攻撃', color: '#ffd84a' },
  holy: { name: 'ホーリー', mp: 12, kind: 'attack', target: 'one', power: 58, desc: '聖なる光で敵1体を攻撃', color: '#ffffff' },
  prism: { name: 'プリズム', mp: 16, kind: 'attack', target: 'all', power: 42, desc: '虹の光で敵全体を攻撃', color: '#ffd84a' },
  lumina: { name: 'ルミナスアロー', mp: 8, kind: 'attack', target: 'one', power: 32, desc: '星の光の矢で敵1体を攻撃（図書館で習得）', color: '#b28cff' },
  heal: { name: 'ヒール', mp: 4, kind: 'heal', target: 'self', power: 30, desc: 'HPを回復', color: '#7be07b' },
  breeze: { name: 'そよ風の癒し', mp: 4, kind: 'heal', target: 'self', power: 26, desc: 'HPを回復', color: '#7be07b' },
  highheal: { name: 'ハイヒール', mp: 9, kind: 'heal', target: 'self', power: 90, desc: 'HPを大きく回復', color: '#7be07b' },
  fullheal: { name: 'フルヒール', mp: 18, kind: 'heal', target: 'self', power: 9999, desc: 'HPを全回復', color: '#7be07b' },
};

export function knownSpells(attr: RpgAttr, lv: number, extra: string[]): string[] {
  const list = ATTRS[attr].spells.filter((s) => s.lv <= lv).map((s) => s.id);
  for (const e of extra) if (SPELLS[e] && !list.includes(e)) list.push(e);
  return list;
}

// ───────────────────────── アイテム・装備 ─────────────────────────

export interface ItemDef {
  name: string;
  price: number;
  hp?: number;
  mp?: number;
  desc: string;
}

export const ITEMS: Record<string, ItemDef> = {
  potion: { name: 'ポーション', price: 20, hp: 50, desc: 'HPを50回復' },
  hipotion: { name: 'ハイポーション', price: 70, hp: 150, desc: 'HPを150回復' },
  ether: { name: 'エーテル', price: 45, mp: 20, desc: 'MPを20回復' },
  elixir: { name: '星の雫', price: 300, hp: 9999, mp: 9999, desc: 'HPとMPを全回復' },
};

export interface EquipDef {
  name: string;
  slot: 'weapon' | 'armor';
  price: number;
  atk?: number;
  mag?: number;
  def?: number;
  /** この章から購買に並ぶ */
  chapter: number;
}

export const EQUIPS: Record<string, EquipDef> = {
  wand_novice: { name: '見習いの杖', slot: 'weapon', price: 0, atk: 2, mag: 2, chapter: 0 },
  wand_oak: { name: '樫の杖', slot: 'weapon', price: 150, atk: 5, mag: 5, chapter: 1 },
  wand_star: { name: '星銀の杖', slot: 'weapon', price: 700, atk: 9, mag: 11, chapter: 1 },
  wand_sage: { name: '賢者の杖', slot: 'weapon', price: 2200, atk: 14, mag: 20, chapter: 2 },
  uniform: { name: '学院の制服', slot: 'armor', price: 0, def: 2, chapter: 0 },
  robe_weave: { name: '魔織のローブ', slot: 'armor', price: 180, def: 6, chapter: 1 },
  robe_star: { name: '星詠みのローブ', slot: 'armor', price: 800, def: 12, chapter: 1 },
  robe_guard: { name: '守護のローブ', slot: 'armor', price: 2400, def: 20, chapter: 2 },
};

export const SHOP_ITEMS = ['potion', 'hipotion', 'ether', 'elixir'];

// ───────────────────────── 敵 ─────────────────────────

export interface EnemySkill {
  name: string;
  /** 物理 or 魔法。all なら全体（プレイヤー1人なので同じ）。heal は自分を回復 */
  kind: 'phys' | 'magic' | 'heal';
  power: number;
  rate: number;
}

export interface EnemyDef {
  name: string;
  sprite: string;
  hp: number;
  atk: number;
  def: number;
  mag: number;
  spd: number;
  exp: number;
  gold: number;
  skills?: EnemySkill[];
  boss?: boolean;
  drop?: { item: string; rate: number };
}

export const ENEMIES: Record<string, EnemyDef> = {
  slime: { name: 'ぷるスライム', sprite: 'slime', hp: 14, atk: 7, def: 2, mag: 0, spd: 3, exp: 4, gold: 4, drop: { item: 'potion', rate: 0.1 } },
  bat: { name: '迷い使い魔', sprite: 'bat', hp: 12, atk: 8, def: 1, mag: 0, spd: 9, exp: 5, gold: 5 },
  pixie: {
    name: 'いたずら妖精',
    sprite: 'pixie',
    hp: 16,
    atk: 5,
    def: 3,
    mag: 8,
    spd: 8,
    exp: 7,
    gold: 6,
    skills: [{ name: 'いたずらスパーク', kind: 'magic', power: 9, rate: 0.4 }],
    drop: { item: 'ether', rate: 0.1 },
  },
  golem: {
    name: '試練のゴーレム',
    sprite: 'golem',
    hp: 120,
    atk: 14,
    def: 6,
    mag: 0,
    spd: 2,
    exp: 60,
    gold: 80,
    boss: true,
    skills: [{ name: '岩石落とし', kind: 'phys', power: 1.6, rate: 0.3 }],
  },
  wisp: {
    name: 'ウィル・オ・ウィスプ',
    sprite: 'wisp',
    hp: 34,
    atk: 10,
    def: 6,
    mag: 16,
    spd: 10,
    exp: 16,
    gold: 14,
    skills: [{ name: '鬼火', kind: 'magic', power: 18, rate: 0.5 }],
    drop: { item: 'ether', rate: 0.12 },
  },
  mushroom: { name: 'ねむりダケ', sprite: 'mushroom', hp: 44, atk: 17, def: 9, mag: 0, spd: 4, exp: 18, gold: 16, drop: { item: 'potion', rate: 0.15 } },
  wolf: {
    name: '星喰いオオカミ',
    sprite: 'wolf',
    hp: 40,
    atk: 20,
    def: 7,
    mag: 0,
    spd: 14,
    exp: 20,
    gold: 18,
    skills: [{ name: 'かみつき', kind: 'phys', power: 1.4, rate: 0.3 }],
  },
  guardian: {
    name: '森の守護獣ヴェルダ',
    sprite: 'guardian',
    hp: 420,
    atk: 28,
    def: 12,
    mag: 22,
    spd: 8,
    exp: 260,
    gold: 300,
    boss: true,
    skills: [
      { name: '大地の咆哮', kind: 'magic', power: 30, rate: 0.3 },
      { name: '癒しの樹液', kind: 'heal', power: 60, rate: 0.15 },
    ],
  },
  shadow: {
    name: '影の衛兵',
    sprite: 'shadow',
    hp: 80,
    atk: 34,
    def: 18,
    mag: 0,
    spd: 11,
    exp: 42,
    gold: 34,
    skills: [{ name: '影斬り', kind: 'phys', power: 1.5, rate: 0.3 }],
    drop: { item: 'hipotion', rate: 0.12 },
  },
  gargoyle: { name: 'ガーゴイル', sprite: 'gargoyle', hp: 92, atk: 31, def: 24, mag: 0, spd: 12, exp: 46, gold: 38 },
  grimoire: {
    name: '禁書グリモア',
    sprite: 'grimoire',
    hp: 66,
    atk: 14,
    def: 14,
    mag: 34,
    spd: 13,
    exp: 44,
    gold: 40,
    skills: [{ name: '呪文の暴走', kind: 'magic', power: 36, rate: 0.6 }],
    drop: { item: 'ether', rate: 0.2 },
  },
  nox: {
    name: '虚無の魔導士ノクス',
    sprite: 'nox',
    hp: 1100,
    atk: 38,
    def: 22,
    mag: 44,
    spd: 15,
    exp: 0,
    gold: 0,
    boss: true,
    skills: [
      { name: '虚無の波動', kind: 'magic', power: 58, rate: 0.3 },
      { name: '闇の槍', kind: 'magic', power: 40, rate: 0.25 },
      { name: '魔力吸収', kind: 'heal', power: 80, rate: 0.1 },
    ],
  },
  dummy: { name: '練習用かかし', sprite: 'dummy', hp: 30, atk: 6, def: 4, mag: 0, spd: 1, exp: 0, gold: 0 },
};

export const DIFFICULTY_RATE: Record<RpgDifficulty, number> = { easy: 0.75, normal: 1, hard: 1.35 };

// ───────────────────────── 仲間（絆） ─────────────────────────

export interface FriendDef {
  name: string;
  title: string;
  look: Look;
  /** 戦闘で「絆」を使ったときの技 */
  skill: string;
  skillDesc: string;
}

export const FRIENDS: Record<RpgFriend, FriendDef> = {
  rio: {
    name: 'リオ',
    title: '炎の新入生',
    look: { hair: '#e8742a', style: 'spiky', robe: '#7a1f2b', trim: '#f0a030' },
    skill: 'バーニングブレイブ',
    skillDesc: '敵全体に炎の大ダメージ',
  },
  mina: {
    name: 'ミナ',
    title: '癒し手の新入生',
    look: { hair: '#7ec8f0', style: 'long', robe: '#1f3f7a', trim: '#8fd0ff' },
    skill: 'ミナの祈り',
    skillDesc: 'HPを大きく回復',
  },
  seira: {
    name: 'セイラ',
    title: '星詠みの先輩',
    look: { hair: '#9a7ad8', style: 'long', robe: '#3a2a6a', trim: '#e8c050', glasses: true },
    skill: '星詠みの導き',
    skillDesc: 'MPを回復し、敵1体に星の一撃',
  },
};

export const BOND_NAMES = ['知り合い', '友人', '親友', '無二の絆'];
