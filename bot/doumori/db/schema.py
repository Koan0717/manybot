"""どう森のテーブルの自動作成と、サーバーごとのDBの取得。"""
import database
from doumori.data import DEFAULT_MISSIONS, DEFAULT_RANKS


_ensured_pools: set[int] = set()


async def get_pool(guild_id: int):
    """このサーバーのDB（どう森のテーブルを用意済み）"""
    p = await database.get_pool(guild_id)
    if id(p) not in _ensured_pools:
        await _ensure_schema(p)
        _ensured_pools.add(id(p))
    return p


async def _ensure_schema(p):
    async with p.acquire() as conn:
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS doumori_users (
                guild_id BIGINT, user_id BIGINT,
                tickets INTEGER DEFAULT 0, coins INTEGER DEFAULT 0,
                vc_total_seconds INTEGER DEFAULT 0, vc_unclaimed_seconds INTEGER DEFAULT 0,
                chat_message_count INTEGER DEFAULT 0,
                PRIMARY KEY (guild_id, user_id)
            );
            CREATE TABLE IF NOT EXISTS doumori_inventory (
                guild_id BIGINT, user_id BIGINT, item_id TEXT, quantity INTEGER DEFAULT 0,
                PRIMARY KEY (guild_id, user_id, item_id)
            );
            CREATE TABLE IF NOT EXISTS doumori_collection (
                guild_id BIGINT, user_id BIGINT, category TEXT, creature_id TEXT,
                count INTEGER DEFAULT 1, has_shiny BOOLEAN DEFAULT FALSE,
                first_caught_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (guild_id, user_id, category, creature_id)
            );
            CREATE TABLE IF NOT EXISTS doumori_miles (
                guild_id BIGINT, user_id BIGINT,
                miles INTEGER DEFAULT 0, rank_level INTEGER DEFAULT 1,
                mission_count INTEGER DEFAULT 0, total_mission_count INTEGER DEFAULT 0,
                last_diy_at TIMESTAMP,
                PRIMARY KEY (guild_id, user_id)
            );
            CREATE TABLE IF NOT EXISTS doumori_daily_missions (
                guild_id BIGINT, user_id BIGINT, date_key TEXT,
                mission_slot INTEGER DEFAULT 1, mission_id INTEGER, mission_title TEXT,
                mission_desc TEXT, reward_miles INTEGER DEFAULT 100,
                status TEXT DEFAULT 'pending', proof_url TEXT
            );
            CREATE TABLE IF NOT EXISTS doumori_missions_master (
                id SERIAL PRIMARY KEY, guild_id BIGINT DEFAULT 0,
                title TEXT NOT NULL, description TEXT NOT NULL,
                target_rank INTEGER DEFAULT 0, reward_miles INTEGER DEFAULT 100,
                is_active BOOLEAN DEFAULT TRUE,
                times_assigned INTEGER DEFAULT 0, times_completed INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS doumori_ranks_master (
                level INTEGER PRIMARY KEY, name TEXT NOT NULL, required_miles INTEGER NOT NULL,
                color TEXT NOT NULL, role_name TEXT NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS doumori_mission_logs (
                id SERIAL PRIMARY KEY, guild_id BIGINT, user_id BIGINT, staff_id BIGINT,
                mission_desc TEXT, reward_miles INTEGER DEFAULT 100, mission_count INTEGER DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS doumori_mile_logs (
                id SERIAL PRIMARY KEY, guild_id BIGINT, user_id BIGINT, admin_id BIGINT,
                amount INTEGER, action TEXT, reason TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS doumori_settings (
                guild_id BIGINT, setting_key TEXT, setting_value TEXT,
                PRIMARY KEY (guild_id, setting_key)
            );
        """)
        # 古い主キー (guild_id, user_id, date_key) を外して、同じ日に複数枠を保存できるようにする
        await conn.execute("ALTER TABLE doumori_daily_missions DROP CONSTRAINT IF EXISTS doumori_daily_missions_pkey")
        await conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS doumori_daily_missions_slot_uidx "
            "ON doumori_daily_missions (guild_id, user_id, date_key, mission_slot)"
        )
        for r in DEFAULT_RANKS:
            await conn.execute(
                "INSERT INTO doumori_ranks_master (level, name, required_miles, color, role_name) "
                "VALUES ($1, $2, $3, $4, $5) ON CONFLICT (level) DO NOTHING",
                r["level"], r["name"], r["required_miles"], r["color"], r["role_name"],
            )
        if not await conn.fetchval("SELECT COUNT(*) FROM doumori_missions_master"):
            for m in DEFAULT_MISSIONS:
                await conn.execute(
                    "INSERT INTO doumori_missions_master (title, description, target_rank, reward_miles, is_active) "
                    "VALUES ($1, $2, 0, 100, TRUE)",
                    m["title"], m["description"],
                )
