/**
 * 招待と評価期間の API のテスト。DB は作り物にして、保存する値・パネル設置の依頼・取り消しで延ばした日数を戻すことを確かめる。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_REFERRAL_SETTINGS, parseReferralSettings, summarizeInviters } from '@/lib/referral';

const G = '555555555555555555';
const R1 = '100000000000000001';
const R2 = '100000000000000002';
const CH = '200000000000000001';

const db = vi.hoisted(() => ({ rewardRows: [] as any[], settings: null as any, referrals: [] as any[], periods: {} as Record<string, number>, requests: [] as any[][], queries: [] as string[], members: null as any[] | null }));

vi.mock('@/lib/discordApi', () => ({
  botRequest: async () => {
    if (!db.members) throw new Error('no token');
    return db.members;
  },
}));
vi.mock('@/lib/db', () => ({
  getPool: async () => ({
    query: async (sql: string, p: any[] = []) => {
      db.queries.push(sql);
      if (/^\s*(CREATE|ALTER)/.test(sql)) return { rows: [] };
      if (sql.includes('FROM referral_rewards')) return { rows: db.rewardRows };
      if (sql.includes('FROM referral_settings')) return { rows: db.settings ? [db.settings] : [] };
      if (/FROM referrals\s+WHERE guild_id/.test(sql) && sql.trim().startsWith('SELECT')) return { rows: db.referrals };
      if (sql.startsWith('INSERT INTO referral_settings')) {
        const [, enabled, mode, male_role_ids, female_role_ids, male_days, female_days, other_days, max_bonus_days,
          reward_enabled, reward_mode, reward_per_person, milestones] = p;
        db.settings = { enabled, mode, male_role_ids, female_role_ids, male_days, female_days, other_days, max_bonus_days,
          reward_enabled, reward_mode, reward_per_person, reward_milestones: JSON.parse(milestones) };
        return { rows: [] };
      }
      if (sql.startsWith('INSERT INTO panel_requests')) {
        db.requests.push(p);
        return { rows: [] };
      }
      if (sql.startsWith('DELETE FROM referrals')) {
        const row = db.referrals.find((r) => r.invitee_id === p[1]);
        db.referrals = db.referrals.filter((r) => r !== row);
        return { rows: row ? [{ inviter_id: row.inviter_id, status: row.status, bonus_days: row.bonus_days }] : [] };
      }
      if (sql.startsWith('UPDATE evaluation_periods')) {
        if (!(p[1] in db.periods)) return { rowCount: 0, rows: [] };
        db.periods[p[1]] -= p[2];
        return { rowCount: 1, rows: [] };
      }
      throw new Error(`想定していない SQL: ${sql}`);
    },
  }),
}));

import { DELETE, GET, POST, PUT } from './route';

const ctx = { params: { guild_id: G } };
const req = (method: string, body?: any, query = '') => new Request(`http://x/api${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ref = (over: any) => ({ invitee_id: R1, inviter_id: R2, status: 'established', gender: 'female', bonus_days: 3, created_at: '2026-12-01', established_at: null, ...over });

beforeEach(() => {
  Object.assign(db, { rewardRows: [], settings: null, referrals: [], periods: {}, requests: [], queries: [], members: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('parseReferralSettings', () => {
  it('整える（ロールは重複と変な値を除く）', () => {
    expect(parseReferralSettings({ mode: 'select', male_role_ids: [R1, R1, 'x'], female_role_ids: [R2], male_days: '2', female_days: 3, other_days: 0, max_bonus_days: 30 })).toEqual({
      value: { ...DEFAULT_REFERRAL_SETTINGS, mode: 'select', male_role_ids: [R1], female_role_ids: [R2] },
    });
    expect(parseReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, enabled: false }).value!.enabled).toBe(false);
    // 報酬: 段階は人数の順に並べ直す。OFF のときは中身が空でもよい
    expect(parseReferralSettings({
      ...DEFAULT_REFERRAL_SETTINGS, reward_enabled: true, reward_mode: 'milestone',
      reward_milestones: [{ count: '5', amount: 1000 }, { count: 1, amount: '100' }],
    }).value).toMatchObject({ reward_enabled: true, reward_mode: 'milestone', reward_milestones: [{ count: 1, amount: 100 }, { count: 5, amount: 1000 }] });
    expect(parseReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, reward_enabled: 'yes', reward_mode: 'x', reward_per_person: undefined }).value)
      .toMatchObject({ reward_enabled: false, reward_mode: 'per_person', reward_per_person: 0 });
  });

  it.each([
    [{ mode: 'x' }, '登録のしかたを選んでください'],
    [{ male_days: -1 }, '男性の日数は0〜365の整数で入力してください'],
    [{ female_days: 1.5 }, '女性の日数は0〜365の整数で入力してください'],
    [{ other_days: '' }, 'その他の日数は0〜365の整数で入力してください'],
    [{ max_bonus_days: 366 }, '上限の日数は0〜365の整数で入力してください'],
    [{ male_role_ids: [R1], female_role_ids: [R1] }, '同じロールを男性と女性の両方には選べません'],
    [{ reward_per_person: -1 }, '1人あたりの報酬は0〜100,000,000の整数で入力してください'],
    [{ reward_milestones: Array.from({ length: 21 }, (_, i) => ({ count: i + 1, amount: 1 })) }, '達成報酬は20段階までです'],
    [{ reward_milestones: [{ count: 0, amount: 5 }] }, '達成報酬の人数は1〜1000の整数で入力してください'],
    [{ reward_milestones: [{ count: 1001, amount: 5 }] }, '達成報酬の人数は1〜1000の整数で入力してください'],
    [{ reward_milestones: [{ count: 2, amount: 0 }] }, '達成報酬の金額は1〜100,000,000の整数で入力してください'],
    [{ reward_milestones: [{ count: 2, amount: '' }] }, '達成報酬の金額は1〜100,000,000の整数で入力してください'],
    [{ reward_milestones: [{ count: 2, amount: 5 }, { count: 2, amount: 9 }] }, '達成報酬に同じ人数が2つあります'],
    [{ reward_enabled: true, reward_per_person: 0 }, '1人あたりの報酬を入力してください'],
    [{ reward_enabled: true, reward_mode: 'milestone' }, '達成報酬を1つ以上追加してください'],
  ])('おかしな設定は断る %#', (over, error) => {
    expect(parseReferralSettings({ ...DEFAULT_REFERRAL_SETTINGS, ...over })).toEqual({ error });
  });
});

describe('summarizeInviters', () => {
  it('招待した人ごとにまとめ、成立の多い順に並べる', () => {
    const rows = [
      ref({ invitee_id: '1', inviter_id: 'Y', status: 'pending', gender: null, bonus_days: 0, created_at: '2026-12-01' }),
      ref({ invitee_id: '2', inviter_id: 'B', status: 'established', gender: 'male', bonus_days: 2, created_at: '2026-12-02' }),
      ref({ invitee_id: '3', inviter_id: 'Y', status: 'approved', gender: null, bonus_days: 0, created_at: '2026-12-03' }),
      ref({ invitee_id: '4', inviter_id: 'C', status: 'established', gender: 'female', bonus_days: 3, created_at: '2026-12-01' }),
      ref({ invitee_id: '5', inviter_id: 'C', status: 'established', gender: null, bonus_days: 0, created_at: '2026-12-05' }),
      ref({ invitee_id: '6', inviter_id: 'D', status: 'pending', gender: null, bonus_days: 0, created_at: '2026-12-01' }),
    ];
    const out = summarizeInviters(rows, { C: 800 });
    expect(out.map((s) => s.inviter_id)).toEqual(['C', 'B', 'Y', 'D']);  // 成立が同じなら招待した人数の多い順
    const { invitees, ...c } = out[0];
    expect(c).toEqual({ inviter_id: 'C', established: 2, male: 0, female: 1, other: 1, pending: 0, approved: 0, bonus_days: 3, reward: 800 });
    expect(invitees.map((r) => r.invitee_id)).toEqual(['5', '4']);
    expect(out[2]).toMatchObject({ established: 0, pending: 1, approved: 1, reward: 0 });
    expect(out[2].invitees.map((r) => r.invitee_id)).toEqual(['3', '1']);
    expect(summarizeInviters([])).toEqual([]);
  });
});

describe('GET', () => {
  it('設定が無ければ既定値。招待の一覧とメンバー名を返す', async () => {
    expect(await (await GET(req('GET'), ctx)).json()).toEqual({ settings: DEFAULT_REFERRAL_SETTINGS, referrals: [], rewards: {}, names: {} });
    expect(db.queries.some((q) => q.includes('LIMIT 5000'))).toBe(true);
    expect(db.queries.filter((q) => q.includes('CREATE')).length).toBe(4);
    db.settings = { ...DEFAULT_REFERRAL_SETTINGS, mode: 'select', male_role_ids: null, reward_milestones: null };
    db.referrals = [ref({})];
    db.members = [{ user: { id: R1, username: 'a', global_name: 'あ' }, nick: null }, { user: { id: R2, username: 'b' }, nick: 'ニック' }];
    const data = await (await GET(req('GET'), ctx)).json();
    expect(data.settings).toMatchObject({ mode: 'select', male_role_ids: [], female_role_ids: [], reward_milestones: [] });
    db.settings = { ...DEFAULT_REFERRAL_SETTINGS, reward_milestones: [{ count: 3, amount: 500 }] };
    expect((await (await GET(req('GET'), ctx)).json()).settings.reward_milestones).toEqual([{ count: 3, amount: 500 }]);
    expect(data.names).toEqual({ [R1]: 'あ', [R2]: 'ニック' });
    expect(data.referrals).toEqual([ref({})]);
    db.rewardRows = [{ inviter_id: R2, total: '1500' }];
    expect((await (await GET(req('GET'), ctx)).json()).rewards).toEqual({ [R2]: 1500 });
    db.members = null;
    expect((await (await GET(req('GET'), ctx)).json()).names).toEqual({});
  });
});

describe('POST / PUT', () => {
  it('設定を保存する。おかしければ保存しない', async () => {
    const res = await POST(req('POST', { ...DEFAULT_REFERRAL_SETTINGS, mode: 'select', female_role_ids: [R1] }), ctx);
    expect(res.status).toBe(200);
    expect(db.settings).toEqual({ ...DEFAULT_REFERRAL_SETTINGS, mode: 'select', female_role_ids: [R1] });
    const reward = { ...DEFAULT_REFERRAL_SETTINGS, reward_enabled: true, reward_mode: 'milestone', reward_milestones: [{ count: 3, amount: 500 }] };
    await POST(req('POST', reward), ctx);
    expect(db.settings).toEqual(reward);
    db.settings = null;
    const bad = await POST(req('POST', { ...DEFAULT_REFERRAL_SETTINGS, male_days: 999 }), ctx);
    expect([bad.status, (await bad.json()).error, db.settings]).toEqual([400, '男性の日数は0〜365の整数で入力してください', null]);
  });

  it('パネルの設置を Bot に頼む', async () => {
    expect((await PUT(req('PUT', { channel_id: CH }), ctx)).status).toBe(200);
    expect(db.requests).toEqual([[G, CH, 'referral']]);
    const bad = await PUT(req('PUT', {}), ctx);
    expect([bad.status, (await bad.json()).error, db.requests.length]).toEqual([400, 'チャンネルを選んでください', 1]);
  });
});

describe('DELETE', () => {
  it('成立した招待を取り消すと、招待した人の評価期間を戻す', async () => {
    db.referrals = [ref({})];
    db.periods = { [R2]: 20 };
    expect(await (await DELETE(req('DELETE', undefined, `?invitee_id=${R1}`), ctx)).json()).toEqual({ success: true, reverted_days: 3 });
    expect([db.referrals, db.periods[R2]]).toEqual([[], 17]);
    expect(db.requests).toEqual([[G, 0, `referral_admin_cancel:${R1}:${R2}:established:3`]]);
  });

  it.each([
    ['成立前', ref({ status: 'approved', bonus_days: 0 }), { [R2]: 20 }, 0, 20],
    ['評価期間が無い', ref({}), {}, 0, undefined],
  ])('戻さない: %s', async (_, row, periods, reverted, after) => {
    db.referrals = [row];
    db.periods = periods;
    expect((await (await DELETE(req('DELETE', undefined, `?invitee_id=${R1}`), ctx)).json()).reverted_days).toBe(reverted);
    expect(db.periods[R2]).toBe(after);
    expect(db.requests).toEqual([[G, 0, `referral_admin_cancel:${R1}:${R2}:${row.status}:0`]]);
  });

  it('無ければ 404', async () => {
    const res = await DELETE(req('DELETE', undefined, `?invitee_id=${R1}`), ctx);
    expect([res.status, (await res.json()).error]).toEqual([404, '招待が見つかりません']);
    expect(db.requests).toEqual([]);
  });
});
