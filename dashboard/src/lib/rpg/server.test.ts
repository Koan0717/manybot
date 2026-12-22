import { describe, expect, it } from 'vitest';
import { fakePool } from './fakePool';
import { loadRpgProfile, saveRpgAlloc, saveRpgJob, seedItemDefs } from './server';
import { normalizeRpgSettings } from './shared';
import { EMPTY_ALLOC } from './stats';

const settings = normalizeRpgSettings({ is_enabled: true });
const wrote = (calls: { sql: string; params: any[] }[]) => calls.filter((c) => /INSERT INTO rpg_profiles|UPDATE rpg_profiles/.test(c.sql));

describe('VCポイントの保存（サーバー）', () => {
  it('users に行が無い人は VCレベル1・0ポイント', async () => {
    const { pool } = fakePool(() => undefined);
    const p = await loadRpgProfile(pool, '1', '2', settings, 'none');
    expect(p).toMatchObject({ vc_level: 1, available: 0, alloc: EMPTY_ALLOC, reset_notice: false });
  });

  it('振り分けが使えるポイントを超えていたら白紙に戻す', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM users/.test(sql)) return { rows: [{ vc_level: 2 }] };
      if (/FROM rpg_profiles/.test(sql)) return { rows: [{ alloc: { hp: 5, atk: 0, mag: 0, def: 0 } }] };
    });
    const p = await loadRpgProfile(pool, '1', '2', settings, 'none');
    expect(p.reset_notice).toBe(true);
    expect(p.alloc).toEqual(EMPTY_ALLOC);
    const w = wrote(calls);
    expect(w.length).toBe(1);
    expect(JSON.parse(w[0].params.find((x: any) => typeof x === 'string' && x.startsWith('{')))).toEqual(EMPTY_ALLOC);
  });

  it('減らす変更で残高が足りなければ失敗し、保存しない', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM users/.test(sql)) return { rows: [{ vc_level: 3 }] };
      if (/FROM rpg_profiles/.test(sql)) return { rows: [{ alloc: { hp: 2, atk: 0, mag: 0, def: 0 } }] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [], rowCount: 0 };
    });
    const r = await saveRpgAlloc(pool, '1', '2', { hp: 0, atk: 2, mag: 0, def: 0 }, settings, 'none');
    expect(r).toMatchObject({ ok: false, error: '通貨が足りません' });
    expect(wrote(calls).length).toBe(0);
  });

  it('足すだけなら通貨は動かない', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM users/.test(sql)) return { rows: [{ vc_level: 3, balance: 50 }] };
      if (/FROM rpg_profiles/.test(sql)) return { rows: [{ alloc: { hp: 2, atk: 0, mag: 0, def: 0 } }] };
    });
    const r = await saveRpgAlloc(pool, '1', '2', { hp: 3, atk: 1, mag: 0, def: 0 }, settings, 'none');
    expect(r).toMatchObject({ ok: true, cost: 0 });
    expect(calls.some((c) => /UPDATE users SET balance/.test(c.sql))).toBe(false);
    expect(wrote(calls).length).toBe(1);
  });

  it('ポイントを超える振り分けは保存しない', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM users/.test(sql)) return { rows: [{ vc_level: 2 }] };
    });
    const r = await saveRpgAlloc(pool, '1', '2', { hp: 4, atk: 0, mag: 0, def: 0 }, settings, 'none');
    expect(r).toMatchObject({ ok: false, error: 'ポイントが足りません' });
    expect(wrote(calls).length).toBe(0);
  });

  it('ゲームから（max_cost 0）で減らす変更になったら、通貨を取らずに断る', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/FROM users/.test(sql)) return { rows: [{ vc_level: 3, balance: 5000 }] };
      if (/FROM rpg_profiles/.test(sql)) return { rows: [{ alloc: { hp: 0, atk: 2, mag: 0, def: 0 } }] };
      if (/UPDATE users SET balance/.test(sql)) return { rows: [{ balance: 4000 }], rowCount: 1 };
    });
    const r = await saveRpgAlloc(pool, '1', '2', { hp: 3, atk: 0, mag: 0, def: 0 }, settings, 'none', { maxCost: 0 });
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect(calls.some((c) => /UPDATE users SET balance/.test(c.sql))).toBe(false);
    expect(wrote(calls).length).toBe(0);
  });
});

describe('基本の品物の投入', () => {
  it('別のプール（DB の接続先が変わった）では入れ直す', async () => {
    const a = fakePool(() => undefined);
    const b = fakePool(() => undefined);
    await seedItemDefs(a.pool, '77');
    await seedItemDefs(b.pool, '77');
    expect(b.calls.some((c) => /INSERT INTO rpg_item_defs/.test(c.sql))).toBe(true);
  });
});

describe('職業（サーバー）', () => {
  const s = normalizeRpgSettings({ is_enabled: true, job_roles: { '111111111111111111': 'swordsman', '222222222222222222': 'priest' } });
  it('ロールから職業が決まり、選んだものが一覧にあればそれ', async () => {
    const { pool } = fakePool((sql) => {
      if (/SELECT job FROM rpg_profiles/.test(sql)) return { rows: [{ job: 'priest' }] };
    });
    const p = await loadRpgProfile(pool, '1', '2', s, 'none', ['111111111111111111', '222222222222222222']);
    expect(p.job).toBe('priest');
    expect(p.job_options).toEqual(['swordsman', 'priest']);
    expect(p.heal_rate).toBe(1.15);
    expect(p.job_bonus).toEqual(EMPTY_ALLOC);
  });
  it('剣士は攻撃+3、ロールが無ければ学生', async () => {
    const { pool } = fakePool(() => undefined);
    const p = await loadRpgProfile(pool, '1', '2', s, 'none', ['111111111111111111']);
    expect(p.job).toBe('swordsman');
    expect(p.job_bonus.atk).toBe(3);
    expect((await loadRpgProfile(pool, '1', '2', s, 'none')).job).toBe('student');
  });
  it('一覧に無い職業は選べない', async () => {
    const { pool, calls } = fakePool(() => undefined);
    expect(await saveRpgJob(pool, '1', '2', 'mage', s, 'none', ['111111111111111111'])).toMatchObject({ ok: false, status: 400 });
    expect(calls.some((c) => /SET job/.test(c.sql))).toBe(false);
    const ok = await saveRpgJob(pool, '1', '2', 'swordsman', s, 'none', ['111111111111111111']);
    expect(ok.ok).toBe(true);
    expect(calls.some((c) => /job = \$3/.test(c.sql) && c.params.includes('swordsman'))).toBe(true);
  });
  it('設定: 市場の手数料（既定5・0〜50）と期限（既定7・1〜30）', () => {
    expect(normalizeRpgSettings({})).toMatchObject({ market_fee_pct: 5, market_days: 7, job_roles: {} });
    expect(normalizeRpgSettings({ market_fee_pct: 99, market_days: 0 })).toMatchObject({ market_fee_pct: 50, market_days: 1 });
    expect(s.job_roles).toEqual({ '111111111111111111': 'swordsman', '222222222222222222': 'priest' });
  });
});

describe('ensureRpgSchema', () => {
  it('既設スキーマ(ready: true)ならDDLを1回も流さない', async () => {
    const { ensureRpgSchema } = await import('./server');
    const { pool, calls } = fakePool((sql) => {
      if (/information_schema/.test(sql)) return { rows: [{ ready: true }] };
      return undefined;
    });
    await ensureRpgSchema(pool);
    expect(calls.some((c) => /CREATE TABLE|ALTER TABLE/.test(c.sql))).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('並列呼び出しを1本にまとめ、DDLの23505エラーをリトライして成功する', async () => {
    const { ensureRpgSchema } = await import('./server');
    let createAttempts = 0;
    const { pool, calls } = fakePool((sql) => {
      if (/information_schema/.test(sql)) return { rows: [{ ready: false }] };
      if (/CREATE TABLE IF NOT EXISTS rpg_settings/.test(sql)) {
        createAttempts += 1;
        if (createAttempts === 1) {
          throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
        }
      }
      return undefined;
    });
    await Promise.all([ensureRpgSchema(pool), ensureRpgSchema(pool), ensureRpgSchema(pool)]);
    expect(calls.filter((c) => /information_schema/.test(c.sql))).toHaveLength(1);
    expect(createAttempts).toBe(2);
  });
});
