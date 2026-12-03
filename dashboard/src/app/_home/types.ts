/** トップページ（サーバー選択）で使う型 */

export type ConnStatus = { ok: boolean; latencyMs?: number; error?: string; configured?: boolean };

export interface McOverview {
  latest_addon_version: string;
  servers: {
    guild_id: string;
    is_enabled: boolean;
    has_api_key: boolean;
    online: boolean;
    server_name: string | null;
    addon_version: string | null;
    online_players: string[];
    max_players: number | null;
    last_heartbeat_at: string | null;
    join_leave_log: boolean;
  }[];
}

export interface DoumoriOverview {
  /** メインダッシュボードでサーバー専用DBが登録済みのサーバー */
  dedicated_db_guild_ids: string[];
}

/** /api/guilds が返すサーバー */
export interface Guild {
  id: string;
  name: string;
  icon?: string | null;
}
