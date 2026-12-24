/**
 * サーバー側に保存される品物（武器・防具・魔装具・消耗品・素材・魔導書・称号）の定義と、
 * ランク・装備の上乗せ・報酬の検査。
 * サーバーとブラウザの両方から使うので、DB や DOM は使わない。
 */
import type { RoleKinds } from '@/lib/memberRoles';
import { MAX_RPG_REWARD } from './shared';
import { EMPTY_ALLOC, RPG_STAT_KEYS, type RpgAlloc } from './stats';

export const RPG_ITEM_TYPES = ['weapon', 'armor', 'accessory', 'consumable', 'material', 'tome', 'title'] as const;
export type RpgItemType = (typeof RPG_ITEM_TYPES)[number];
export const RPG_ITEM_TYPE_LABELS: Record<RpgItemType, string> = {
  weapon: '武器',
  armor: '防具',
  accessory: '魔装具',
  consumable: '消耗品',
  material: '素材',
  tome: '魔導書',
  title: '称号',
};

/** 能力値・強化・エンチャントの対象になる装備か */
export const isGearType = (t: RpgItemType | undefined | null): t is 'weapon' | 'armor' | 'accessory' =>
  t === 'weapon' || t === 'armor' || t === 'accessory';

/** 持ち物で1行に合算して持てる品物か（素材・消耗品） */
export const isStackableType = (t: RpgItemType | undefined | null): t is 'material' | 'consumable' =>
  t === 'material' || t === 'consumable';

/** なし < 新人 < サブ < メイン */
export const RPG_RANKS = ['none', 'new', 'sub', 'main'] as const;
export type RpgRank = (typeof RPG_RANKS)[number];
export const RPG_RANK_LABELS: Record<RpgRank, string> = { none: 'なし', new: '新人', sub: 'サブ', main: 'メイン' };

export const DISCOUNT_CATEGORIES = ['heal', 'attack', 'defense', 'explore'] as const;
export type RpgDiscountCategory = (typeof DISCOUNT_CATEGORIES)[number];

/** 消耗品の効果。サーバー検証付きで 2D RPG のフィールド・戦闘から使う */
export interface RpgConsumableEffect {
  /** 0..9999 の整数。HP 回復基礎量 */
  hp?: number;
  /** 0..9999 の整数。MP 固定回復量 */
  mp?: number;
  /** 0..10 の整数ターン数。攻魔 +20% */
  atk_buff?: number;
  /** 0..10 の整数ターン数。被ダメ -20% */
  def_buff?: number;
  /** 0..10 の整数ターン数。素早さ +30% */
  spd_buff?: number;
  /** 0..300 の整数基礎威力。敵への攻撃ダメージ */
  dmg?: number;
  /** dmg > 0 または debuff > 0 の対象（未指定は 'one'） */
  dmg_target?: 'one' | 'all';
  /** 0..10 の整数ターン数。敵弱体化 */
  debuff?: number;
  /** 戦闘中の弱体解除＋加護メッセージ（第3弾の状態異常対応の受け皿） */
  cure?: boolean;
  /** 通常戦闘から確実に逃走 */
  escape?: boolean;
  /** ボス戦専用 */
  boss_only?: boolean;
  /** 戦闘中のみ使用可能 */
  battle_only?: boolean;
}

export interface RpgItemDef {
  id: string;
  name: string;
  type: RpgItemType;
  desc: string;
  /** 一覧のアイコンの色 */
  color: string;
  /** 装備したときの上乗せ（素材・消耗品・魔導書・称号は 0） */
  stats: RpgAlloc;
  /** 素早さの上乗せ（装備のみ、-999..999、0 は省略） */
  spd?: number;
  /** 派閥割引カテゴリ（未指定時は店舗の既定カテゴリを使用） */
  discount_cat?: RpgDiscountCategory;
  /** 装備できる最低ランク */
  min_rank: RpgRank;
  /** false = 運営が非表示にした（持っている人の分は残る） */
  is_active: boolean;
  /** 魔導書で覚える魔法（tome のときだけ） */
  spell?: RpgSpellSpec;
  /** 消耗品の効果（consumable のとき必須） */
  effect?: RpgConsumableEffect;
  /** 伝説武具フラグ（市場出品不可） */
  legendary?: boolean;
}

/** 魔導書で覚える魔法。威力の計算はストーリーの魔法と同じ */
export interface RpgSpellSpec {
  name: string;
  mp: number;
  kind: 'attack' | 'heal';
  target: 'one' | 'all' | 'self';
  power: number;
  desc: string;
  color: string;
}

/** 覚えた魔法のゲーム内の ID */
export const serverSpellId = (itemId: string) => `srv_${itemId}`;

export const SPELL_LIMITS = { mp: [1, 40], attackPower: [1, 80], healPower: [1, 200], name: 12, desc: 40 } as const;

export const ITEM_ID_RE = /^[a-z0-9_]{1,30}$/;
const DEFAULT_COLOR = '#c9b8ff';

/** 消耗品が戦闘中限定かどうか */
export function isBattleOnlyEffect(e: RpgConsumableEffect | undefined): boolean {
  if (!e) return false;
  return !!(e.battle_only || e.boss_only || e.escape || (e.dmg ?? 0) > 0 || (e.atk_buff ?? 0) > 0 || (e.def_buff ?? 0) > 0 || (e.spd_buff ?? 0) > 0 || (e.debuff ?? 0) > 0);
}

/** 消耗品の効果を短い文にまとめる（一覧・説明用） */
export function consumableSummary(e: RpgConsumableEffect | undefined): string {
  if (!e) return '';
  const parts: string[] = [];
  if (e.hp) parts.push(`HP+${e.hp}`);
  if (e.mp) parts.push(`MP+${e.mp}`);
  if (e.dmg) parts.push(`${e.dmg_target === 'all' ? '全体' : '単体'}威力${e.dmg}`);
  if (e.atk_buff) parts.push(`攻魔+20%(${e.atk_buff}T)`);
  if (e.def_buff) parts.push(`防御+20%(${e.def_buff}T)`);
  if (e.spd_buff) parts.push(`速+30%(${e.spd_buff}T)`);
  if (e.debuff) parts.push(`${e.dmg_target === 'all' ? '全体' : ''}弱体(${e.debuff}T)`);
  if (e.cure) parts.push('弱体解除');
  if (e.escape) parts.push('確実逃走');
  if (e.boss_only) parts.push('ボス専用');
  else if (isBattleOnlyEffect(e)) parts.push('戦闘用');
  return parts.join(' / ');
}

const tome = (id: string, name: string, desc: string, color: string, spell: RpgSpellSpec, min_rank: RpgRank = 'none'): RpgItemDef => ({
  id,
  name,
  type: 'tome',
  desc,
  color,
  stats: { ...EMPTY_ALLOC },
  min_rank,
  is_active: true,
  spell,
});

const def = (
  id: string,
  name: string,
  type: RpgItemType,
  desc: string,
  color: string,
  stats: Partial<RpgAlloc> = {},
  min_rank: RpgRank = 'none',
  extra: { spd?: number; discount_cat?: RpgDiscountCategory; legendary?: boolean } = {}
): RpgItemDef => {
  const out: RpgItemDef = { id, name, type, desc, color, stats: { ...EMPTY_ALLOC, ...stats }, min_rank, is_active: true };
  if (extra.spd) out.spd = extra.spd;
  if (extra.discount_cat) out.discount_cat = extra.discount_cat;
  if (extra.legendary) out.legendary = true;
  return out;
};

const consumable = (
  id: string,
  name: string,
  desc: string,
  color: string,
  effect: RpgConsumableEffect,
  extra: { min_rank?: RpgRank; discount_cat?: RpgDiscountCategory } = {}
): RpgItemDef => {
  const out: RpgItemDef = {
    id,
    name,
    type: 'consumable',
    desc,
    color,
    stats: { ...EMPTY_ALLOC },
    min_rank: extra.min_rank ?? 'none',
    is_active: true,
    effect,
  };
  if (extra.discount_cat) out.discount_cat = extra.discount_cat;
  return out;
};

/** 最初から入る品物（運営がダッシュボードで編集・追加できる） */
export const BASE_ITEM_DEFS: RpgItemDef[] = [
  // ── 武器（武装鍛冶店・古物商・無色の庭交換所） ──
  def('oak_staff', '樫の杖', 'weapon', '樫の木を削った杖。魔力がなじみやすい。', '#b08850', { atk: 2, mag: 4 }),
  def('iron_sword', '鉄の剣', 'weapon', '学院の鍛冶場で打たれた剣。', '#a0a8b8', { atk: 6 }),
  def('steel_spear', '鋼の槍', 'weapon', 'リーチと貫通力に優れた鋼鉄の槍。', '#94a3b8', { atk: 9 }),
  def('battle_axe', '戦斧', 'weapon', '重厚な両手斧。守りを削って強烈な一撃を放つ。', '#b45309', { atk: 12, def: -1 }),
  def('gale_dagger', '疾風の短剣', 'weapon', '風を切るように素早く振るえる短剣。', '#6ee7b7', { atk: 7 }, 'none', { spd: 3 }),
  def('crystal_wand', '水晶の杖', 'weapon', '魔力の結晶をはめた杖。サブ以上の生徒に許される。', '#8fd0ff', { atk: 2, mag: 9 }, 'sub'),
  def('fire_greatsword', '紅蓮の大剣', 'weapon', '炎の派閥に許された紅蓮の大剣。', '#ff6a3d', { atk: 14, mag: 4 }),
  def('thunder_lance', '雷鳴の槍', 'weapon', '雷の派閥に伝わる電光を纏う槍。', '#fde047', { atk: 11 }, 'none', { spd: 5 }),
  def('dark_eclipse_blade', '蝕影の魔剣', 'weapon', '闇の派閥が扱う禁断の魔剣。生命力と引き換えに極大の力を得る。', '#a855f7', { atk: 12, mag: 10, hp: -10 }),
  def('relic_blade', '古代の銘剣', 'weapon', '失われた文明が遺した伝説の銘剣。', '#f59e0b', { atk: 16, mag: 6 }, 'main'),
  def('colorless_astral_blade', '無色の星剣', 'weapon', '無色の庭の交換所でのみ授けられる星光の剣。', '#e4e4e7', { atk: 13, mag: 11 }, 'none', { spd: 3 }),

  // ── 防具（防具工房・古物商） ──
  def('leather_coat', '革のコート', 'armor', '丈夫な革のコート。', '#8a5a3a', { hp: 10, def: 4 }),
  def('mage_robe', '魔導のローブ', 'armor', '魔力を通す糸で織られたローブ。', '#6a4ac0', { def: 3, mag: 3 }),
  def('iron_chainmail', '鉄兜と鎖帷子', 'armor', '堅実な守りを固める鎖帷子の装備一式。', '#9ca3af', { hp: 18, def: 7 }),
  def('knight_plate', '騎士の重鎧', 'armor', '白銀の板金で全身を守る重装鎧。', '#cbd5e1', { hp: 28, def: 11 }),
  def('ice_crystal_mail', '氷晶の鎧', 'armor', '氷の派閥が鍛えた凍気の結晶鎧。', '#7dd3fc', { hp: 20, def: 10, mag: 4 }),
  def('earth_bastion_armor', '不動の重鎧', 'armor', '土の派閥の象徴たる鉄壁の重鎧。', '#d97706', { hp: 40, def: 14 }),
  def('relic_cloak', '星屑の外套', 'armor', '星屑の織物で仕立てられた古代の外套。', '#818cf8', { hp: 30, def: 12, mag: 6 }, 'main'),

  // ── 魔装具（魔装具店・古物商） ──
  def('silver_ring', '銀の指輪', 'accessory', '魔力の流れを整える銀細工の指輪。', '#cbd5e1', { mag: 4 }),
  def('ruby_necklace', '紅玉の首飾り', 'accessory', '闘志を高める紅玉の首飾り。', '#f43f5e', { atk: 4, hp: 10 }),
  def('guard_charm', '守護のお守り', 'accessory', '身を守る結界が刻まれたお守り。', '#38bdf8', { def: 4, hp: 12 }),
  def('arcana_brooch', '魔導のブローチ', 'accessory', '高純度の魔石をあしらったブローチ。', '#a78bfa', { mag: 7 }, 'none', { spd: 1 }),
  def('thunder_anklet', '雷光の脚輪', 'accessory', '雷の派閥限定。瞬発力を飛躍的に高める脚輪。', '#fde047', { atk: 3 }, 'none', { spd: 6 }),
  def('earth_greatshield', '大地の重盾', 'accessory', '土の派閥限定。岩盤の如き守りを与える重盾。', '#d97706', { hp: 25, def: 9 }),
  def('dark_abyss_ring', '深淵の指輪', 'accessory', '闇の派閥限定。深淵の魔力を宿す指輪。', '#a855f7', { atk: 6, mag: 6, hp: -8 }, 'none', { spd: 2 }),
  def('colorless_blank_ring', '無銘の魔装環', 'accessory', '無色の庭限定。あらゆる能力を均等に底上げする魔装環。', '#d4d4d8', { hp: 12, atk: 4, mag: 4, def: 4 }, 'none', { spd: 2 }),
  def('fairy_blessing_crown', '妖精の加護冠', 'accessory', '妖聖の派閥限定。精霊の加護が宿る花冠。', '#f9a8d4', { hp: 20, mag: 5, def: 5 }),
  def('relic_monocle', '古の単眼鏡', 'accessory', '敵の弱点を見抜く古代の魔導単眼鏡。', '#fbbf24', { mag: 8 }, 'sub', { spd: 5 }),

  // ── 消耗品（薬品調合店・魔導具店・冒険用品店・古物商） ──
  consumable('potion_hp', '回復薬', 'HPを60回復する基本の回復薬。', '#4ade80', { hp: 60 }),
  consumable('potion_hi_hp', '上回復薬', 'HPを140回復する上位の調合薬。', '#22c55e', { hp: 140 }),
  consumable('potion_mp', '魔力回復薬', 'MPを25回復する青い霊薬。', '#60a5fa', { mp: 25 }),
  consumable('potion_cure', '清浄薬', 'HPを40回復し、心の乱れや弱体を清める薬。', '#a7f3d0', { hp: 40, cure: true }),
  consumable('light_elixir', '導きの霊薬', '光の派閥限定。HPを260、MPを35回復する秘薬。', '#ffe58f', { hp: 260, mp: 35 }),
  consumable('fire_rage_tonic', '情熱の闘気薬', '炎の派閥限定。3ターン攻魔を20%高める戦闘用秘薬。', '#ff6a3d', { atk_buff: 3, battle_only: true }),
  consumable('ice_still_ward', '静寂の護符', '氷の派閥限定。3ターン被ダメージを20%軽減し弱体を防ぐ。', '#7dd3fc', { def_buff: 3, cure: true, battle_only: true }),
  consumable('thunder_swift_tonic', '閃光の迅薬', '雷の派閥限定。3ターン素早さを30%高める迅薬。', '#fde047', { spd_buff: 3, battle_only: true }),
  consumable('scroll_flame', '火炎の巻物', '炎を放ち敵1体にダメージを与える巻物。', '#f97316', { dmg: 38, dmg_target: 'one', battle_only: true }),
  consumable('scroll_storm', '嵐の巻物', '烈風を呼び敵全体にダメージを与える巻物。', '#34d399', { dmg: 26, dmg_target: 'all', battle_only: true }),
  consumable('fire_hell_scroll', '業火の巻物', '炎の派閥限定。業火で敵全体を焼き払う上位巻物。', '#ef4444', { dmg: 55, dmg_target: 'all', battle_only: true }),
  consumable('fire_boss_seal', '烈火の決戦印', '炎の派閥限定・ボス戦専用。大打撃と攻魔強化を同時に放つ。', '#dc2626', {
    dmg: 80,
    dmg_target: 'one',
    atk_buff: 3,
    boss_only: true,
    battle_only: true,
  }),
  consumable('ice_silence_orb', '静寂の氷玉', '氷の派閥限定。氷撃と同時に敵を3ターン弱体化させる。', '#38bdf8', {
    dmg: 40,
    dmg_target: 'one',
    debuff: 3,
    battle_only: true,
  }),
  consumable('dark_tri_scroll', '三属収束の巻物', '闇の派閥限定。三属性を収束させ敵全体に打撃と弱体を与える。', '#9333ea', {
    dmg: 48,
    dmg_target: 'all',
    debuff: 2,
    battle_only: true,
  }),
  consumable('dark_void_orb', '虚無の魔導球', '闇の派閥限定。単体への強力な魔力撃と攻魔強化を放つ。', '#7e22ce', {
    dmg: 65,
    dmg_target: 'one',
    atk_buff: 2,
    battle_only: true,
  }),
  consumable('colorless_prism_orb', '無色のプリズム', '無色の庭限定。HPとMPを回復しつつ敵を弱体化させる。', '#e4e4e7', {
    hp: 120,
    mp: 30,
    debuff: 2,
    dmg_target: 'one',
    battle_only: true,
  }),
  consumable('fairy_spirit_bell', '幻想の精霊鈴', '妖聖の派閥限定。HPを180回復し3ターン防御を固める。', '#f9a8d4', {
    hp: 180,
    def_buff: 3,
    battle_only: true,
  }),
  consumable('adv_torch', '冒険者の松明', '火の粉を飛ばし敵1体を攻撃しつつ素早さを高める。', '#fb923c', {
    dmg: 20,
    dmg_target: 'one',
    spd_buff: 2,
    battle_only: true,
  }),
  consumable('adv_rope', '脱出の縄', '通常の戦闘から確実に逃げ出すための縄。', '#d6b48c', { escape: true, battle_only: true }),
  consumable('adv_trap_kit', '罠解除道具', '危険を察知して2ターン防御を固め弱体を防ぐ。', '#a3a3a3', { def_buff: 2, cure: true, battle_only: true }),
  consumable('wind_feather', '自由の風羽', '風の派閥限定。確実に逃走しつつ3ターン素早さを高める風羽。', '#6ee7b7', {
    escape: true,
    spd_buff: 3,
    battle_only: true,
  }),
  consumable('relic_elixir', '古代の秘薬', 'HPを350、MPを60回復する失われた時代の秘薬。', '#fbbf24', { hp: 350, mp: 60 }),

  // ── 魔導書 ──
  tome('tome_frost', 'フロストの書', '読むと氷の魔法「フロスト」を覚える。', '#9ad8ff', {
    name: 'フロスト',
    mp: 5,
    kind: 'attack',
    target: 'one',
    power: 24,
    desc: '氷のつぶてで敵1体を攻撃',
    color: '#9ad8ff',
  }),
  tome('tome_cure', 'キュアの書', '読むと回復の魔法「キュア」を覚える。', '#9af0b0', {
    name: 'キュア',
    mp: 6,
    kind: 'heal',
    target: 'self',
    power: 60,
    desc: 'HPを回復',
    color: '#7be07b',
  }),
  tome('tome_fairy_glow', '幻想光波の書', '妖聖の派閥限定。読むと全体光魔法「幻想光波」を覚える。', '#f9a8d4', {
    name: '幻想光波',
    mp: 11,
    kind: 'attack',
    target: 'all',
    power: 42,
    desc: '幻想の光波で敵全体を攻撃',
    color: '#f9a8d4',
  }),

  // ── 素材（採集・ドロップ・魔石商・古物商・冒険用品店） ──
  def('herb', '薬草', 'material', '森で摘める薬草。', '#5fd38a'),
  def('iron_ore', '鉄鉱石', 'material', '塔のふもとで掘れる鉱石。', '#7a7a88'),
  def('magic_crystal', '魔力の結晶', 'material', '魔力が固まった結晶。', '#c08cff'),
  def('oak_wood', '樫の木材', 'material', '杖づくりに使う木材。', '#a07040'),
  def('wolf_fang', '狼の牙', 'material', '森の狼が落とす鋭い牙。', '#e8e0d0'),
  def('wisp_dust', '精霊の粉', 'material', 'ウィスプが残すきらめく粉。', '#b8f0ff'),
  def('adv_key_bundle', '解錠の鍵束', 'material', '探索用の鍵束。今後の迷宮探索でも役立つ。', '#eab308'),
  def('enhance_shard', '強化の欠片', 'material', '装備を +1〜+5 へ強化するための欠片。', '#93c5fd'),
  def('enhance_crystal', '強化結晶', 'material', '装備を +6〜+10 へ強化するための高純度結晶。', '#60a5fa'),
  def('stone_fire', '炎の魔石', 'material', '炎の刻印を刻むための魔石。', '#ff6a3d'),
  def('stone_ice', '氷の魔石', 'material', '氷の刻印を刻むための魔石。', '#7dd3fc'),
  def('stone_thunder', '雷の魔石', 'material', '雷の刻印を刻むための魔石。', '#fde047'),
  def('stone_wind', '風の魔石', 'material', '風の刻印を刻むための魔石。', '#6ee7b7'),
  def('stone_earth', '土の魔石', 'material', '土の刻印を刻むための魔石。', '#d97706'),
  def('stone_light', '光の魔石', 'material', '光の刻印を刻むための魔石。', '#ffe58f'),
  def('stone_dark', '闇の魔石', 'material', '闇の刻印を刻むための魔石。', '#a855f7'),
  def('colorless_ether_core', '無垢のエーテル核', 'material', '無色の刻印や専用交換所で使う特殊な核。', '#e4e4e7'),
  def('fairy_moon_blossom', '月光の精霊花', 'material', '妖聖の派閥限定。妖精の刻印に使う希少な霊花。', '#f9a8d4'),
  def('relic_core', '古遺物の核', 'material', '古代の刻印を刻むための希少な遺物核。', '#f59e0b'),

  def('labyrinth_crest', '迷宮の証', 'material', '無限迷宮の階層ボスを撃破した証。伝説武具の鍛造に使う。', '#38bdf8'),
  def('raid_crest', '討伐の証', 'material', 'ギルド討伐戦レイドで獲得する証。伝説武具の鍛造に使う。', '#f97316'),
  def('colosseum_crest', '闘技の証', 'material', '魔導闘技場コロシアムの昇格で得る証。伝説武具の鍛造に使う。', '#facc15'),
  def('expedition_crest', '秘境の証', 'material', '秘境探索の帰還報酬として得る証。伝説武具の鍛造に使う。', '#34d399'),
  def('abyss_shard', '深淵の結晶', 'material', '深淵の裂け目や迷宮高層に眠る希少な結晶。伝説武具の鍛造に使う。', '#a855f7'),

  // ── 伝説武具（第3弾・市場出品不可） ──
  def('leg_star_blade', '星詠みの聖剣', 'weapon', '星辰の輝きを宿す伝説の聖剣。', '#fde047', { atk: 26, mag: 22 }, 'none', { spd: 4, legendary: true }),
  def('leg_inferno_staff', '業火の覇杖', 'weapon', '万物を焼き払う太古の魔杖。', '#ff6a3d', { atk: 14, mag: 32, hp: 20 }, 'none', { legendary: true }),
  def('leg_thunder_spear', '雷帝の閃槍', 'weapon', '雷鳴のごとき速さで貫く伝説の槍。', '#facc15', { atk: 28 }, 'none', { spd: 10, legendary: true }),
  def('leg_void_scythe', '虚無の大鎌', 'weapon', '虚無の魔力を刈り取る深淵の大鎌。', '#a855f7', { atk: 24, mag: 24, def: 6 }, 'none', { legendary: true }),
  def('leg_aegis_plate', '不動の神鎧', 'armor', 'あらゆる災厄を退ける伝説の重鎧。', '#d97706', { hp: 70, def: 26 }, 'none', { legendary: true }),
  def('leg_astral_robe', '星穹の法衣', 'armor', '星々の加護を織り込んだ伝説の法衣。', '#818cf8', { hp: 45, def: 18, mag: 14 }, 'none', { legendary: true }),
  def('leg_glacier_mail', '氷獄の聖衣', 'armor', '永久凍土の結晶で鍛えた伝説の聖衣。', '#7dd3fc', { hp: 55, def: 22, mag: 10 }, 'none', { legendary: true }),
  def('leg_elysia_crown', 'エリシアの星冠', 'accessory', '学院の伝承に謳われる至高の星冠。', '#ffe58f', { hp: 40, mag: 14, def: 10 }, 'none', { spd: 6, legendary: true }),
  def('leg_wind_wings', '自由の蒼翼', 'accessory', '疾風を纏い空を翔ける伝説の魔装具。', '#6ee7b7', { atk: 10, hp: 25 }, 'none', { spd: 14, legendary: true }),
  def('leg_abyss_heart', '深淵の魔核', 'accessory', '深淵の力を極限まで圧縮した伝説の魔核。', '#c084fc', { atk: 14, mag: 14, def: 8 }, 'none', { spd: 4, legendary: true }),

  // ── 称号 ──
  def('title_event', 'イベント入賞者', 'title', 'サーバーのイベントで活躍した証。', '#f0d060'),
  def('title_endgame_seeker', '深淵の探究者', 'title', '伝説武具を3種以上収集した冒険者の証。', '#c084fc'),
  def('title_endgame_legend', 'エリシアの伝説', 'title', '全10種の伝説武具を制覇した英雄の証。', '#fde047'),
];

const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isIntIn = (v: unknown, [min, max]: readonly [number, number]) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** 魔導書の魔法を検査する。範囲の外は丸めずに断る */
export function sanitizeSpellSpec(raw: unknown): RpgSpellSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  const name = text(r.name, SPELL_LIMITS.name);
  if (!name) return null;
  if (r.kind !== 'attack' && r.kind !== 'heal') return null;
  const okTarget = r.kind === 'heal' ? r.target === 'self' : r.target === 'one' || r.target === 'all';
  if (!okTarget) return null;
  if (!isIntIn(r.mp, SPELL_LIMITS.mp)) return null;
  if (!isIntIn(r.power, r.kind === 'heal' ? SPELL_LIMITS.healPower : SPELL_LIMITS.attackPower)) return null;
  return {
    name,
    mp: r.mp,
    kind: r.kind,
    target: r.target,
    power: r.power,
    desc: text(r.desc, SPELL_LIMITS.desc),
    color: typeof r.color === 'string' && COLOR_RE.test(r.color) ? r.color : DEFAULT_COLOR,
  };
}

/** 消耗品の効果を厳密に検査する。範囲外や効果が全く無いものは null */
export function sanitizeConsumableEffect(raw: unknown): RpgConsumableEffect | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: RpgConsumableEffect = {};
  const checkInt = (key: keyof RpgConsumableEffect, min: number, max: number): boolean => {
    const v = r[key];
    if (v === undefined || v === null || v === '') return true;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) return false;
    if (v > 0) (out as any)[key] = v;
    return true;
  };
  if (!checkInt('hp', 0, 9999)) return null;
  if (!checkInt('mp', 0, 9999)) return null;
  if (!checkInt('atk_buff', 0, 10)) return null;
  if (!checkInt('def_buff', 0, 10)) return null;
  if (!checkInt('spd_buff', 0, 10)) return null;
  if (!checkInt('dmg', 0, 300)) return null;
  if (!checkInt('debuff', 0, 10)) return null;
  if (r.dmg_target !== undefined && r.dmg_target !== null) {
    if (r.dmg_target !== 'one' && r.dmg_target !== 'all') return null;
    if (out.dmg || out.debuff) out.dmg_target = r.dmg_target;
  }
  if (r.cure === true) out.cure = true;
  if (r.escape === true) out.escape = true;
  if (r.boss_only === true) out.boss_only = true;
  if (r.battle_only === true || isBattleOnlyEffect(out)) out.battle_only = true;

  const hasAnyEffect = !!(
    out.hp ||
    out.mp ||
    out.atk_buff ||
    out.def_buff ||
    out.spd_buff ||
    out.dmg ||
    out.debuff ||
    out.cure ||
    out.escape
  );
  if (!hasAnyEffect) return null;
  return out;
}

const isRank = (v: unknown): v is RpgRank => typeof v === 'string' && (RPG_RANKS as readonly string[]).includes(v);
const isDiscountCat = (v: unknown): v is RpgDiscountCategory => typeof v === 'string' && (DISCOUNT_CATEGORIES as readonly string[]).includes(v);

export function sanitizeItemDef(raw: unknown): RpgItemDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  if (typeof r.id !== 'string' || !ITEM_ID_RE.test(r.id)) return null;
  if (!(RPG_ITEM_TYPES as readonly string[]).includes(r.type)) return null;
  const name = text(r.name, 20);
  if (!name) return null;
  const type = r.type as RpgItemType;
  const gear = isGearType(type);
  const statsRaw = r.stats && typeof r.stats === 'object' ? r.stats : {};
  const stats = { ...EMPTY_ALLOC };
  if (gear) for (const k of RPG_STAT_KEYS) stats[k] = clampInt(statsRaw[k], -999, 9999, 0);
  let spd = 0;
  if (gear && r.spd !== undefined && r.spd !== null && r.spd !== '') {
    spd = clampInt(r.spd, -999, 999, 0);
  }
  let spell: RpgSpellSpec | null = null;
  if (type === 'tome') {
    spell = sanitizeSpellSpec(r.spell);
    if (!spell) return null;
  }
  let effect: RpgConsumableEffect | null = null;
  if (type === 'consumable') {
    effect = sanitizeConsumableEffect(r.effect);
    if (!effect) return null;
  }
  const out: RpgItemDef = {
    id: r.id,
    name,
    type,
    desc: text(r.desc, 100),
    color: typeof r.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.color) ? r.color : DEFAULT_COLOR,
    stats,
    min_rank: isRank(r.min_rank) ? r.min_rank : 'none',
    is_active: typeof r.is_active === 'boolean' ? r.is_active : true,
  };
  if (spd !== 0) out.spd = spd;
  if (isDiscountCat(r.discount_cat)) out.discount_cat = r.discount_cat;
  if (spell) out.spell = spell;
  if (effect) out.effect = effect;
  if (r.legendary === true) out.legendary = true;
  return out;
}

/** メンバーのロールからランクを決める。評価落ち・違反者ロールがあれば「なし」 */
export function rankOf(memberRoleIds: string[], kinds: RoleKinds): RpgRank {
  if (memberRoleIds.some((id) => kinds.downgradeIds.has(id) || kinds.violatorIds.has(id))) return 'none';
  if (memberRoleIds.some((id) => kinds.mainIds.has(id))) return 'main';
  if (memberRoleIds.some((id) => kinds.subIds.has(id))) return 'sub';
  if (memberRoleIds.some((id) => kinds.newIds.has(id))) return 'new';
  return 'none';
}

export const rankAtLeast = (have: RpgRank, need: RpgRank) => RPG_RANKS.indexOf(have) >= RPG_RANKS.indexOf(need);

/** 装備している品物の基礎上乗せの合計（武器・防具・魔装具） */
export function gearBonus(items: (RpgItemDef | null | undefined)[]): RpgAlloc {
  const out = { ...EMPTY_ALLOC };
  for (const it of items) {
    if (!it || !isGearType(it.type)) continue;
    for (const k of RPG_STAT_KEYS) out[k] += it.stats[k];
  }
  return out;
}

/** 装備している品物の素早さ基礎上乗せの合計 */
export function gearSpdBonus(items: (RpgItemDef | null | undefined)[]): number {
  let spd = 0;
  for (const it of items) {
    if (!it || !isGearType(it.type)) continue;
    spd += it.spd ?? 0;
  }
  return spd;
}

export interface RpgRewardSpec {
  items: { item_id: string; qty: number }[];
  currency: number;
}

/** イベント報酬の内容を検査する。知らない品物・おかしな数があれば null */
export function sanitizeRewardSpec(raw: unknown, knownIds: Set<string>): RpgRewardSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  const list = Array.isArray(r.items) ? r.items : [];
  const merged = new Map<string, number>();
  for (const it of list) {
    if (!it || typeof it !== 'object') return null;
    const id = it.item_id;
    const qty = it.qty;
    if (typeof id !== 'string' || !knownIds.has(id)) return null;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 99) return null;
    merged.set(id, Math.min(99, (merged.get(id) ?? 0) + qty));
  }
  if (merged.size > 10) return null;
  const currency = r.currency ?? 0;
  if (typeof currency !== 'number' || !Number.isInteger(currency) || currency < 0 || currency > MAX_RPG_REWARD) return null;
  if (merged.size === 0 && currency === 0) return null;
  return { items: Array.from(merged, ([item_id, qty]) => ({ item_id, qty })), currency };
}
