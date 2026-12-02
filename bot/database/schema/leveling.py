"""レベル報酬・VC 滞在コインのテーブル。"""


async def migrate_reward_conditions(conn):
    """レベル報酬（ロール・コイン）に条件ロールの列を追加し、主キーに含める。"""
    try:
        await conn.execute('ALTER TABLE level_role_rewards ADD COLUMN IF NOT EXISTS condition_role_id BIGINT DEFAULT NULL')
        await conn.execute('ALTER TABLE level_role_rewards DROP CONSTRAINT IF EXISTS level_role_rewards_pkey')
        await conn.execute('ALTER TABLE level_role_rewards ADD PRIMARY KEY (guild_id, level_type, level, role_id, condition_role_id)')
    except Exception as e:
        print(f"[Migration] level_role_rewards condition_role_id migration warning: {e}")

    try:
        await conn.execute('ALTER TABLE level_coin_rewards ADD COLUMN IF NOT EXISTS condition_role_id BIGINT DEFAULT NULL')
        await conn.execute('ALTER TABLE level_coin_rewards DROP CONSTRAINT IF EXISTS level_coin_rewards_pkey')
        await conn.execute('ALTER TABLE level_coin_rewards ADD PRIMARY KEY (guild_id, level_type, level, condition_role_id)')
    except Exception as e:
        print(f"[Migration] level_coin_rewards condition_role_id migration warning: {e}")



async def create_level_role_rewards(conn):
    """レベル報酬ロールのテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS level_role_rewards (

                guild_id BIGINT,

                level_type VARCHAR(10),

                level INTEGER,

                role_id BIGINT,

                condition_role_id BIGINT DEFAULT NULL,

                PRIMARY KEY (guild_id, level_type, level, role_id, condition_role_id)

            )

        ''')



async def create_vc_coins(conn):
    """VC 滞在コインの設定と役職別報酬のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS vc_coins_settings (

                guild_id BIGINT PRIMARY KEY,

                is_enabled BOOLEAN NOT NULL DEFAULT FALSE,

                whitelist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',

                blacklist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',

                whitelist_category_ids BIGINT[] NOT NULL DEFAULT '{}',

                blacklist_category_ids BIGINT[] NOT NULL DEFAULT '{}',

                enable_exclude_rank_role BOOLEAN NOT NULL DEFAULT FALSE,

                exclude_rank_role_ids BIGINT[] NOT NULL DEFAULT '{}',

                use_common_reward BOOLEAN NOT NULL DEFAULT TRUE,

                role_scope_per_rule BOOLEAN NOT NULL DEFAULT FALSE,

                stack_multiple_roles BOOLEAN NOT NULL DEFAULT FALSE,

                common_reward_amount INT NOT NULL DEFAULT 100,

                common_reward_interval INT NOT NULL DEFAULT 10

            )

        ''')

    try:
        await conn.execute('ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN NOT NULL DEFAULT FALSE')
    except Exception:
        pass

    for _col_sql in [
        "ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS use_common_reward BOOLEAN NOT NULL DEFAULT TRUE",
        "ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS role_scope_per_rule BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS stack_multiple_roles BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS common_reward_amount INT NOT NULL DEFAULT 100",
        "ALTER TABLE vc_coins_settings ADD COLUMN IF NOT EXISTS common_reward_interval INT NOT NULL DEFAULT 10",
    ]:
        try:
            await conn.execute(_col_sql)
        except Exception:
            pass

    await conn.execute('''
            CREATE TABLE IF NOT EXISTS vc_coins_role_rewards (
                id SERIAL PRIMARY KEY,
                guild_id BIGINT NOT NULL,
                role_id BIGINT NOT NULL,
                reward_amount INT NOT NULL DEFAULT 100,
                reward_interval INT NOT NULL DEFAULT 10,
                is_whitelist_mode BOOLEAN NOT NULL DEFAULT TRUE,
                whitelist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
                blacklist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
                whitelist_category_ids BIGINT[] NOT NULL DEFAULT '{}',
                blacklist_category_ids BIGINT[] NOT NULL DEFAULT '{}'
            )
        ''')



async def create_user_vc_durations(conn):
    """VC 滞在時間のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS user_vc_durations (

                guild_id BIGINT,

                user_id BIGINT,

                category_id BIGINT,

                duration_seconds INTEGER DEFAULT 0,

                PRIMARY KEY (guild_id, user_id, category_id)

            )

        ''')



async def create_level_coin_rewards(conn):
    """レベル報酬コインのテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS level_coin_rewards (

                guild_id BIGINT,

                level_type VARCHAR(10),

                level INTEGER,

                coins INTEGER,

                condition_role_id BIGINT DEFAULT NULL,

                PRIMARY KEY (guild_id, level_type, level, condition_role_id)

            )

        ''')

