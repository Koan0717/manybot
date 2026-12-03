/**
 * サーバー側に保存される品物（武器・防具・素材・称号）の定義と、ランク・装備の上乗せ・報酬の検査。
 * サーバーとブラウザの両方から使うので、DB や DOM は使わない。
 */
import type { RoleKinds } from '@/lib/memberRoles';
import { MAX_RPG_REWARD } from './shared';
import { EMPTY_ALLOC, RPG_STAT_KEYS, type RpgAlloc } from './stats';

export const RPG_ITEM_TYPES = ['weapon', 'armor', 'material', 'tome', 'title'] as const;
export type RpgItemType = (typeof RPG_ITEM_TYPES)[number];
export const RPG_ITEM_TYPE_LABELS: Record<RpgItemType, string> = { weapon: '武器', armor: '防具', material: '素材', tome: '魔導書', title: '称号' };

/** なし < 新人 < サブ < メイン */
export const RPG_RANKS = ['none', 'new', 'sub', 'main'] as const;
export type RpgRank = (typeof RPG_RANKS)[number];
export const RPG_RANK_LABELS: Record<RpgRank, string> = { none: 'なし', new: '新人', sub: 'サブ', main: 'メイン' };

export interface RpgItemDef {
  id: string;
  name: string;
  type: RpgItemType;
  desc: string;
  /** 一覧のアイコンの色 */
  color: string;
  /** 装備したときの上乗せ（素材・称号は 0） */
  stats: RpgAlloc;
  /** 装備できる最低ランク */
  min_rank: RpgRank;
  /** false = 運営が非表示にした（持っている人の分は残る） */
  is_active: boolean;
  /** 魔導書で覚える魔法（tome のときだけ） */
  spell?: RpgSpellSpec;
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

const tome = (id: string, name: string, desc: string, color: string, spell: RpgSpellSpec): RpgItemDef => ({
  id,
  name,
  type: 'tome',
  desc,
  color,
  stats: { ...EMPTY_ALLOC },
  min_rank: 'none',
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
  min_rank: RpgRank = 'none'
): RpgItemDef => ({ id, name, type, desc, color, stats: { ...EMPTY_ALLOC, ...stats }, min_rank, is_active: true });

/** 最初から入る品物（運営がダッシュボードで編集・追加できる） */
export const BASE_ITEM_DEFS: RpgItemDef[] = [
  def('oak_staff', '樫の杖', 'weapon', '樫の木を削った杖。魔力がなじみやすい。', '#b08850', { atk: 2, mag: 4 }),
  def('iron_sword', '鉄の剣', 'weapon', '学院の鍛冶場で打たれた剣。', '#a0a8b8', { atk: 6 }),
  def('crystal_wand', '水晶の杖', 'weapon', '魔力の結晶をはめた杖。サブ以上の生徒に許される。', '#8fd0ff', { atk: 2, mag: 9 }, 'sub'),
  def('leather_coat', '革のコート', 'armor', '丈夫な革のコート。', '#8a5a3a', { hp: 10, def: 4 }),
  def('mage_robe', '魔導のローブ', 'armor', '魔力を通す糸で織られたローブ。', '#6a4ac0', { def: 3, mag: 3 }),
  def('herb', '薬草', 'material', '森で摘める薬草。', '#5fd38a'),
  def('iron_ore', '鉄鉱石', 'material', '塔のふもとで掘れる鉱石。', '#7a7a88'),
  def('magic_crystal', '魔力の結晶', 'material', '魔力が固まった結晶。', '#c08cff'),
  def('oak_wood', '樫の木材', 'material', '杖づくりに使う木材。', '#a07040'),
  def('wolf_fang', '狼の牙', 'material', '森の狼が落とす鋭い牙。', '#e8e0d0'),
  def('wisp_dust', '精霊の粉', 'material', 'ウィスプが残すきらめく粉。', '#b8f0ff'),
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
  def('title_event', 'イベント入賞者', 'title', 'サーバーのイベントで活躍した証。', '#f0d060'),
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

const isRank = (v: unknown): v is RpgRank => typeof v === 'string' && (RPG_RANKS as readonly string[]).includes(v);

export function sanitizeItemDef(raw: unknown): RpgItemDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  if (typeof r.id !== 'string' || !ITEM_ID_RE.test(r.id)) return null;
  if (!(RPG_ITEM_TYPES as readonly string[]).includes(r.type)) return null;
  const name = text(r.name, 20);
  if (!name) return null;
  const type = r.type as RpgItemType;
  const gear = type === 'weapon' || type === 'armor';
  const statsRaw = r.stats && typeof r.stats === 'object' ? r.stats : {};
  const stats = { ...EMPTY_ALLOC };
  if (gear) for (const k of RPG_STAT_KEYS) stats[k] = clampInt(statsRaw[k], -999, 9999, 0);
  let spell: RpgSpellSpec | null = null;
  if (type === 'tome') {
    spell = sanitizeSpellSpec(r.spell);
    if (!spell) return null;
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
  if (spell) out.spell = spell;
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

/** 装備している品物の上乗せの合計（武器・防具だけ） */
export function gearBonus(items: (RpgItemDef | null | undefined)[]): RpgAlloc {
  const out = { ...EMPTY_ALLOC };
  for (const it of items) {
    if (!it || (it.type !== 'weapon' && it.type !== 'armor')) continue;
    for (const k of RPG_STAT_KEYS) out[k] += it.stats[k];
  }
  return out;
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
