/**
 * 派閥（全9枠＋未所属・学生）。サーバーのロールと役職ランクから決まり、パッシブと固有スキルを持つ。
 * サーバーとブラウザの両方から使うので、DB や DOM は使わない。
 */
import type { RpgRank } from './items';
import { EMPTY_ALLOC, type RpgAlloc } from './stats';

export const RPG_FACTIONS = ['light', 'fire', 'ice', 'thunder', 'wind', 'earth', 'dark', 'colorless', 'fairy'] as const;
export type RpgFaction = (typeof RPG_FACTIONS)[number];
export type RpgFactionState = RpgFaction | 'none';

export const DARK_STYLES = ['offense', 'magic', 'guard'] as const;
export type DarkStyle = (typeof DARK_STYLES)[number];

export type FactionShopDiscountCategory = 'heal' | 'attack' | 'defense' | 'explore' | null;
export type FactionBonus = RpgAlloc & { spd: number };

export interface FactionPerk {
  text: string;
  phase: 1 | 2 | 3;
}

export interface FactionSkillSpec {
  id: string;
  name: string;
  mp: number;
  kind: 'attack' | 'heal';
  target: 'one' | 'all' | 'self';
  power: number;
  desc: string;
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

export interface FactionLevelSpell extends FactionSkillSpec {
  /** 習得に必要なレベル */
  level: number;
  /** 効果テキスト（ダッシュボード表示用） */
  effect: string;
}

export interface FactionDef {
  id: RpgFaction;
  name: string;
  shortName: string;
  color: string;
  symbol: string | null;
  roleLabel: string | null;
  perks: FactionPerk[] | null;
  shopDiscountCategory: FactionShopDiscountCategory;
  passiveSummary: string | null;
  skill: FactionSkillSpec | null;
}

export const DARK_STYLE_LABELS: Record<DarkStyle, { label: string; summary: string }> = {
  offense: { label: '剛撃', summary: 'ATK +4' },
  magic: { label: '深淵', summary: 'MAG +4' },
  guard: { label: '影守', summary: 'DEF +4 / HP +15' },
};

export const FACTION_DEFS: Record<RpgFaction, FactionDef> = {
  light: {
    id: 'light',
    name: 'Ⅰ. 光属性｜導きの派閥',
    shortName: '光・導き',
    color: '#ffe58f',
    symbol: '人を照らし、導く力',
    roleLabel: 'バフ＋ヒール',
    shopDiscountCategory: 'heal',
    passiveSummary: '回復効果 +15%',
    perks: [
      { text: '回復系アイテムの購入価格が割引される', phase: 2 },
      { text: '通常のショップでは扱わない上位回復薬を購入できる', phase: 2 },
      { text: 'パーティ参戦時、味方への回復効果が上昇する', phase: 3 },
      { text: 'ダンジョンで一度だけ仲間のHPを一定量回復できる', phase: 3 },
    ],
    skill: {
      id: 'fac_light',
      name: '導きの光',
      mp: 8,
      kind: 'heal',
      target: 'self',
      power: 32,
      self_buff: 'atk',
      color: '#ffe58f',
      desc: 'HPを回復し、3ターン攻魔を20%上げる',
    },
  },
  fire: {
    id: 'fire',
    name: 'Ⅱ. 炎属性｜情熱の派閥',
    shortName: '炎・情熱',
    color: '#ff6a3d',
    symbol: '熱意と情熱を燃やす力',
    roleLabel: 'メインアタッカー＋複合',
    shopDiscountCategory: 'attack',
    passiveSummary: 'ATK +3 / MAG +2',
    perks: [
      { text: '攻撃系アイテムの購入価格が割引される', phase: 2 },
      { text: '炎属性の限定武器・魔導具を購入できる', phase: 2 },
      { text: '攻撃力を一時的に上昇させるアイテムを購入できる', phase: 2 },
      { text: 'ボス戦で使用できる派閥限定の攻撃補助アイテムを所持できる', phase: 2 },
    ],
    skill: {
      id: 'fac_fire',
      name: '情熱の烈火',
      mp: 9,
      kind: 'attack',
      target: 'one',
      power: 22,
      hybrid: true,
      atk_scale: 0.9,
      mag_scale: 0.9,
      def_scale: 0.4,
      color: '#ff6a3d',
      desc: '物理と魔力の複合攻撃で大ダメージを与える',
    },
  },
  ice: {
    id: 'ice',
    name: 'Ⅲ. 氷属性｜静寂の派閥',
    shortName: '氷・静寂',
    color: '#7dd3fc',
    symbol: '冷静に周囲を見渡す力',
    roleLabel: 'メインアタッカー＋デバフ',
    shopDiscountCategory: 'defense',
    passiveSummary: 'DEF +2 / MAG +3',
    perks: [
      { text: '防御系アイテムの購入価格が割引される', phase: 2 },
      { text: '氷属性の防具・魔導具を購入できる', phase: 2 },
      { text: '状態異常を防ぐ特殊アイテムを購入できる', phase: 2 },
      { text: 'ダンジョンで罠や危険区域を見抜く補助能力を得られる', phase: 3 },
    ],
    skill: {
      id: 'fac_ice',
      name: '静寂の氷槍',
      mp: 9,
      kind: 'attack',
      target: 'one',
      power: 24,
      mag_scale: 1.1,
      def_scale: 0.25,
      debuff: true,
      color: '#7dd3fc',
      desc: '魔力攻撃と同時に3ターン敵を弱体化させる',
    },
  },
  thunder: {
    id: 'thunder',
    name: 'Ⅳ. 雷属性｜閃光の派閥',
    shortName: '雷・閃光',
    color: '#fde047',
    symbol: '一瞬を掴む勢い',
    roleLabel: 'サブアタッカー＋ヒール',
    shopDiscountCategory: null,
    passiveSummary: 'SPD +4 / 1ターン目先制補正 +20%',
    perks: [
      { text: '素早さ・行動速度を上げるアイテムを購入できる', phase: 2 },
      { text: '雷属性の限定武器を購入できる', phase: 2 },
      { text: 'ダンジョンの探索時に追加行動の権利を得られる', phase: 3 },
      { text: '一定条件下で戦闘の先制権を獲得できる', phase: 1 },
    ],
    skill: {
      id: 'fac_thunder',
      name: '閃光連撃',
      mp: 8,
      kind: 'attack',
      target: 'one',
      power: 18,
      hybrid: true,
      atk_scale: 0.5,
      mag_scale: 0.6,
      def_scale: 0.3,
      self_heal_pct: 0.12,
      color: '#fde047',
      desc: '攻撃しつつ自分のHPを最大HPの12%回復する',
    },
  },
  wind: {
    id: 'wind',
    name: 'Ⅴ. 風属性｜自由の派閥',
    shortName: '風・自由',
    color: '#6ee7b7',
    symbol: '自由に広がる可能性',
    roleLabel: 'アタッカー＋割合',
    shopDiscountCategory: 'explore',
    passiveSummary: 'ATK +2 / SPD +3',
    perks: [
      { text: '探索系アイテムの購入価格が割引される', phase: 2 },
      { text: '移動・探索に関する限定アイテムを購入できる', phase: 2 },
      { text: 'ダンジョンで分岐ルートの情報を得られる', phase: 3 },
      { text: '一部の探索イベントで追加報酬を獲得できる', phase: 3 },
    ],
    skill: {
      id: 'fac_wind',
      name: '自由の烈風',
      mp: 9,
      kind: 'attack',
      target: 'one',
      power: 14,
      hybrid: true,
      atk_scale: 0.6,
      mag_scale: 0,
      def_scale: 0.3,
      pct_hp: 0.12,
      color: '#6ee7b7',
      desc: '斬撃に加えて敵の現在HP12%の割合ダメージ',
    },
  },
  earth: {
    id: 'earth',
    name: 'Ⅵ. 土属性｜不動の派閥',
    shortName: '土・不動',
    color: '#d97706',
    symbol: '揺るがない信頼',
    roleLabel: 'サポ＋割合',
    shopDiscountCategory: 'defense',
    passiveSummary: 'DEF +4 / HP +15 / 致命傷を1回HP1で耐える',
    perks: [
      { text: '防御・耐久系アイテムの購入価格が割引される', phase: 2 },
      { text: '土属性の重装備や盾を購入できる', phase: 2 },
      { text: 'ダンジョンで一度だけ致命的なダメージを軽減できる', phase: 1 },
      { text: 'パーティ参戦時、味方全体の防御力を補助できる', phase: 3 },
    ],
    skill: {
      id: 'fac_earth',
      name: '大地の重圧',
      mp: 9,
      kind: 'attack',
      target: 'one',
      power: 0,
      pct_hp: 0.1,
      self_buff: 'def',
      color: '#d97706',
      desc: '現在HP10%の割合ダメージ＋3ターン被ダメ20%軽減',
    },
  },
  dark: {
    id: 'dark',
    name: 'Ⅶ. 闇の派閥',
    shortName: '闇',
    color: '#a855f7',
    symbol: '誰にも真似できない個性',
    roleLabel: '割合＋複合',
    shopDiscountCategory: null,
    passiveSummary: '選択した戦闘スタイルで能力が上昇',
    perks: [
      { text: '他派閥では購入できない特殊装備を購入できる', phase: 2 },
      { text: '複数属性の魔導具を取り扱う限定ショップを利用できる', phase: 2 },
      { text: '自分の戦闘スタイルに合わせた特殊効果を選択できる', phase: 1 },
      { text: '通常とは異なる特殊なダンジョン報酬を獲得できる', phase: 3 },
    ],
    skill: {
      id: 'fac_dark',
      name: '虚無の侵食',
      mp: 10,
      kind: 'attack',
      target: 'one',
      power: 14,
      hybrid: true,
      atk_scale: 0.6,
      mag_scale: 0.6,
      def_scale: 0.35,
      pct_hp: 0.1,
      color: '#a855f7',
      desc: '複合攻撃＋敵の現在HP10%の割合ダメージ',
    },
  },
  colorless: {
    id: 'colorless',
    name: 'Ⅷ. 無色の派閥｜無色の庭',
    shortName: '無色の庭',
    color: '#d4d4d8',
    symbol: '静かに秘めたる力',
    roleLabel: null,
    shopDiscountCategory: null,
    passiveSummary: null,
    perks: [
      { text: '無色属性限定の魔導具を購入できる', phase: 2 },
      { text: '他派閥では入手困難な特殊素材を購入できる', phase: 2 },
      { text: '属性に縛られない特殊な装備を使用できる', phase: 2 },
      { text: '無色の庭専用の交換所を利用できる', phase: 2 },
    ],
    skill: null,
  },
  fairy: {
    id: 'fairy',
    name: 'Ⅸ. 妖聖の派閥',
    shortName: '妖聖',
    color: '#f9a8d4',
    symbol: '幻想・自然・精霊・調和',
    roleLabel: 'ヒール＋サポ',
    shopDiscountCategory: null,
    passiveSummary: '回復効果 +15% / DEF +2',
    perks: [
      { text: '妖聖派閥限定の魔導具を購入できる', phase: 2 },
      { text: '幻想魔法に関係する特殊アイテムを購入できる', phase: 2 },
      { text: '妖精の加護を宿した限定装備を購入できる', phase: 2 },
      { text: '通常の購買所では取り扱わない希少な植物・素材を購入できる', phase: 2 },
    ],
    skill: {
      id: 'fac_fairy',
      name: '妖聖の祈り',
      mp: 8,
      kind: 'heal',
      target: 'self',
      power: 28,
      self_buff: 'def',
      color: '#f9a8d4',
      desc: 'HPを回復し、3ターン被ダメージを20%軽減する',
    },
  },
};

export const isRpgFaction = (v: unknown): v is RpgFaction => (RPG_FACTIONS as readonly unknown[]).includes(v);

export const sanitizeDarkStyle = (v: unknown): DarkStyle =>
  typeof v === 'string' && (DARK_STYLES as readonly string[]).includes(v) ? (v as DarkStyle) : 'offense';

/** RPG 設定の「ロール→派閥」を検査する */
export function sanitizeFactionRoles(raw: unknown): Record<string, RpgFaction> {
  const out: Record<string, RpgFaction> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw).slice(0, 300)) {
    if (/^\d{15,20}$/.test(k) && isRpgFaction(v)) out[k] = v;
  }
  return out;
}

const FACTION_KEYWORDS: [RpgFaction, string[]][] = [
  ['colorless', ['無色', '庭']],
  ['fairy', ['妖聖', '妖精', '精霊']],
  ['thunder', ['雷', '閃光']],
  ['light', ['光', '導き']],
  ['fire', ['炎', '火', '情熱']],
  ['ice', ['氷', '静寂']],
  ['wind', ['風', '自由']],
  ['earth', ['土', '地', '不動']],
  ['dark', ['闇', '影']],
];

/** ロール名から派閥の案を返す */
export function suggestFaction(roleName: string): RpgFaction | null {
  for (const [faction, words] of FACTION_KEYWORDS) {
    if (words.some((w) => roleName.includes(w))) return faction;
  }
  return null;
}

/**
 * ロールと役職ランクから所属可能な派閥一覧を返す。
 * 評価落ち（downgraded）は最優先で未所属（'none'）。
 * 派閥ロールがあればそれ、無ければ卒業済み（sub / main）は 'colorless'、それ以外は 'none'。
 */
export function factionOptions(
  roles: string[],
  map: Record<string, RpgFaction>,
  rank: RpgRank,
  downgraded = false
): RpgFactionState[] {
  if (downgraded) return ['none'];
  const out: RpgFactionState[] = [];
  for (const r of roles) {
    const f = map[r];
    if (f && !out.includes(f)) out.push(f);
  }
  if (out.length) return out;
  if (rank === 'sub' || rank === 'main') return ['colorless'];
  return ['none'];
}

/** 本人が選んだ派閥（一覧にあれば）、無ければ先頭 */
export function resolveFaction(options: RpgFactionState[], chosen: unknown): RpgFactionState {
  if (typeof chosen === 'string' && options.includes(chosen as RpgFactionState)) return chosen as RpgFactionState;
  return options[0] ?? 'none';
}

export function factionBonus(faction: RpgFactionState, darkStyle: DarkStyle = 'offense'): FactionBonus {
  const zero: FactionBonus = { ...EMPTY_ALLOC, spd: 0 };
  switch (faction) {
    case 'fire':
      return { ...zero, atk: 3, mag: 2 };
    case 'ice':
      return { ...zero, mag: 3, def: 2 };
    case 'thunder':
      return { ...zero, spd: 4 };
    case 'wind':
      return { ...zero, atk: 2, spd: 3 };
    case 'earth':
      return { ...zero, hp: 15, def: 4 };
    case 'fairy':
      return { ...zero, def: 2 };
    case 'dark': {
      const style = sanitizeDarkStyle(darkStyle);
      if (style === 'magic') return { ...zero, mag: 4 };
      if (style === 'guard') return { ...zero, hp: 15, def: 4 };
      return { ...zero, atk: 4 };
    }
    default:
      return zero;
  }
}

export const factionHealRate = (faction: RpgFactionState): number => (faction === 'light' || faction === 'fairy' ? 1.15 : 1);

export const factionSkill = (faction: RpgFactionState): FactionSkillSpec | null =>
  faction === 'none' ? null : FACTION_DEFS[faction].skill;

export const factionEndureOnce = (faction: RpgFactionState): boolean => faction === 'earth';

export const factionFirstStrikeBonus = (faction: RpgFactionState): number => (faction === 'thunder' ? 0.2 : 0);

export const FACTION_LEVEL_SPELLS_READY: readonly RpgFaction[] = ['light', 'fire'];

/**
 * 派閥ごとのレベル到達で習得できる魔法一覧。
 * 現在は光派閥（light）・炎派閥（fire）のみ設定済み。その他の派閥は準備中（空配列）。
 */
export const FACTION_LEVEL_SPELLS: Record<RpgFaction, FactionLevelSpell[]> = {
  light: [
    {
      level: 3,
      id: 'fac_light_lv3',
      name: 'ルクス・ベネディクション',
      mp: 6,
      kind: 'attack',
      target: 'one',
      power: 10,
      mag_scale: 1.3,
      def_scale: 0.25,
      color: '#ffe58f',
      effect: '単体130%攻撃',
      desc: '光の加護で単体に130%攻撃',
    },
    {
      level: 13,
      id: 'fac_light_lv13',
      name: 'ホーリー・リジェネ',
      mp: 9,
      kind: 'attack',
      target: 'one',
      power: 12,
      mag_scale: 1.5,
      def_scale: 0.25,
      self_heal_pct: 0.05,
      color: '#ffe58f',
      effect: '単体150%攻撃＋5%回復',
      desc: '単体150%攻撃と同時にHPを5%回復',
    },
    {
      level: 23,
      id: 'fac_light_lv23',
      name: 'アウラ・ブースト',
      mp: 12,
      kind: 'attack',
      target: 'one',
      power: 14,
      mag_scale: 1.8,
      def_scale: 0.25,
      self_buff: 'atk',
      color: '#ffe58f',
      effect: '単体180%攻撃＋30%バフ',
      desc: '単体180%攻撃＋攻魔バフを付与',
    },
    {
      level: 43,
      id: 'fac_light_lv43',
      name: 'セイクリッド・ヒール',
      mp: 15,
      kind: 'attack',
      target: 'one',
      power: 16,
      mag_scale: 1.9,
      def_scale: 0.25,
      self_buff: 'atk',
      color: '#ffe58f',
      effect: '単体190%攻撃＋70%バフ',
      desc: '単体190%攻撃＋強力な攻魔バフを付与',
    },
    {
      level: 63,
      id: 'fac_light_lv63',
      name: 'ルミナス・プロテクション',
      mp: 20,
      kind: 'attack',
      target: 'all',
      power: 18,
      mag_scale: 2.1,
      def_scale: 0.25,
      self_buff: 'atk',
      color: '#ffe58f',
      effect: '全体210%攻撃＋120%バフ',
      desc: '全体210%攻撃＋攻魔バフを付与',
    },
    {
      level: 73,
      id: 'fac_light_lv73',
      name: 'アルカディア・グレイス',
      mp: 22,
      kind: 'heal',
      target: 'self',
      power: 40,
      self_heal_pct: 0.5,
      self_buff: 'atk',
      color: '#ffe58f',
      effect: '150%バフ＋全体50%回復',
      desc: '攻魔バフを付与し、全体HPを50%回復',
    },
    {
      level: 93,
      id: 'fac_light_lv93',
      name: 'セラフィム・リザレクション',
      mp: 28,
      kind: 'attack',
      target: 'one',
      power: 28,
      mag_scale: 4.3,
      def_scale: 0.25,
      self_heal_pct: 0.5,
      color: '#ffe58f',
      effect: '単体430%×6攻撃＋全体回復',
      desc: '単体430%×6の猛攻と同時に全体回復',
    },
    {
      level: 113,
      id: 'fac_light_lv113',
      name: 'ソル・インヴィクタス',
      mp: 34,
      kind: 'attack',
      target: 'one',
      power: 36,
      mag_scale: 6.3,
      def_scale: 0.25,
      self_buff: 'atk',
      self_heal_pct: 0.7,
      color: '#ffe58f',
      effect: '単体630%攻撃＋180%バフ＋全体70%回復',
      desc: '単体630%攻撃＋攻魔バフ＋全体70%回復',
    },
    {
      level: 130,
      id: 'fac_light_lv130',
      name: 'エデン・オブ・エタニティ',
      mp: 42,
      kind: 'attack',
      target: 'all',
      power: 45,
      mag_scale: 8.3,
      def_scale: 0.25,
      self_buff: 'atk',
      pct_hp: 0.3,
      color: '#ffe58f',
      effect: '全体830%攻撃＋430%バフ＋敵HPの30%ダメージ上乗せ',
      desc: '全体830%攻撃＋攻魔バフ＋敵HP30%割合ダメージ',
    },
  ],
  fire: [
    {
      level: 3,
      id: 'fac_fire_lv3',
      name: 'フレア',
      mp: 6,
      kind: 'attack',
      target: 'one',
      power: 12,
      mag_scale: 1.5,
      def_scale: 0.25,
      color: '#ff6a3d',
      effect: '単体150%攻撃',
      desc: '炎の力で単体に150%攻撃',
    },
    {
      level: 13,
      id: 'fac_fire_lv13',
      name: 'ブレイズ',
      mp: 10,
      kind: 'attack',
      target: 'all',
      power: 14,
      hybrid: true,
      atk_scale: 1.0,
      mag_scale: 1.7,
      def_scale: 0.3,
      color: '#ff6a3d',
      effect: '単体170%攻撃×全体100%複合攻撃',
      desc: '単体170%×全体100%の複合攻撃',
    },
    {
      level: 23,
      id: 'fac_fire_lv23',
      name: 'インフェルノ',
      mp: 12,
      kind: 'attack',
      target: 'one',
      power: 14,
      mag_scale: 1.6,
      def_scale: 0.25,
      self_buff: 'atk',
      color: '#ff6a3d',
      effect: '単体160%ダメージ＋味方全体40%火力バフ',
      desc: '単体160%ダメージ＋味方全体に40%火力バフ',
    },
    {
      level: 43,
      id: 'fac_fire_lv43',
      name: 'ヴォルカニック',
      mp: 18,
      kind: 'attack',
      target: 'all',
      power: 20,
      hybrid: true,
      atk_scale: 2.1,
      mag_scale: 2.8,
      def_scale: 0.3,
      self_buff: 'def',
      color: '#ff6a3d',
      effect: '単体280%×全体210%複合攻撃×味方全体に80%シールド付与',
      desc: '単体280%×全体210%複合攻撃＋シールド付与',
    },
    {
      level: 63,
      id: 'fac_fire_lv63',
      name: 'ヘルフレイム',
      mp: 22,
      kind: 'attack',
      target: 'one',
      power: 26,
      mag_scale: 2.3,
      def_scale: 0.15,
      debuff: true,
      color: '#ff6a3d',
      effect: '単体230%攻撃×8×敵の防御40%カット',
      desc: '単体230%×8攻撃＋敵の防御40%カット',
    },
    {
      level: 73,
      id: 'fac_fire_lv73',
      name: 'クリムゾンノヴァ',
      mp: 26,
      kind: 'attack',
      target: 'all',
      power: 30,
      hybrid: true,
      atk_scale: 4.2,
      mag_scale: 4.8,
      def_scale: 0.3,
      color: '#ff6a3d',
      effect: '単体420%×全体480%複合攻撃',
      desc: '単体420%×全体480%の超火力複合攻撃',
    },
    {
      level: 93,
      id: 'fac_fire_lv93',
      name: 'カタストロフィア',
      mp: 30,
      kind: 'attack',
      target: 'all',
      power: 34,
      mag_scale: 5.7,
      def_scale: 0.25,
      debuff: true,
      color: '#ff6a3d',
      effect: '全体570%攻撃×70%攻撃カット',
      desc: '全体570%攻撃＋敵の攻撃70%カット',
    },
    {
      level: 113,
      id: 'fac_fire_lv113',
      name: 'エンペリアルフレア',
      mp: 36,
      kind: 'attack',
      target: 'all',
      power: 40,
      hybrid: true,
      atk_scale: 4.3,
      mag_scale: 7.3,
      def_scale: 0.3,
      self_buff: 'atk',
      color: '#ff6a3d',
      effect: '単体730%×全体430%の複合攻撃＋430%攻撃バフ',
      desc: '単体730%×全体430%複合攻撃＋攻撃バフ',
    },
    {
      level: 130,
      id: 'fac_fire_lv130',
      name: 'カリオン・プロミネンス',
      mp: 45,
      kind: 'attack',
      target: 'all',
      power: 50,
      hybrid: true,
      atk_scale: 5.2,
      mag_scale: 10.5,
      def_scale: 0.3,
      pct_hp: 0.7,
      color: '#ff6a3d',
      effect: '全体1050%×敵HP70%攻撃上乗せ複合攻撃',
      desc: '全体1050%＋敵HP70%ダメージ上乗せ複合攻撃',
    },
  ],
  ice: [],
  thunder: [],
  wind: [],
  earth: [],
  dark: [],
  colorless: [],
  fairy: [],
};

export const isFactionLevelSpellsReady = (faction: RpgFactionState): boolean =>
  faction !== 'none' && FACTION_LEVEL_SPELLS[faction].length > 0;

export const factionLevelSpells = (faction: RpgFactionState): FactionLevelSpell[] =>
  faction === 'none' ? [] : FACTION_LEVEL_SPELLS[faction];

export const unlockedFactionSpells = (faction: RpgFactionState, level: number): FactionLevelSpell[] =>
  factionLevelSpells(faction).filter((sp) => level >= sp.level);
