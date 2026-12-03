/**
 * 招待と評価期間。招待された人が「招待してくれた人」を登録し、入界したら成立して招待した人の評価期間が延びる。
 * Bot 側は bot/cogs/referral（テーブルも同じ形で作る）。
 */

export type ReferralMode = 'approve' | 'select';
/** per_person: 1人成立ごとに / milestone: 成立人数が決めた人数に届いたら */
export type RewardMode = 'per_person' | 'milestone';
export interface Milestone { count: number; amount: number }

export interface ReferralSettings {
  enabled: boolean;
  /** approve: 本人が選んで招待した人が承認 / select: 本人が選ぶだけ */
  mode: ReferralMode;
  male_role_ids: string[];
  female_role_ids: string[];
  male_days: number;
  female_days: number;
  other_days: number;
  max_bonus_days: number;
  /** 招待した人へ通貨の報酬を出すか */
  reward_enabled: boolean;
  reward_mode: RewardMode;
  reward_per_person: number;
  reward_milestones: Milestone[];
}

export const DEFAULT_REFERRAL_SETTINGS: ReferralSettings = {
  enabled: true,
  mode: 'approve',
  male_role_ids: [],
  female_role_ids: [],
  male_days: 2,
  female_days: 3,
  other_days: 0,
  max_bonus_days: 30,
  reward_enabled: false,
  reward_mode: 'per_person',
  reward_per_person: 0,
  reward_milestones: [],
};

export const MAX_REWARD = 100_000_000;
export const MAX_MILESTONES = 20;

export const MAX_DAYS = 365;

export const REFERRAL_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS referral_settings (
    guild_id BIGINT PRIMARY KEY,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    mode TEXT NOT NULL DEFAULT 'approve',
    male_role_ids BIGINT[] NOT NULL DEFAULT '{}',
    female_role_ids BIGINT[] NOT NULL DEFAULT '{}',
    male_days INT NOT NULL DEFAULT 2,
    female_days INT NOT NULL DEFAULT 3,
    other_days INT NOT NULL DEFAULT 0,
    max_bonus_days INT NOT NULL DEFAULT 30
  )`,
  `CREATE TABLE IF NOT EXISTS referrals (
    guild_id BIGINT NOT NULL,
    invitee_id BIGINT NOT NULL,
    inviter_id BIGINT NOT NULL,
    status TEXT NOT NULL,
    gender TEXT,
    bonus_days INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    established_at TIMESTAMPTZ,
    PRIMARY KEY (guild_id, invitee_id)
  )`,
  'CREATE INDEX IF NOT EXISTS referrals_inviter_idx ON referrals (guild_id, inviter_id)',
  "ALTER TABLE referral_settings ADD COLUMN IF NOT EXISTS reward_enabled BOOLEAN NOT NULL DEFAULT FALSE",
  "ALTER TABLE referral_settings ADD COLUMN IF NOT EXISTS reward_mode TEXT NOT NULL DEFAULT 'per_person'",
  'ALTER TABLE referral_settings ADD COLUMN IF NOT EXISTS reward_per_person INT NOT NULL DEFAULT 0',
  "ALTER TABLE referral_settings ADD COLUMN IF NOT EXISTS reward_milestones JSONB NOT NULL DEFAULT '[]'",
  `CREATE TABLE IF NOT EXISTS referral_rewards (
    guild_id BIGINT NOT NULL,
    inviter_id BIGINT NOT NULL,
    kind TEXT NOT NULL,
    key BIGINT NOT NULL,
    amount INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (guild_id, inviter_id, kind, key)
  )`,
];

export const STATUS_LABELS: Record<string, string> = { pending: '承認待ち', approved: '入界待ち', established: '成立' };
export const GENDER_LABELS: Record<string, string> = { male: '男性', female: '女性', other: 'その他' };

const isId = (v: unknown) => /^\d{15,25}$/.test(String(v ?? ''));
/** 数として読む。空欄は数にしない（0 として保存しないため） */
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
const ids = (v: unknown) => Array.from(new Set((Array.isArray(v) ? v : []).map(String).filter(isId)));

/** 画面から送られた設定を整えて確かめる。おかしければ error を返す */
export function parseReferralSettings(body: any): { value?: ReferralSettings; error?: string } {
  if (body?.mode !== 'approve' && body?.mode !== 'select') return { error: '登録のしかたを選んでください' };
  const value: ReferralSettings = {
    enabled: body.enabled !== false,
    mode: body.mode,
    male_role_ids: ids(body.male_role_ids),
    female_role_ids: ids(body.female_role_ids),
    male_days: num(body.male_days),
    female_days: num(body.female_days),
    other_days: num(body.other_days),
    max_bonus_days: num(body.max_bonus_days),
    reward_enabled: body.reward_enabled === true,
    reward_mode: body.reward_mode === 'milestone' ? 'milestone' : 'per_person',
    reward_per_person: num(body.reward_per_person ?? 0),
    reward_milestones: (Array.isArray(body.reward_milestones) ? body.reward_milestones : []).map((m: any) => ({ count: num(m?.count), amount: num(m?.amount) })),
  };
  for (const [key, label] of [['male_days', '男性'], ['female_days', '女性'], ['other_days', 'その他'], ['max_bonus_days', '上限']] as const) {
    const n = value[key];
    if (!Number.isInteger(n) || n < 0 || n > MAX_DAYS) return { error: `${label}の日数は0〜${MAX_DAYS}の整数で入力してください` };
  }
  if (value.male_role_ids.some((id) => value.female_role_ids.includes(id))) {
    return { error: '同じロールを男性と女性の両方には選べません' };
  }
  const isAmount = (n: number) => Number.isInteger(n) && n >= 0 && n <= MAX_REWARD;
  if (!isAmount(value.reward_per_person)) return { error: `1人あたりの報酬は0〜${MAX_REWARD.toLocaleString()}の整数で入力してください` };
  if (value.reward_milestones.length > MAX_MILESTONES) return { error: `達成報酬は${MAX_MILESTONES}段階までです` };
  for (const m of value.reward_milestones) {
    if (!Number.isInteger(m.count) || m.count < 1 || m.count > 1000) return { error: '達成報酬の人数は1〜1000の整数で入力してください' };
    if (!isAmount(m.amount) || m.amount < 1) return { error: `達成報酬の金額は1〜${MAX_REWARD.toLocaleString()}の整数で入力してください` };
  }
  if (new Set(value.reward_milestones.map((m) => m.count)).size !== value.reward_milestones.length) {
    return { error: '達成報酬に同じ人数が2つあります' };
  }
  value.reward_milestones.sort((a, b) => a.count - b.count);
  if (value.reward_enabled) {
    if (value.reward_mode === 'per_person' && value.reward_per_person < 1) return { error: '1人あたりの報酬を入力してください' };
    if (value.reward_mode === 'milestone' && !value.reward_milestones.length) return { error: '達成報酬を1つ以上追加してください' };
  }
  return { value };
}

export interface ReferralRow {
  invitee_id: string;
  inviter_id: string;
  status: string;
  gender: string | null;
  bonus_days: number;
  created_at: string;
}

export interface InviterSummary {
  inviter_id: string;
  /** 成立した人数と、その性別ごとの内訳 */
  established: number;
  male: number;
  female: number;
  other: number;
  pending: number;
  approved: number;
  bonus_days: number;
  /** もらった報酬（通貨）の合計 */
  reward: number;
  /** 招待した人の一覧（新しい順） */
  invitees: ReferralRow[];
}

/** 招待を「招待した人」ごとにまとめる。成立の多い順（同じなら全体の人数、ID の順） */
export function summarizeInviters(rows: ReferralRow[], rewards: Record<string, number> = {}): InviterSummary[] {
  const map = new Map<string, InviterSummary>();
  for (const r of rows) {
    let s = map.get(r.inviter_id);
    if (!s) {
      s = { inviter_id: r.inviter_id, established: 0, male: 0, female: 0, other: 0, pending: 0, approved: 0, bonus_days: 0, reward: Number(rewards[r.inviter_id]) || 0, invitees: [] };
      map.set(r.inviter_id, s);
    }
    s.invitees.push(r);
    if (r.status === 'established') {
      s.established += 1;
      s.bonus_days += Number(r.bonus_days) || 0;
      if (r.gender === 'male') s.male += 1;
      else if (r.gender === 'female') s.female += 1;
      else s.other += 1;
    } else if (r.status === 'pending') s.pending += 1;
    else if (r.status === 'approved') s.approved += 1;
  }
  const list = Array.from(map.values());
  for (const s of list) s.invitees.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return list.sort((a, b) => b.established - a.established || b.invitees.length - a.invitees.length || a.inviter_id.localeCompare(b.inviter_id));
}
