/**
 * ELYSIA RPG（/member/[guild_id]/rpg）の設定・セーブデータの共通定義。
 * ブラウザ（ゲーム本体・ダッシュボード）とサーバー（API）の両方から使うので、DB には触れない。
 */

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
  /** 経験値・ゲーム内ゴールドの倍率（%） */
  exp_rate: number;
  gold_rate: number;
  /** 節目ごとの鯖内通貨の報酬（0 なら出さない） */
  rewards: Record<RpgMilestone, number>;
  /** プレイヤーが自分でデータを消して最初からやり直せるか */
  allow_restart: boolean;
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
  rewards: { exam_pass: 500, forest_clear: 1000, tower_clear: 3000, bonds_max: 1000 },
  allow_restart: true,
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

/** DB・リクエストの値を RpgSettings にそろえる（足りない値は既定値） */
export function normalizeRpgSettings(raw: any): RpgSettings {
  const d = DEFAULT_RPG_SETTINGS;
  const r = raw && typeof raw === 'object' ? raw : {};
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
    rewards,
    allow_restart: typeof r.allow_restart === 'boolean' ? r.allow_restart : d.allow_restart,
  };
}

// ───────────────────────── セーブデータ ─────────────────────────

export const RPG_ATTRS = ['fire', 'water', 'wind', 'light'] as const;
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
}

export const MAX_RPG_LEVEL = 50;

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
  };
}

/** セーブデータの上で、その節目を達成しているか */
export function hasReachedMilestone(save: RpgSave, m: RpgMilestone): boolean {
  if (m === 'bonds_max') return RPG_FRIENDS.every((f) => save.bonds[f] >= 3);
  return save.flags.includes(m);
}

export const CHAPTER_LABELS = ['入学試験', '第1章 学院生活', '第2章 学院祭', 'エピローグ'];
