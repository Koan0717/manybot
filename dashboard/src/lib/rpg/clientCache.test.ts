import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRpgInfoCache, consumeRpgInfo, stashRpgInfo } from './clientCache';

describe('rpg/clientCache', () => {
  beforeEach(() => {
    clearRpgInfoCache();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stashしたデータを1回だけconsumeできる', () => {
    stashRpgInfo('g1', { enabled: true, display_name: 'Alice' });
    expect(consumeRpgInfo('g1')).toEqual({ enabled: true, display_name: 'Alice' });
    expect(consumeRpgInfo('g1')).toBeNull();
  });

  it('guildIdが違うときはconsumeされずnullを返す', () => {
    stashRpgInfo('g1', { enabled: true });
    expect(consumeRpgInfo('g2')).toBeNull();
    expect(consumeRpgInfo('g1')).toEqual({ enabled: true });
  });

  it('TTL経過後はnullを返す', () => {
    stashRpgInfo('g1', { enabled: true });
    vi.advanceTimersByTime(31_000);
    expect(consumeRpgInfo('g1')).toBeNull();
  });

  it('clearRpgInfoCacheで対象サーバーまたは全件を消去できる', () => {
    stashRpgInfo('g1', { enabled: true });
    clearRpgInfoCache('g2');
    expect(consumeRpgInfo('g1')).toEqual({ enabled: true });

    stashRpgInfo('g1', { enabled: true });
    clearRpgInfoCache('g1');
    expect(consumeRpgInfo('g1')).toBeNull();
  });
});
