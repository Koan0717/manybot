import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePool } from '@/lib/rpg/fakePool';
import { clearExpireGamesCooldown, ensureBoardGameTable, expireGames } from './web';

describe('boardgames/web', () => {
  beforeEach(() => {
    clearExpireGamesCooldown();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('ensureBoardGameTable: 既設スキーマ(ready: true)ならDDLを1回も流さない', async () => {
    const { pool, calls } = fakePool((sql) => {
      if (/information_schema/.test(sql)) return { rows: [{ ready: true }] };
      return undefined;
    });
    await ensureBoardGameTable(pool);
    expect(calls.some((c) => /CREATE TABLE|ALTER TABLE/.test(c.sql))).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('ensureBoardGameTable: 並列呼び出しを1本にまとめ、23505をリトライして成功する', async () => {
    let createAttempts = 0;
    const { pool, calls } = fakePool((sql) => {
      if (/information_schema/.test(sql)) return { rows: [{ ready: false }] };
      if (/CREATE TABLE IF NOT EXISTS web_board_games/.test(sql)) {
        createAttempts += 1;
        if (createAttempts === 1) {
          throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
        }
      }
      return undefined;
    });

    const p = Promise.all([ensureBoardGameTable(pool), ensureBoardGameTable(pool), ensureBoardGameTable(pool)]);
    await vi.runAllTimersAsync();
    await p;
    expect(calls.filter((c) => /information_schema/.test(c.sql))).toHaveLength(1);
    expect(createAttempts).toBe(2);
  });

  it('expireGames: 同一サーバーで30秒以内の重複実行をスキップする', async () => {
    const { pool, calls } = fakePool(() => ({ rows: [] }));
    await expireGames(pool, '10');
    await expireGames(pool, '10');
    expect(calls).toHaveLength(1);

    vi.advanceTimersByTime(29_000);
    await expireGames(pool, '10');
    expect(calls).toHaveLength(1);

    vi.advanceTimersByTime(2_000);
    await expireGames(pool, '10');
    expect(calls).toHaveLength(2);
  });
});
