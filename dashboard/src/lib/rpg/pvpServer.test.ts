import { describe, expect, it } from 'vitest';
import { fakePool } from './fakePool';
import { pvpAct, pvpOverview, setPvpOptOut, startPvpMatch } from './pvpServer';
import { buildFighter, startBattle } from './battle/pvp';
import { normalizeRpgSettings } from './shared';

const settings = normalizeRpgSettings({ is_enabled: true, pvp_daily_per_opponent: 3 });
const has = (calls: { sql: string }[], re: RegExp) => calls.some((c) => re.test(c.sql));
const save = (uid: string, name: string, attr = 'fire') => ({ user_id: uid, display_name: `${name}さん`, data: { v: 1, name, attr } });
const zero = { hp: 0, atk: 0, mag: 0, def: 0 };
const fighter = (id: string) => buildFighter({ user_id: id, name: id, attr: 'fire', bonus: zero, learned: [] });

interface World {
  saves?: any[];
  optOut?: string[];
  today?: number;
  active?: { id: string; opponent_id: string }[];
  match?: { id: string; opponent_id: string; state: any; status: string } | null;
}

function world(w: World = {}) {
  const saves = w.saves ?? [save('1', 'アリス'), save('2', 'ボブ')];
  return fakePool((sql, params) => {
    if (/FROM rpg_saves/.test(sql) && /ANY/.test(sql)) return { rows: saves.filter((s) => (params[1] as string[]).includes(s.user_id)) };
    if (/SELECT user_id::text AS user_id, pvp_opt_out FROM rpg_profiles/.test(sql))
      return { rows: (params[1] as string[]).map((u) => ({ user_id: u, pvp_opt_out: (w.optOut ?? []).includes(u) })) };
    if (/COUNT\(\*\)/.test(sql) && /rpg_pvp_matches/.test(sql)) return { rows: [{ n: w.today ?? 0 }] };
    if (/SKIP LOCKED/.test(sql)) return { rows: [] };
    if (/FROM rpg_pvp_matches/.test(sql) && /status IN \('active', 'waiting'\)/.test(sql) && /FOR UPDATE/.test(sql)) return { rows: w.active ?? [] };
    if (/INSERT INTO rpg_pvp_matches/.test(sql)) return { rows: [{ id: '77' }] };
    if (/FROM rpg_pvp_matches/.test(sql) && /WHERE id = \$1/.test(sql)) return { rows: w.match ? [w.match] : [] };
  });
}

const ME = { rank: 'none' as const, roles: [] as string[] };
const rankOf = async (u: string) => (u === '9' ? null : { rank: 'none' as const, roles: [] as string[] });

describe('挑戦を始める', () => {
  it('自分には挑めない', async () => {
    const { pool } = world();
    expect(await startPvpMatch(pool, 'g', '1', '1', settings, ME, rankOf)).toMatchObject({ ok: false, status: 400 });
  });
  it('相手が「挑戦を受けない」・セーブなし・サーバーにいないなら挑めない', async () => {
    expect(await startPvpMatch(world({ optOut: ['2'] }).pool, 'g', '1', '2', settings, ME, rankOf)).toMatchObject({ ok: false, status: 404 });
    expect(await startPvpMatch(world().pool, 'g', '1', '3', settings, ME, rankOf)).toMatchObject({ ok: false, status: 404 });
    const gone = world({ saves: [save('1', 'アリス'), save('9', 'ナイン')] });
    expect(await startPvpMatch(gone.pool, 'g', '1', '9', settings, ME, rankOf)).toMatchObject({ ok: false, status: 404 });
    expect(await startPvpMatch(world().pool, 'g', '1', 'abc', settings, ME, rankOf)).toMatchObject({ ok: false, status: 404 });
  });
  it('自分が「挑戦を受けない」なら挑めない・ゲームを始めていなければ挑めない', async () => {
    expect(await startPvpMatch(world({ optOut: ['1'] }).pool, 'g', '1', '2', settings, ME, rankOf)).toMatchObject({ ok: false, status: 400 });
    const noSave = world({ saves: [save('2', 'ボブ')] });
    expect(await startPvpMatch(noSave.pool, 'g', '1', '2', settings, ME, rankOf)).toMatchObject({ ok: false, status: 400 });
  });
  it('同じ相手には1日の回数まで（挑む人ごとのロックの中で数える）', async () => {
    const { pool, calls } = world({ today: 3 });
    const r = await startPvpMatch(pool, 'g', '1', '2', settings, ME, rankOf);
    expect(r).toMatchObject({ ok: false, status: 429 });
    expect((r as any).error).toContain('今日は');
    expect(has(calls, /pg_advisory_xact_lock/)).toBe(true);
    expect(has(calls, /INSERT INTO rpg_pvp_matches/)).toBe(false);
  });
  it('始めると対戦を記録し、乱数の状態はブラウザに渡さない', async () => {
    const { pool, calls } = world();
    const r = await startPvpMatch(pool, 'g', '1', '2', settings, ME, rankOf);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.view).toMatchObject({
      match_id: '77',
      turn: 0,
      over: false,
      result: null,
      me: { user_id: '1', name: 'アリス' },
      foe: { user_id: '2', name: 'ボブ' },
    });
    expect(JSON.stringify(r.view)).not.toContain('rng');
    const ins = calls.find((c) => /INSERT INTO rpg_pvp_matches/.test(c.sql))!;
    expect(JSON.parse(ins.params.find((p: any) => typeof p === 'string' && p.includes('"rng"')))).toHaveProperty('rng');
  });
  it('終わっていない前の対戦は負けにする（相手に勝ち）', async () => {
    const { pool, calls } = world({ active: [{ id: '5', opponent_id: '3' }] });
    expect((await startPvpMatch(pool, 'g', '1', '2', settings, ME, rankOf)).ok).toBe(true);
    expect(calls.some((c) => /UPDATE rpg_pvp_matches SET status = 'done'/.test(c.sql) && c.params.includes('5'))).toBe(true);
    const stats = calls.filter((c) => /INSERT INTO user_game_stats/.test(c.sql));
    expect(stats.map((c) => [c.params[1], c.params[3], c.params[4]])).toEqual([
      ['1', 0, 1],
      ['3', 1, 0],
    ]);
  });
});

describe('1ターン進める', () => {
  const active = (st = startBattle(fighter('1'), fighter('2'), 99)) => ({ id: '77', opponent_id: '2', state: st, status: 'active' });
  it('見つからない・終わった・変な行動は断る', async () => {
    expect(await pvpAct(world({ match: null }).pool, 'g', '1', '77', { kind: 'attack' })).toMatchObject({ ok: false, status: 404 });
    expect(await pvpAct(world().pool, 'g', '1', 'x', { kind: 'attack' })).toMatchObject({ ok: false, status: 404 });
    expect(await pvpAct(world({ match: { ...active(), status: 'done' } }).pool, 'g', '1', '77', { kind: 'attack' })).toMatchObject({ ok: false, status: 409 });
    expect(await pvpAct(world({ match: active() }).pool, 'g', '1', '77', { kind: 'spell', spell_id: 'flare' })).toMatchObject({ ok: false, status: 400 });
  });
  it('自分の対戦だけを読む（挑んだ人の ID で絞る）', async () => {
    const { pool, calls } = world({ match: active() });
    await pvpAct(pool, 'g', '1', '77', { kind: 'attack' });
    const q = calls.find((c) => /FROM rpg_pvp_matches/.test(c.sql) && /WHERE id = \$1/.test(c.sql))!;
    expect(q.sql).toMatch(/challenger_id = \$3/);
    expect(q.sql).toMatch(/FOR UPDATE/);
    expect(q.params).toEqual(['77', 'g', '1']);
  });
  it('進めた状態を保存し、決着したら2人の戦績を書く', async () => {
    const st = startBattle(fighter('1'), fighter('2'), 99);
    st.b.hp = 1;
    st.b.spd = 1;
    st.a.spd = 999;
    const { pool, calls } = world({ match: active(st) });
    // 魔法は外れない
    const r = await pvpAct(pool, 'g', '1', '77', { kind: 'spell', spell_id: 'fire' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.view.over).toBe(true);
    expect(r.view.result).toBe('win');
    expect(r.events.at(-1)).toEqual({ t: 'end', winner: 'a' });
    expect(calls.some((c) => /UPDATE rpg_pvp_matches SET state/.test(c.sql) && c.params.includes('done') && c.params.includes('a'))).toBe(true);
    const stats = calls.filter((c) => /INSERT INTO user_game_stats/.test(c.sql));
    expect(stats.map((c) => [c.params[1], c.params[3], c.params[4]])).toEqual([
      ['1', 1, 0],
      ['2', 0, 1],
    ]);
  });
  it('決着していなければ戦績は書かない', async () => {
    const { pool, calls } = world({ match: active() });
    const r = await pvpAct(pool, 'g', '1', '77', { kind: 'guard' });
    expect(r).toMatchObject({ ok: true, view: { over: false, turn: 1 } });
    expect(has(calls, /INSERT INTO user_game_stats/)).toBe(false);
  });
});

describe('闘技場の一覧', () => {
  it('戦績・相手・ランキング・続きの対戦を返す', async () => {
    const st = startBattle(fighter('1'), fighter('2'), 5);
    const { pool } = fakePool((sql) => {
      if (/SELECT pvp_opt_out FROM rpg_profiles/.test(sql)) return { rows: [{ pvp_opt_out: false }] };
      if (/FROM user_game_stats WHERE guild_id = \$1 AND user_id = \$2/.test(sql)) return { rows: [{ wins: 2, losses: 1, draws: 0 }] };
      if (/FROM rpg_saves s/.test(sql)) return { rows: [{ ...save('2', 'ボブ', 'water'), wins: 4, losses: 0, today: 1 }] };
      if (/FROM user_game_stats g/.test(sql)) return { rows: [{ user_id: '2', wins: 4, losses: 0, display_name: 'ボブさん', data: { name: 'ボブ' } }] };
      if (/FROM rpg_pvp_matches/.test(sql) && /status = 'active'/.test(sql) && !/SKIP LOCKED/.test(sql)) return { rows: [{ id: '8', state: st }] };
    });
    const o = await pvpOverview(pool, 'g', '1', settings);
    expect(o.opt_out).toBe(false);
    expect(o.record).toEqual({ wins: 2, losses: 1, draws: 0 });
    expect(o.opponents).toMatchObject([{ user_id: '2', name: 'ボブ', attr: 'water', lv: 1, wins: 4, losses: 0, left_today: 2 }]);
    expect(o.ranking).toEqual([{ user_id: '2', name: 'ボブ', wins: 4, losses: 0, rate: 100 }]);
    expect(o.active).toMatchObject({ match_id: '8', turn: 0 });
    expect(JSON.stringify(o)).not.toContain('rng');
    expect(o.daily_limit).toBe(3);
  });
  it('開始時・再開時に相手のマイキャラ（foe_avatar）を返す', async () => {
    const avatar = { look: { hair: '#ff0000', robe: '#112233', style: 'short' } };
    const st = startBattle(fighter('1'), fighter('2'), 5);
    const { pool } = fakePool((sql, params) => {
      if (/FROM rpg_saves/.test(sql) && /ANY/.test(sql)) return { rows: [save('1', 'アリス'), save('2', 'ボブ')] };
      if (/SELECT user_id::text AS user_id, pvp_opt_out FROM rpg_profiles/.test(sql))
        return { rows: (params[1] as string[]).map((u) => ({ user_id: u, pvp_opt_out: false })) };
      if (/FROM rpg_characters/.test(sql) && params[1] === 'user:2') return { rows: [{ data: avatar }] };
      if (/COUNT\(\*\)/.test(sql) && /rpg_pvp_matches/.test(sql)) return { rows: [{ n: 0 }] };
      if (/SKIP LOCKED/.test(sql)) return { rows: [] };
      if (/INSERT INTO rpg_pvp_matches/.test(sql)) return { rows: [{ id: '88' }] };
      if (/FROM rpg_pvp_matches/.test(sql) && /status = 'active'/.test(sql) && !/FOR UPDATE/.test(sql))
        return { rows: [{ id: '88', state: st }] };
    });
    const started = await startPvpMatch(pool, 'g', '1', '2', settings, ME, rankOf);
    expect(started.ok).toBe(true);
    if (started.ok) expect(started.view.foe_avatar).toEqual(avatar);
    const ov = await pvpOverview(pool, 'g', '1', settings);
    expect(ov.active?.foe_avatar).toEqual(avatar);
  });
  it('挑戦を受けない設定を保存する', async () => {
    const { pool, calls } = fakePool(() => undefined);
    await setPvpOptOut(pool, 'g', '1', true);
    expect(calls.some((c) => /pvp_opt_out/.test(c.sql) && /INSERT INTO rpg_profiles/.test(c.sql) && c.params.includes(true))).toBe(true);
  });
});

describe('レビューの直し', () => {
  it('放っておかれた対戦（30分動きなし）は、挑んだ側の負けで閉じる', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM rpg_pvp_matches/.test(sql) && /SKIP LOCKED/.test(sql)) return { rows: [{ id: '5', challenger_id: '1', opponent_id: '3' }] };
    });
    await pvpOverview(pool, 'g', '9', settings);
    const sel = calls.find((c) => /SKIP LOCKED/.test(c.sql))!;
    expect(sel.sql).toMatch(/updated_at < NOW\(\) - make_interval\(mins => 30\)/);
    expect(calls.some((c) => /UPDATE rpg_pvp_matches SET status = 'done'/.test(c.sql) && c.params.includes('5'))).toBe(true);
    const stats = calls.filter((c) => /INSERT INTO user_game_stats/.test(c.sql)).map((c) => [c.params[1], c.params[3], c.params[4]]);
    expect(stats).toContainEqual(['1', 0, 1]);
    expect(stats).toContainEqual(['3', 1, 0]);
  });
  it('2人の戦績は、いつも user_id の小さい順に書く（デッドロックで片方が消えないように）', async () => {
    const st = startBattle(fighter('5'), fighter('2'), 99);
    st.b.hp = 1;
    st.b.spd = 1;
    st.a.spd = 999;
    const { pool, calls } = world({ match: { id: '77', opponent_id: '2', state: st, status: 'active' } });
    await pvpAct(pool, 'g', '5', '77', { kind: 'spell', spell_id: 'fire' });
    const order = calls.filter((c) => /INSERT INTO user_game_stats/.test(c.sql)).map((c) => c.params[1]);
    expect(order).toEqual(['2', '5']);
  });
  it('startPvpMatch で派閥の固有スキル・ステータス補正・評価落ち強制解除が反映される', async () => {
    const fSettings = normalizeRpgSettings({
      is_enabled: true,
      pvp_daily_per_opponent: 3,
      faction_roles: { '111111111111111111': 'earth', '222222222222222222': 'thunder' },
    });
    const { pool } = world();
    const r = await startPvpMatch(
      pool,
      'g',
      '1',
      '2',
      fSettings,
      { rank: 'main', roles: ['111111111111111111'] },
      async () => ({ rank: 'main', roles: ['222222222222222222'], downgraded: false })
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.view.me.faction).toBe('earth');
      expect(r.view.me.endure_once).toBe(true);
      expect(r.view.me.spells.some((sp) => sp.id === 'fac_earth')).toBe(true);
      expect(r.view.foe.faction).toBe('thunder');
      expect(r.view.foe.first_strike_bonus).toBe(0.2);
      expect(r.view.foe.spells.some((sp) => sp.id === 'fac_thunder')).toBe(true);
    }

    const rDown = await startPvpMatch(
      pool,
      'g',
      '1',
      '2',
      fSettings,
      { rank: 'none', roles: ['111111111111111111'], downgraded: true },
      async () => ({ rank: 'main', roles: ['222222222222222222'], downgraded: false })
    );
    expect(rDown.ok).toBe(true);
    if (rDown.ok) {
      expect(rDown.view.me.faction).toBe('none');
      expect(rDown.view.me.endure_once).toBeUndefined();
      expect(rDown.view.me.spells.some((sp) => sp.id === 'fac_earth')).toBe(false);
    }
  });
});
