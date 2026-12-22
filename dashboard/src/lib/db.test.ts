import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());
vi.mock('pg', () => ({
  Pool: class {
    query = queryMock;
  },
}));

import { clearGuildDbUrlCache, getGuildDbUrl, invalidateGuildDbUrlCache } from './db';

describe('getGuildDbUrl キャッシュ', () => {
  beforeEach(() => {
    clearGuildDbUrlCache();
    queryMock.mockReset();
    vi.useFakeTimers();
    // initDb() による起動時クエリを無視するため呼び出し履歴をリセット
    queryMock.mockResolvedValue({ rows: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('同時呼び出しを1回に統合し、TTL(60秒)内は再クエリしない', async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (/FROM guild_databases/.test(sql)) {
        return { rows: [{ database_url: 'postgres://guild-1' }] };
      }
      return { rows: [] };
    });

    const [a, b, c] = await Promise.all([getGuildDbUrl('100'), getGuildDbUrl('100'), getGuildDbUrl('100')]);
    expect([a, b, c]).toEqual(['postgres://guild-1', 'postgres://guild-1', 'postgres://guild-1']);
    const selectCount = () => queryMock.mock.calls.filter((x) => /FROM guild_databases/.test(String(x[0]))).length;
    expect(selectCount()).toBe(1);

    vi.advanceTimersByTime(59_000);
    expect(await getGuildDbUrl('100')).toBe('postgres://guild-1');
    expect(selectCount()).toBe(1);

    vi.advanceTimersByTime(2_000);
    expect(await getGuildDbUrl('100')).toBe('postgres://guild-1');
    expect(selectCount()).toBe(2);
  });

  it('invalidateGuildDbUrlCache で即座に再取得される', async () => {
    let url = 'postgres://old';
    queryMock.mockImplementation(async (sql: string) => {
      if (/FROM guild_databases/.test(sql)) return { rows: [{ database_url: url }] };
      return { rows: [] };
    });

    expect(await getGuildDbUrl('200')).toBe('postgres://old');
    url = 'postgres://new';
    expect(await getGuildDbUrl('200')).toBe('postgres://old');
    invalidateGuildDbUrlCache('200');
    expect(await getGuildDbUrl('200')).toBe('postgres://new');
  });

  it('DBエラー(42P01以外)はキャッシュせず次回再試行する', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let attempt = 0;
    queryMock.mockImplementation(async (sql: string) => {
      if (/FROM guild_databases/.test(sql)) {
        attempt++;
        if (attempt === 1) throw Object.assign(new Error('conn failed'), { code: '08006' });
        return { rows: [{ database_url: 'postgres://recovered' }] };
      }
      return { rows: [] };
    });

    expect(await getGuildDbUrl('300')).toBeNull();
    expect(await getGuildDbUrl('300')).toBe('postgres://recovered');
    expect(attempt).toBe(2);
    errSpy.mockRestore();
  });

  it('不正なguildIdではクエリせずnullを返す', async () => {
    expect(await getGuildDbUrl('abc')).toBeNull();
    expect(queryMock.mock.calls.filter((x) => /FROM guild_databases/.test(String(x[0])))).toHaveLength(0);
  });
});
