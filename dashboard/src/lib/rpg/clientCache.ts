/**
 * メンバー画面「RPG」タブから /member/[guild_id]/rpg へ遷移するときに、
 * 直前に取得した RPG 情報を 1 回だけ引き継いで起動時の二重通信を省く。
 */
interface CachedEntry {
  guildId: string;
  info: unknown;
  at: number;
}

let cached: CachedEntry | null = null;

export function stashRpgInfo(guildId: string, info: unknown): void {
  cached = { guildId, info, at: Date.now() };
}

export function consumeRpgInfo<T = any>(guildId: string, maxAgeMs = 30_000): T | null {
  if (!cached) return null;
  const entry = cached;
  if (entry.guildId !== guildId) return null;
  cached = null;
  if (Date.now() - entry.at > maxAgeMs) return null;
  return entry.info as T;
}

export function clearRpgInfoCache(guildId?: string): void {
  if (!guildId || cached?.guildId === guildId) {
    cached = null;
  }
}
