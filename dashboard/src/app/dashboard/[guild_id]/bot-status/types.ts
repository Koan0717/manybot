/** /api/guilds/[guild_id]/bot-status が返す診断結果 */
export interface StatusData {
  db: {
    ok: boolean;
    latencyMs: number;
    isDedicated: boolean;
    databaseUrlMasked?: string | null;
    error?: string | null;
  };
  bot: {
    ok: boolean;
    latencyMs: number | null;
    secondsAgo: number | null;
    lastSeenAt: string | null;
    renderConfigured: boolean;
  };
  discord: {
    ok: boolean;
    guildName: string | null;
    guildIcon: string | null;
    memberCount: number | null;
    botInGuild: boolean;
    latencyMs: number;
    error?: string | null;
  };
  modules: Record<string, { configured: boolean; summary: string; detail?: any; error?: string }>;
  ipc: {
    pendingCount: number;
    synchronized: boolean;
  };
  checkedAt: string;
}
