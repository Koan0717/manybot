/**
 * ELYSIA RPG（/member/[guild_id]/rpg）の設定・セーブデータの共通定義。
 * ブラウザ（ゲーム本体・ダッシュボード）とサーバー（API）の両方から使うので、DB には触れない。
 */
import type { RpgAlloc } from './stats';
import { MAX_CHALLENGE } from './difficulty';
import { sanitizeFactionRoles, type RpgFaction } from './factions';

export type RpgDifficulty = 'easy' | 'normal' | 'hard';

/** 報酬（鯖内通貨）が出る節目。ゲーム内でこのフラグが立ったら 1人1回だけ受け取れる */
export const RPG_MILESTONES = [
  { key: 'exam_pass', label: '入学試験に合格', hint: '第1章 試験の迷宮のボスを倒す' },
  { key: 'forest_clear', label: '星詠みの森を踏破', hint: '第2章 課外活動のボスを倒す' },
  { key: 'tower_clear', label: '時計塔の封印を守る', hint: '最終章 学院祭のボスを倒す（エンディング）' },
  { key: 'bonds_max', label: '仲間との絆を極める', hint: '3人の仲間すべてと絆レベル3になる' },
] as const;
export type RpgMilestone = (typeof RPG_MILESTONES)[number]['key'];
export const isRpgMilestone = (v: unknown): v is RpgMilestone => RPG_MILESTONES.some((m) => m.key === v);

export const DEFAULT_RPG_INTRO = [
  '此処は、選ばれし者が集う秘密の学院。',
  'ELYSIAは、魔術と知識、そして人と人との繋がりを重んじる特別な学院です。',
  '学院に集う者たちは、それぞれ異なる個性や才能を持ち、交流を通じて互いを知り、新たな可能性を見出していきます。',
  '入学試験を経て学院の一員となり、仲間との交流、課外活動、催し、さまざまな施設での体験を通じて、自らの居場所と実力を築いていきます。',
  'ここでは、ただ所属するだけではなく、誰かと出会い、関係を深め、学院の歴史を共に紡いでいくことが大切です。',
  '知識を求める者も、交流を求める者も。己の才能を磨く者も、まだ見ぬ自分を探す者も。',
  'ELYSIAは、すべての可能性を受け入れる場所。',
  'さあ、扉を開きましょう。その先に待つのは、あなたがまだ知らない世界。',
].join('\n');

export interface LegendaryRecipeOverride {
  enabled: boolean;
  cost_currency: number;
  materials: { item_id: string; qty: number }[];
  condition_note?: string;
  required_item_id?: string | null;
}

export interface RpgSettings {
  is_enabled: boolean;
  /** タイトル画面の大きい文字 */
  title: string;
  /** タイトル画面の小さい文字 */
  subtitle: string;
  /** 「はじめから」のあとに流れる導入文（改行ごとに1画面） */
  intro_text: string;
  /** 学院長の名前（ストーリーに出てくる） */
  headmaster_name: string;
  difficulty: RpgDifficulty;
  /** 経験値・ゲーム内ゴールド・敵の強さの倍率（%） */
  exp_rate: number;
  gold_rate: number;
  enemy_rate: number;
  /** 節目ごとの鯖内通貨の報酬（0 なら出さない） */
  rewards: Record<RpgMilestone, number>;
  /** プレイヤーが自分でデータを消して最初からやり直せるか */
  allow_restart: boolean;
  /** メンバーが自分のキャラ（見た目・画像）を変えられる */
  allow_custom_avatar: boolean;
  /** 評価落ちロール所持者には RPG を非表示・利用不可にする */
  hide_rpg_for_downgraded: boolean;
  /** レイド告知を送る Discord チャンネルID（未設定なら null） */
  raid_notify_channel_id: string | null;
  /** VC レベルが1上がるごとにもらえる能力ポイント */
  points_per_level: number;
  /** 戦闘で素材を受け取れる1日の回数（0 で落とさない） */
  drop_daily_limit: number;
  /** 同じ採集ポイントで次に採れるまでの分 */
  gather_cooldown_min: number;
  /** 闘技場: 同じ相手に1日に挑める回数 */
  pvp_daily_per_opponent: number;
  /** 無限迷宮に1日に挑める回数（0〜50、0 で無制限） */
  labyrinth_daily_limit: number;
  /** 討伐戦レイド クリア目標の合計討伐回数（1〜10000） */
  raid_target_defeats: number;
  /** エンドコンテンツの公開ON/OFF */
  endgame_labyrinth_enabled: boolean;
  endgame_guild_enabled: boolean;
  endgame_forge_enabled: boolean;
  /** 伝説武具ごとの表示ON/OFF・必要通貨・素材・条件設定 */
  legendary_overrides: Record<string, LegendaryRecipeOverride>;
  /** 派閥: ロールID → 派閥 */
  faction_roles: Record<string, RpgFaction>;
  /** 市場の手数料（%） */
  market_fee_pct: number;
  /** 市場の出品の期限（日） */
  market_days: number;
  /** 振り分けを減らして振り直すときの値段（鯖内通貨） */
  realloc_cost: number;
  /** 1ポイントあたりの上がり幅 */
  stat_gain: RpgAlloc;
  /** VCランク（レベル）とRPGランク（レベル）を同期する（優先度は高い方） */
  sync_vc_rpg_level: boolean;
  /** VC経験値を獲得した際にRPG経験値も付与するか */
  vc_exp_to_rpg_enabled: boolean;
  /** VC経験値に対するRPG経験値の付与率（%） */
  vc_exp_to_rpg_pct: number;
}

export const DEFAULT_RPG_SETTINGS: RpgSettings = {
  is_enabled: false,
  title: 'ELYSIA',
  subtitle: 'エリシア魔法学院',
  intro_text: DEFAULT_RPG_INTRO,
  headmaster_name: 'アルフェリア',
  difficulty: 'normal',
  exp_rate: 100,
  gold_rate: 100,
  enemy_rate: 100,
  rewards: { exam_pass: 500, forest_clear: 1000, tower_clear: 3000, bonds_max: 1000 },
  allow_restart: true,
  allow_custom_avatar: true,
  hide_rpg_for_downgraded: true,
  raid_notify_channel_id: null,
  points_per_level: 3,
  drop_daily_limit: 30,
  gather_cooldown_min: 60,
  pvp_daily_per_opponent: 3,
  labyrinth_daily_limit: 3,
  raid_target_defeats: 100,
  endgame_labyrinth_enabled: true,
  endgame_guild_enabled: true,
  endgame_forge_enabled: true,
  legendary_overrides: {},
  faction_roles: {},
  market_fee_pct: 5,
  market_days: 7,
  realloc_cost: 1000,
  stat_gain: { hp: 5, atk: 1, mag: 1, def: 1 },
  sync_vc_rpg_level: false,
  vc_exp_to_rpg_enabled: false,
  vc_exp_to_rpg_pct: 100,
};

export const MAX_RPG_REWARD = 1_000_000;

const str = (v: unknown, fallback: string, max: number) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return (s || fallback).slice(0, max);
};
const int = (v: unknown, fallback: number, min: number, max: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const OVERRIDE_KEY_RE = /^[a-z0-9_]{1,40}$/;

function sanitizeLegendaryOverrides(raw: unknown): Record<string, LegendaryRecipeOverride> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, LegendaryRecipeOverride> = {};
  for (const [key, val] of Object.entries(raw as Record<string, any>).slice(0, 30)) {
    if (!OVERRIDE_KEY_RE.test(key) || !val || typeof val !== 'object' || Array.isArray(val)) continue;
    const mats: { item_id: string; qty: number }[] = [];
    if (Array.isArray(val.materials)) {
      for (const m of val.materials.slice(0, 8)) {
        if (!m || typeof m !== 'object') continue;
        const itemId = typeof m.item_id === 'string' ? m.item_id.trim() : '';
        if (!OVERRIDE_KEY_RE.test(itemId)) continue;
        mats.push({ item_id: itemId, qty: int(m.qty, 1, 1, 99) });
      }
    }
    const reqRaw = typeof val.required_item_id === 'string' ? val.required_item_id.trim() : '';
    const noteRaw = typeof val.condition_note === 'string' ? val.condition_note.trim().slice(0, 80) : '';
    out[key] = {
      enabled: typeof val.enabled === 'boolean' ? val.enabled : true,
      cost_currency: int(val.cost_currency, 0, 0, MAX_RPG_REWARD),
      materials: mats,
      ...(noteRaw ? { condition_note: noteRaw } : {}),
      required_item_id: OVERRIDE_KEY_RE.test(reqRaw) ? reqRaw : null,
    };
  }
  return out;
}

/** DB・リクエストの値を RpgSettings にそろえる（足りない値は既定値） */
export function normalizeRpgSettings(raw: any): RpgSettings {
  const d = DEFAULT_RPG_SETTINGS;
  const r = raw && typeof raw === 'object' ? raw : {};
  const gainRaw = r.stat_gain && typeof r.stat_gain === 'object' ? r.stat_gain : {};
  const rewardsRaw = r.rewards && typeof r.rewards === 'object' ? r.rewards : {};
  const rewards = {} as Record<RpgMilestone, number>;
  for (const m of RPG_MILESTONES) rewards[m.key] = int(rewardsRaw[m.key], d.rewards[m.key], 0, MAX_RPG_REWARD);
  return {
    is_enabled: typeof r.is_enabled === 'boolean' ? r.is_enabled : d.is_enabled,
    title: str(r.title, d.title, 40),
    subtitle: str(r.subtitle, d.subtitle, 60),
    intro_text: str(r.intro_text, d.intro_text, 3000),
    headmaster_name: str(r.headmaster_name, d.headmaster_name, 20),
    difficulty: r.difficulty === 'easy' || r.difficulty === 'hard' ? r.difficulty : 'normal',
    exp_rate: int(r.exp_rate, d.exp_rate, 10, 1000),
    gold_rate: int(r.gold_rate, d.gold_rate, 10, 1000),
    enemy_rate: int(r.enemy_rate, d.enemy_rate, 30, 300),
    rewards,
    allow_restart: typeof r.allow_restart === 'boolean' ? r.allow_restart : d.allow_restart,
    allow_custom_avatar: typeof r.allow_custom_avatar === 'boolean' ? r.allow_custom_avatar : d.allow_custom_avatar,
    hide_rpg_for_downgraded: typeof r.hide_rpg_for_downgraded === 'boolean' ? r.hide_rpg_for_downgraded : d.hide_rpg_for_downgraded,
    raid_notify_channel_id:
      typeof r.raid_notify_channel_id === 'string' && /^\d{17,20}$/.test(r.raid_notify_channel_id.trim())
        ? r.raid_notify_channel_id.trim()
        : null,
    points_per_level: int(r.points_per_level, d.points_per_level, 0, 20),
    drop_daily_limit: int(r.drop_daily_limit, d.drop_daily_limit, 0, 200),
    gather_cooldown_min: int(r.gather_cooldown_min, d.gather_cooldown_min, 5, 1440),
    pvp_daily_per_opponent: int(r.pvp_daily_per_opponent, d.pvp_daily_per_opponent, 1, 20),
    labyrinth_daily_limit: int(r.labyrinth_daily_limit, d.labyrinth_daily_limit, 0, 50),
    raid_target_defeats: int(r.raid_target_defeats, d.raid_target_defeats, 1, 10000),
    endgame_labyrinth_enabled: typeof r.endgame_labyrinth_enabled === 'boolean' ? r.endgame_labyrinth_enabled : d.endgame_labyrinth_enabled,
    endgame_guild_enabled: typeof r.endgame_guild_enabled === 'boolean' ? r.endgame_guild_enabled : d.endgame_guild_enabled,
    endgame_forge_enabled: typeof r.endgame_forge_enabled === 'boolean' ? r.endgame_forge_enabled : d.endgame_forge_enabled,
    legendary_overrides: sanitizeLegendaryOverrides(r.legendary_overrides),
    faction_roles: sanitizeFactionRoles(r.faction_roles),
    market_fee_pct: int(r.market_fee_pct, d.market_fee_pct, 0, 50),
    market_days: int(r.market_days, d.market_days, 1, 30),
    realloc_cost: int(r.realloc_cost, d.realloc_cost, 0, MAX_RPG_REWARD),
    stat_gain: {
      hp: int(gainRaw.hp, d.stat_gain.hp, 1, 50),
      atk: int(gainRaw.atk, d.stat_gain.atk, 1, 10),
      mag: int(gainRaw.mag, d.stat_gain.mag, 1, 10),
      def: int(gainRaw.def, d.stat_gain.def, 1, 10),
    },
    sync_vc_rpg_level: typeof r.sync_vc_rpg_level === 'boolean' ? r.sync_vc_rpg_level : d.sync_vc_rpg_level,
    vc_exp_to_rpg_enabled: typeof r.vc_exp_to_rpg_enabled === 'boolean' ? r.vc_exp_to_rpg_enabled : d.vc_exp_to_rpg_enabled,
    vc_exp_to_rpg_pct: int(r.vc_exp_to_rpg_pct, d.vc_exp_to_rpg_pct, 1, 1000),
  };
}

// ───────────────────────── セーブデータ ─────────────────────────

export const SELECTABLE_RPG_ATTRS = [
  'light',
  'fire',
  'ice',
  'thunder',
  'wind',
  'earth',
  'dark',
  'colorless',
  'fairy',
] as const;
/** 互換維持のため旧セーブの 'water' も許容する */
export const RPG_ATTRS = [...SELECTABLE_RPG_ATTRS, 'water'] as const;
export type RpgAttr = (typeof RPG_ATTRS)[number];
export const RPG_FRIENDS = ['rio', 'mina', 'seira'] as const;
export type RpgFriend = (typeof RPG_FRIENDS)[number];

export interface RpgSave {
  v: 1;
  name: string;
  attr: RpgAttr;
  lv: number;
  exp: number;
  hp: number;
  mp: number;
  gold: number;
  items: Record<string, number>;
  weapon: string;
  armor: string;
  /** 図書館などで覚えた追加の魔法 */
  extra_spells: string[];
  map: string;
  x: number;
  y: number;
  dir: 0 | 1 | 2 | 3;
  /** 0: 入学前 / 1: 入学後 / 2: 学院祭 / 3: エンディング後 */
  chapter: number;
  flags: string[];
  bonds: Record<RpgFriend, number>;
  play_seconds: number;
  /** ストーリーの挑戦度（楽勝が続くと上がる）と、楽勝の連続回数 */
  challenge: number;
  streak: number;
}

export const MAX_RPG_LEVEL = 200;

/** ブラウザから送られたセーブデータを検査して整える（明らかにおかしい値は丸める） */
export function sanitizeRpgSave(raw: any): RpgSave | null {
  if (!raw || typeof raw !== 'object') return null;
  const attr = RPG_ATTRS.includes(raw.attr) ? (raw.attr as RpgAttr) : null;
  if (!attr) return null;
  const items: Record<string, number> = {};
  if (raw.items && typeof raw.items === 'object') {
    for (const [k, v] of Object.entries(raw.items).slice(0, 40)) {
      if (/^[a-z_0-9]{1,30}$/.test(k)) {
        const n = int(v, 0, 0, 99);
        if (n > 0) items[k] = n;
      }
    }
  }
  const ident = (v: unknown, fb: string) => (typeof v === 'string' && /^[a-z_0-9]{1,30}$/.test(v) ? v : fb);
  const list = (v: unknown, max: number) =>
    Array.from(new Set((Array.isArray(v) ? v : []).filter((s) => typeof s === 'string' && /^[a-z_0-9]{1,40}$/.test(s)))).slice(0, max) as string[];
  const bondsRaw = raw.bonds && typeof raw.bonds === 'object' ? raw.bonds : {};
  const bonds = {} as Record<RpgFriend, number>;
  for (const f of RPG_FRIENDS) bonds[f] = int(bondsRaw[f], 0, 0, 3);
  return {
    v: 1,
    name: str(raw.name, '新入生', 12),
    attr,
    lv: int(raw.lv, 1, 1, MAX_RPG_LEVEL),
    exp: int(raw.exp, 0, 0, 99_999_999),
    hp: int(raw.hp, 1, 0, 99_999),
    mp: int(raw.mp, 0, 0, 99_999),
    gold: int(raw.gold, 0, 0, 9_999_999),
    items,
    weapon: ident(raw.weapon, 'wand_novice'),
    armor: ident(raw.armor, 'uniform'),
    extra_spells: list(raw.extra_spells, 20),
    map: ident(raw.map, 'gate'),
    x: int(raw.x, 0, 0, 200),
    y: int(raw.y, 0, 0, 200),
    dir: int(raw.dir, 0, 0, 3) as 0 | 1 | 2 | 3,
    chapter: int(raw.chapter, 0, 0, 3),
    flags: list(raw.flags, 200),
    bonds,
    play_seconds: int(raw.play_seconds, 0, 0, 100_000_000),
    challenge: int(raw.challenge, 0, 0, MAX_CHALLENGE),
    streak: int(raw.streak, 0, -10, 10),
  };
}

/** セーブデータの上で、その節目を達成しているか */
export function hasReachedMilestone(save: RpgSave, m: RpgMilestone): boolean {
  if (m === 'bonds_max') return RPG_FRIENDS.every((f) => save.bonds[f] >= 3);
  return save.flags.includes(m);
}

export const CHAPTER_LABELS = ['入学試験', '第1章 学院生活', '第2章 学院祭', 'エピローグ'];

// ───────────────────────── キャラクターの見た目 ─────────────────────────

export const RPG_HAIR_STYLES = ['short', 'long', 'spiky', 'bun', 'bald'] as const;
export type RpgHairStyle = (typeof RPG_HAIR_STYLES)[number];

/** ドット絵を自動で作るときの見た目 */
export interface RpgLook {
  hair: string;
  style: RpgHairStyle;
  robe: string;
  trim?: string;
  skin?: string;
  eye?: string;
  hat?: string;
  beard?: string;
  glasses?: boolean;
}

/**
 * プレイヤー・NPC の見た目の上書き。
 * - look: 自動のドット絵の見た目
 * - sprite: 歩くキャラの画像（data URL）。sheet = 横3×縦4のキャラチップ（下・左・右・上）/ single = 1枚絵
 * - portrait: 会話の顔画像（data URL）
 * - name: 名前（NPC のみ）
 */
export interface RpgCharacter {
  look?: RpgLook | null;
  sprite?: string | null;
  sprite_layout?: 'sheet' | 'single';
  portrait?: string | null;
  name?: string | null;
}

/** 画像1枚の上限（data URL の文字数。だいたい 300KB） */
export const RPG_IMAGE_MAX_CHARS = 400_000;

/** ダッシュボードで変えられる NPC（キーは maps.ts の LOOKS） */
export const RPG_NPC_CHARACTERS: { key: string; label: string; name?: string }[] = [
  { key: 'examiner', label: '試験官', name: '試験官グラウス' },
  { key: 'headmaster', label: '学院長' },
  { key: 'librarian', label: '司書', name: '司書ヘルミナ' },
  { key: 'instructor', label: '教官', name: '教官ドルガン' },
  { key: 'shopkeeper', label: '購買の店員' },
  { key: 'roommate', label: 'ルームメイト', name: 'ルームメイトのカイ' },
  { key: 'rio', label: '仲間: リオ', name: 'リオ' },
  { key: 'mina', label: '仲間: ミナ', name: 'ミナ' },
  { key: 'seira', label: '仲間: セイラ', name: 'セイラ' },
  { key: 'student_a', label: '生徒A' },
  { key: 'student_b', label: '生徒B' },
  { key: 'student_c', label: '生徒C' },
  { key: 'student_d', label: '生徒D（門番）' },
  { key: 'applicant', label: '受験生', name: '受験生' },
  { key: 'vendor', label: '屋台の先輩', name: '屋台の先輩' },
  { key: 'vendor2', label: '屋台の先輩2', name: '屋台の先輩' },
  { key: 'arena_clerk', label: '闘技場の受付', name: '闘技場の受付' },
  { key: 'musician', label: '楽士' },
  { key: 'guild_clerk', label: 'ギルドの受付', name: 'ギルド受付リナ' },
  { key: 'forge_master', label: '精錬所の鍛冶師', name: '鍛冶師ガルド' },
  { key: 'labyrinth_keeper', label: '迷宮の門番', name: '迷宮の門番' },
];

const COLOR_RE = /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/;
const IMAGE_RE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/;

const color = (v: unknown) => (typeof v === 'string' && COLOR_RE.test(v) ? v : undefined);

export function isRpgImage(v: unknown): v is string {
  return typeof v === 'string' && v.length <= RPG_IMAGE_MAX_CHARS && IMAGE_RE.test(v);
}

export function sanitizeRpgLook(raw: any): RpgLook | null {
  if (!raw || typeof raw !== 'object') return null;
  const hair = color(raw.hair);
  const robe = color(raw.robe);
  if (!hair || !robe) return null;
  const look: RpgLook = { hair, robe, style: (RPG_HAIR_STYLES as readonly string[]).includes(raw.style) ? raw.style : 'short' };
  for (const k of ['trim', 'skin', 'eye', 'hat', 'beard'] as const) {
    const c = color(raw[k]);
    if (c) look[k] = c;
  }
  if (raw.glasses === true) look.glasses = true;
  return look;
}

/** 送られてきたキャラの上書きを検証する。中身が空なら null */
export function sanitizeRpgCharacter(raw: any, opts: { allowName?: boolean } = {}): RpgCharacter | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: RpgCharacter = {};
  const look = sanitizeRpgLook(raw.look);
  if (look) out.look = look;
  if (isRpgImage(raw.sprite)) {
    out.sprite = raw.sprite;
    out.sprite_layout = raw.sprite_layout === 'single' ? 'single' : 'sheet';
  }
  if (isRpgImage(raw.portrait)) out.portrait = raw.portrait;
  if (opts.allowName && typeof raw.name === 'string') {
    const name = raw.name
      .replace(/[\u0000-\u001f]/g, '')
      .trim()
      .slice(0, 20);
    if (name) out.name = name;
  }
  return Object.keys(out).length ? out : null;
}
