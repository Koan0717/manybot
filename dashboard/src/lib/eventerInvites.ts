import type { Pool } from 'pg';
import type { RoleKinds } from '@/lib/memberRoles';
import { isValidDateStr } from '@/lib/events';

export interface WeeklyRewardTier {
  rank: number;
  amount: number;
}

export interface EventerInviteSettings {
  male_base_points: number;
  female_base_points: number;
  other_base_points: number;
  /** 仮免（仮メン・準メンなど本免/評価落ち以外の在籍ロール）倍率 */
  provisional_multiplier: number;
  /** 本免（本メンバー）倍率 */
  main_multiplier: number;
  /** 評価落ち倍率 */
  downgrade_multiplier: number;
  event_start_date: string | null;
  event_end_date: string | null;
  /** 週間ランキング上位入賞者へのサーバー内通貨報酬 */
  weekly_rewards: WeeklyRewardTier[];
  /** 1ヶ月間の総合優勝者への特別賞品（説明文） */
  overall_prize: string;
  /** 総合優勝者への通貨ボーナス（任意） */
  overall_bonus_amount: number;
  /** アクティビティの「イベント開催日程」タブを一般メンバー（評価落ち以外）に公開するか */
  public_schedule_enabled: boolean;
}

export const DEFAULT_EVENTER_INVITE_SETTINGS: EventerInviteSettings = {
  male_base_points: 10,
  female_base_points: 20,
  other_base_points: 0,
  provisional_multiplier: 1,
  main_multiplier: 2,
  downgrade_multiplier: 0.5,
  event_start_date: null,
  event_end_date: null,
  weekly_rewards: [
    { rank: 1, amount: 0 },
    { rank: 2, amount: 0 },
    { rank: 3, amount: 0 },
  ],
  overall_prize: '',
  overall_bonus_amount: 0,
  public_schedule_enabled: false,
};

export const EVENTER_INVITE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS eventer_invite_settings (
    guild_id BIGINT PRIMARY KEY,
    male_base_points DOUBLE PRECISION NOT NULL DEFAULT 10,
    female_base_points DOUBLE PRECISION NOT NULL DEFAULT 20,
    other_base_points DOUBLE PRECISION NOT NULL DEFAULT 0,
    provisional_multiplier DOUBLE PRECISION NOT NULL DEFAULT 1,
    main_multiplier DOUBLE PRECISION NOT NULL DEFAULT 2,
    downgrade_multiplier DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    event_start_date TEXT,
    event_end_date TEXT,
    weekly_rewards JSONB NOT NULL DEFAULT '[{"rank":1,"amount":0},{"rank":2,"amount":0},{"rank":3,"amount":0}]',
    overall_prize TEXT NOT NULL DEFAULT '',
    overall_bonus_amount INT NOT NULL DEFAULT 0,
    public_schedule_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE eventer_invite_settings ADD COLUMN IF NOT EXISTS public_schedule_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
  `CREATE TABLE IF NOT EXISTS eventer_invite_payouts (
    guild_id BIGINT NOT NULL,
    period_key TEXT NOT NULL,
    user_id BIGINT NOT NULL,
    rank INT NOT NULL,
    points DOUBLE PRECISION NOT NULL,
    amount INT NOT NULL,
    paid_by TEXT,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (guild_id, period_key, user_id)
  )`,
];

const ensuredPools = new WeakSet<Pool>();

export async function ensureEventerInviteSchema(pool: Pool) {
  if (ensuredPools.has(pool)) return;
  for (const sql of EVENTER_INVITE_SCHEMA) {
    await pool.query(sql);
  }
  ensuredPools.add(pool);
}

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);

export function normalizeEventerInviteSettings(row: any | null | undefined): EventerInviteSettings {
  if (!row) return { ...DEFAULT_EVENTER_INVITE_SETTINGS, weekly_rewards: DEFAULT_EVENTER_INVITE_SETTINGS.weekly_rewards.map((r) => ({ ...r })) };
  const rawRewards = Array.isArray(row.weekly_rewards) ? row.weekly_rewards : DEFAULT_EVENTER_INVITE_SETTINGS.weekly_rewards;
  const weekly_rewards: WeeklyRewardTier[] = rawRewards
    .map((r: any) => ({ rank: Math.trunc(Number(r?.rank) || 0), amount: Math.max(0, Math.trunc(Number(r?.amount) || 0)) }))
    .filter((r: WeeklyRewardTier) => r.rank >= 1 && r.rank <= 50)
    .sort((a: WeeklyRewardTier, b: WeeklyRewardTier) => a.rank - b.rank);

  return {
    male_base_points: Number.isFinite(Number(row.male_base_points)) ? Number(row.male_base_points) : 10,
    female_base_points: Number.isFinite(Number(row.female_base_points)) ? Number(row.female_base_points) : 20,
    other_base_points: Number.isFinite(Number(row.other_base_points)) ? Number(row.other_base_points) : 0,
    provisional_multiplier: Number.isFinite(Number(row.provisional_multiplier)) ? Number(row.provisional_multiplier) : 1,
    main_multiplier: Number.isFinite(Number(row.main_multiplier)) ? Number(row.main_multiplier) : 2,
    downgrade_multiplier: Number.isFinite(Number(row.downgrade_multiplier)) ? Number(row.downgrade_multiplier) : 0.5,
    event_start_date: typeof row.event_start_date === 'string' && isValidDateStr(row.event_start_date) ? row.event_start_date : null,
    event_end_date: typeof row.event_end_date === 'string' && isValidDateStr(row.event_end_date) ? row.event_end_date : null,
    weekly_rewards: weekly_rewards.length ? weekly_rewards : DEFAULT_EVENTER_INVITE_SETTINGS.weekly_rewards.map((r) => ({ ...r })),
    overall_prize: typeof row.overall_prize === 'string' ? row.overall_prize : '',
    overall_bonus_amount: Math.max(0, Math.trunc(Number(row.overall_bonus_amount) || 0)),
    public_schedule_enabled: row.public_schedule_enabled === true,
  };
}

export async function loadEventerInviteSettings(pool: Pool, guildId: string): Promise<EventerInviteSettings> {
  await ensureEventerInviteSchema(pool);
  const res = await pool.query('SELECT * FROM eventer_invite_settings WHERE guild_id = $1::bigint', [guildId]);
  return normalizeEventerInviteSettings(res.rows[0]);
}

export function parseEventerInviteSettings(body: any): { value?: EventerInviteSettings; error?: string } {
  const male_base_points = num(body?.male_base_points);
  const female_base_points = num(body?.female_base_points);
  const other_base_points = num(body?.other_base_points ?? 0);
  const provisional_multiplier = num(body?.provisional_multiplier);
  const main_multiplier = num(body?.main_multiplier);
  const downgrade_multiplier = num(body?.downgrade_multiplier);
  const overall_bonus_amount = num(body?.overall_bonus_amount ?? 0);

  for (const [val, label] of [
    [male_base_points, '男性の基本ポイント'],
    [female_base_points, '女性の基本ポイント'],
    [other_base_points, 'その他の基本ポイント'],
  ] as const) {
    if (!Number.isFinite(val) || val < 0 || val > 100_000) {
      return { error: `${label}は 0〜100,000 の数値で入力してください` };
    }
  }

  for (const [val, label] of [
    [provisional_multiplier, '仮免の倍率'],
    [main_multiplier, '本免の倍率'],
    [downgrade_multiplier, '評価落ちの倍率'],
  ] as const) {
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      return { error: `${label}は 0〜100 の数値で入力してください` };
    }
  }

  const event_start_date = body?.event_start_date ? String(body.event_start_date).trim() : null;
  const event_end_date = body?.event_end_date ? String(body.event_end_date).trim() : null;
  if (event_start_date && !isValidDateStr(event_start_date)) {
    return { error: 'イベント開始日は YYYY-MM-DD 形式で入力してください' };
  }
  if (event_end_date && !isValidDateStr(event_end_date)) {
    return { error: 'イベント終了日は YYYY-MM-DD 形式で入力してください' };
  }
  if (event_start_date && event_end_date && event_start_date > event_end_date) {
    return { error: 'イベント終了日は開始日以降にしてください' };
  }

  const rawRewards = Array.isArray(body?.weekly_rewards) ? body.weekly_rewards : [];
  if (rawRewards.length > 20) {
    return { error: '週間ランキング報酬は20位まで設定できます' };
  }
  const weekly_rewards: WeeklyRewardTier[] = [];
  const seenRanks = new Set<number>();
  for (const item of rawRewards) {
    const rank = num(item?.rank);
    const amount = num(item?.amount ?? 0);
    if (!Number.isInteger(rank) || rank < 1 || rank > 50) {
      return { error: '順位は 1〜50 の整数で入力してください' };
    }
    if (!Number.isInteger(amount) || amount < 0 || amount > 100_000_000) {
      return { error: '週間ランキング報酬の金額は 0〜100,000,000 の整数で入力してください' };
    }
    if (seenRanks.has(rank)) {
      return { error: `週間ランキング報酬に同じ順位（${rank}位）が重複しています` };
    }
    seenRanks.add(rank);
    weekly_rewards.push({ rank, amount });
  }
  weekly_rewards.sort((a, b) => a.rank - b.rank);

  if (!Number.isInteger(overall_bonus_amount) || overall_bonus_amount < 0 || overall_bonus_amount > 100_000_000) {
    return { error: '総合優勝の通貨ボーナスは 0〜100,000,000 の整数で入力してください' };
  }

  const overall_prize = typeof body?.overall_prize === 'string' ? body.overall_prize.trim().slice(0, 500) : '';
  const public_schedule_enabled = body?.public_schedule_enabled === true;

  return {
    value: {
      male_base_points,
      female_base_points,
      other_base_points,
      provisional_multiplier,
      main_multiplier,
      downgrade_multiplier,
      event_start_date,
      event_end_date,
      weekly_rewards,
      overall_prize,
      overall_bonus_amount,
      public_schedule_enabled,
    },
  };
}

export type FinalRoleCategory = 'provisional' | 'main' | 'downgrade' | 'left';

export const FINAL_ROLE_LABELS: Record<FinalRoleCategory, string> = {
  provisional: '仮免',
  main: '本免',
  downgrade: '評価落ち',
  left: '脱退済み',
};

/** メンバーの現在ロールから、最終ロール区分を判定する（評価落ち > 本免 > 仮免） */
export function resolveFinalRoleCategory(memberRoles: string[] | null | undefined, kinds: RoleKinds | null): FinalRoleCategory {
  if (!memberRoles) return 'left';
  if (!kinds) return 'provisional';
  if (memberRoles.some((r) => kinds.downgradeIds.has(r))) return 'downgrade';
  if (memberRoles.some((r) => kinds.mainIds.has(r))) return 'main';
  return 'provisional';
}

export function getBasePoints(gender: string | null, settings: EventerInviteSettings): number {
  if (gender === 'male') return settings.male_base_points;
  if (gender === 'female') return settings.female_base_points;
  return settings.other_base_points;
}

export function getRoleMultiplier(roleCategory: FinalRoleCategory, settings: EventerInviteSettings): number {
  if (roleCategory === 'left') return 0;
  if (roleCategory === 'downgrade') return settings.downgrade_multiplier;
  if (roleCategory === 'main') return settings.main_multiplier;
  return settings.provisional_multiplier;
}

export function roundPoints(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface EventerInviteeDetail {
  invitee_id: string;
  inviter_id: string;
  status: string;
  gender: string | null;
  created_at: string;
  established_at: string | null;
  in_server: boolean;
  final_role: FinalRoleCategory;
  base_points: number;
  multiplier: number;
  final_points: number;
}

export interface EventerInviterRanking {
  rank: number;
  inviter_id: string;
  established_total: number;
  active_established: number;
  left_established: number;
  active_male: number;
  active_female: number;
  active_other: number;
  main_count: number;
  provisional_count: number;
  downgrade_count: number;
  base_points: number;
  final_points: number;
  points: number;
  invitees: EventerInviteeDetail[];
}

export interface EventerInviteTotals {
  established_total: number;
  active_established: number;
  left_established: number;
  active_male: number;
  active_female: number;
  active_other: number;
  base_points: number;
  final_points: number;
}

/**
 * 成立済みの招待記録を、現在のサーバー在籍状況と最終ロールで集計し、ランキング化する。
 * applyMultiplier = true: 総合ランキング（最終ロール倍率あり）
 * applyMultiplier = false: 週間ランキング（基本ポイントのみ）
 */
export function summarizeEventerInvites(
  rows: {
    invitee_id: string;
    inviter_id: string;
    status: string;
    gender: string | null;
    created_at: string;
    established_at?: string | null;
  }[],
  currentMemberRolesById: Map<string, string[]>,
  kinds: RoleKinds | null,
  settings: EventerInviteSettings,
  applyMultiplier: boolean,
  memberCheckAvailable: boolean
): { rankings: EventerInviterRanking[]; totals: EventerInviteTotals; details: EventerInviteeDetail[] } {
  const details: EventerInviteeDetail[] = [];
  const map = new Map<string, Omit<EventerInviterRanking, 'rank'>>();

  for (const r of rows) {
    const roles = memberCheckAvailable ? currentMemberRolesById.get(r.invitee_id) ?? null : [];
    const inServer = memberCheckAvailable ? roles !== null : true;
    const finalRole: FinalRoleCategory = inServer ? resolveFinalRoleCategory(roles, kinds) : 'left';
    const isEstablished = r.status === 'established';

    const rawBase = isEstablished && inServer ? getBasePoints(r.gender, settings) : 0;
    const multiplier = isEstablished && inServer ? getRoleMultiplier(finalRole, settings) : 0;
    const finalPts = roundPoints(rawBase * multiplier);
    const basePts = roundPoints(rawBase);

    const detail: EventerInviteeDetail = {
      invitee_id: r.invitee_id,
      inviter_id: r.inviter_id,
      status: r.status,
      gender: r.gender,
      created_at: String(r.created_at),
      established_at: r.established_at ? String(r.established_at) : null,
      in_server: inServer,
      final_role: finalRole,
      base_points: basePts,
      multiplier,
      final_points: finalPts,
    };
    details.push(detail);

    let entry = map.get(r.inviter_id);
    if (!entry) {
      entry = {
        inviter_id: r.inviter_id,
        established_total: 0,
        active_established: 0,
        left_established: 0,
        active_male: 0,
        active_female: 0,
        active_other: 0,
        main_count: 0,
        provisional_count: 0,
        downgrade_count: 0,
        base_points: 0,
        final_points: 0,
        points: 0,
        invitees: [],
      };
      map.set(r.inviter_id, entry);
    }
    entry.invitees.push(detail);

    if (isEstablished) {
      entry.established_total += 1;
      if (inServer) {
        entry.active_established += 1;
        if (r.gender === 'male') entry.active_male += 1;
        else if (r.gender === 'female') entry.active_female += 1;
        else entry.active_other += 1;

        if (finalRole === 'main') entry.main_count += 1;
        else if (finalRole === 'downgrade') entry.downgrade_count += 1;
        else entry.provisional_count += 1;

        entry.base_points = roundPoints(entry.base_points + basePts);
        entry.final_points = roundPoints(entry.final_points + finalPts);
      } else {
        entry.left_established += 1;
      }
    }
  }

  const list = Array.from(map.values()).map((e) => ({
    ...e,
    points: applyMultiplier ? e.final_points : e.base_points,
  }));

  list.sort(
    (a, b) =>
      b.points - a.points ||
      b.active_established - a.active_established ||
      b.active_female - a.active_female ||
      a.inviter_id.localeCompare(b.inviter_id)
  );

  // 同点は同じ順位にする（競技順位: 1, 1, 3...）
  let currentRank = 0;
  let prevPoints: number | null = null;
  const rankings: EventerInviterRanking[] = list.map((e, idx) => {
    if (prevPoints === null || e.points !== prevPoints) {
      currentRank = idx + 1;
      prevPoints = e.points;
    }
    return { rank: currentRank, ...e };
  });

  const totals = rankings.reduce<EventerInviteTotals>(
    (acc, r) => ({
      established_total: acc.established_total + r.established_total,
      active_established: acc.active_established + r.active_established,
      left_established: acc.left_established + r.left_established,
      active_male: acc.active_male + r.active_male,
      active_female: acc.active_female + r.active_female,
      active_other: acc.active_other + r.active_other,
      base_points: roundPoints(acc.base_points + r.base_points),
      final_points: roundPoints(acc.final_points + r.final_points),
    }),
    {
      established_total: 0,
      active_established: 0,
      left_established: 0,
      active_male: 0,
      active_female: 0,
      active_other: 0,
      base_points: 0,
      final_points: 0,
    }
  );

  return { rankings, totals, details };
}

/** 日本時間の現在の週（月曜〜日曜）を YYYY-MM-DD で返す */
export function getWeekRangeJst(anchorDateStr?: string): { from: string; to: string } {
  const nowJst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  let y = nowJst.getUTCFullYear();
  let m = nowJst.getUTCMonth();
  let d = nowJst.getUTCDate();
  if (anchorDateStr && isValidDateStr(anchorDateStr)) {
    const [sy, sm, sd] = anchorDateStr.split('-').map(Number);
    y = sy;
    m = sm - 1;
    d = sd;
  }
  const base = new Date(Date.UTC(y, m, d));
  const dow = base.getUTCDay(); // 0=Sun, 1=Mon, ...
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const mon = new Date(base.getTime() + diffToMon * 86400000);
  const sun = new Date(mon.getTime() + 6 * 86400000);
  const fmt = (dt: Date) => dt.toISOString().slice(0, 10);
  return { from: fmt(mon), to: fmt(sun) };
}
