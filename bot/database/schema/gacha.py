"""ガチャのテーブル。"""


async def create_gacha_tables(conn):
    """ガチャ（設定・景品・付与ロール・履歴）のテーブル。"""
    await conn.execute('''
            CREATE TABLE IF NOT EXISTS gacha_settings (
                guild_id BIGINT PRIMARY KEY,
                allowed_role_ids BIGINT[] DEFAULT '{}',
                pull_cost INTEGER DEFAULT 0,
                is_enabled BOOLEAN DEFAULT TRUE,
                panel_channel_id BIGINT DEFAULT NULL
            )
        ''')

    await conn.execute('''
            CREATE TABLE IF NOT EXISTS gacha_prizes (
                id SERIAL PRIMARY KEY,
                guild_id BIGINT NOT NULL,
                prize_number INTEGER NOT NULL,
                prize_name TEXT NOT NULL,
                weight INTEGER NOT NULL DEFAULT 1,
                reward_coins INTEGER DEFAULT 0,
                reward_role_id BIGINT,
                reward_role_duration_days INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')

    await conn.execute('''
            CREATE TABLE IF NOT EXISTS gacha_user_roles (
                id SERIAL PRIMARY KEY,
                guild_id BIGINT NOT NULL,
                user_id BIGINT NOT NULL,
                role_id BIGINT NOT NULL,
                prize_id INTEGER,
                expires_at TIMESTAMP NOT NULL,
                role_removed BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')

    await conn.execute('''
            CREATE TABLE IF NOT EXISTS gacha_history (
                id SERIAL PRIMARY KEY,
                guild_id BIGINT NOT NULL,
                user_id BIGINT NOT NULL,
                prize_id INTEGER,
                prize_number INTEGER,
                prize_name TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')



async def migrate_gacha_columns(conn):
    """ガチャの列の追加。"""
    try:
        await conn.execute('ALTER TABLE gacha_prizes ADD COLUMN IF NOT EXISTS reward_role_duration_days INTEGER DEFAULT 0')
    except Exception as e:
        print(f"[Migration] gacha_prizes reward_role_duration_days warning: {e}")

    try:
        await conn.execute('ALTER TABLE gacha_settings ADD COLUMN IF NOT EXISTS panel_channel_id BIGINT DEFAULT NULL')
    except Exception as e:
        print(f"[Migration] gacha_settings panel_channel_id warning: {e}")

