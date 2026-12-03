"""メンバーのデータ（残高・XP・履歴・戦績）のテーブル。"""


async def create_users_and_history(conn):
    """users・送金履歴・ロール履歴のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS users (

                guild_id BIGINT,

                user_id BIGINT,

                PRIMARY KEY (guild_id, user_id),

                balance INTEGER DEFAULT 0,

                last_daily TIMESTAMP,

                chinchiro_count INTEGER DEFAULT 0,

                chinchiro_last_date TEXT,

                chinchiro_daily_bet INTEGER DEFAULT 0,

                tc_xp INTEGER DEFAULT 0,

                tc_level INTEGER DEFAULT 1,

                vc_xp INTEGER DEFAULT 0,

                vc_level INTEGER DEFAULT 1,

                evaluation_vc_time INTEGER DEFAULT 0,

                initial_issued BOOLEAN DEFAULT FALSE,

                event_points INTEGER DEFAULT 0

            )

        ''')

    # 送金履歴（/pay・アクティビティ・Webの送金）。ダッシュボードのメンバー画面で直近の送金を表示する

    await conn.execute('''

            CREATE TABLE IF NOT EXISTS transfer_logs (

                id BIGSERIAL PRIMARY KEY,

                guild_id BIGINT NOT NULL,

                sender_id BIGINT NOT NULL,

                receiver_id BIGINT NOT NULL,

                amount BIGINT NOT NULL,

                source TEXT NOT NULL DEFAULT 'pay',

                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

            )

        ''')

    await conn.execute('CREATE INDEX IF NOT EXISTS idx_transfer_logs_sender ON transfer_logs (guild_id, sender_id, created_at DESC)')

    await conn.execute('CREATE INDEX IF NOT EXISTS idx_transfer_logs_receiver ON transfer_logs (guild_id, receiver_id, created_at DESC)')

    # ロールの付け外しの履歴（cogs/role_history.py）。ダッシュボードの「役職」タブで付与日を表示する

    await conn.execute('''

            CREATE TABLE IF NOT EXISTS role_history (

                id BIGSERIAL PRIMARY KEY,

                guild_id BIGINT NOT NULL,

                user_id BIGINT NOT NULL,

                role_id BIGINT NOT NULL,

                role_name TEXT,

                action TEXT NOT NULL,

                source TEXT NOT NULL DEFAULT 'bot',

                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()

            )

        ''')

    await conn.execute('CREATE INDEX IF NOT EXISTS idx_role_history_user ON role_history (guild_id, user_id, created_at DESC)')



async def create_deleted_user_data(conn):
    """退出したメンバーのデータを保管するテーブル。"""
    try:

        await conn.execute('''

                CREATE TABLE IF NOT EXISTS deleted_user_data (

                    guild_id BIGINT,

                    user_id BIGINT,

                    balance BIGINT DEFAULT 0,

                    tc_xp INTEGER DEFAULT 0,

                    tc_level INTEGER DEFAULT 1,

                    vc_xp INTEGER DEFAULT 0,

                    vc_level INTEGER DEFAULT 1,

                    evaluation_vc_time INTEGER DEFAULT 0,

                    event_points INTEGER DEFAULT 0,

                    initial_issued BOOLEAN DEFAULT FALSE,

                    deleted_at TIMESTAMP,

                    PRIMARY KEY (guild_id, user_id)

                )

            ''')

    except Exception as e:

        print(f"[Migration] deleted_user_data migration warning: {e}")



async def migrate_users_columns(conn):
    """古い users テーブルへの列の追加。"""
    try:
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS guild_id BIGINT')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS balance INTEGER DEFAULT 0')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS chinchiro_count INTEGER DEFAULT 0')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS chinchiro_last_date TEXT')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS chinchiro_daily_bet INTEGER DEFAULT 0')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS tc_xp INTEGER DEFAULT 0')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS tc_level INTEGER DEFAULT 1')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS vc_xp INTEGER DEFAULT 0')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS vc_level INTEGER DEFAULT 1')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS evaluation_vc_time INTEGER DEFAULT 0')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS initial_issued BOOLEAN DEFAULT FALSE')
        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS event_points INTEGER DEFAULT 0')
        await conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS users_guild_user_idx ON users (guild_id, user_id)')
    except Exception as e:
        print(f"[Migration] users migration warning: {e}")



async def migrate_users_initial_and_vc_time(conn):
    """users に initial_issued・evaluation_vc_time 列を追加。"""
    try:

        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS initial_issued BOOLEAN DEFAULT FALSE')

    except Exception as e:

        print(f"[Migration] users initial_issued migration warning: {e}")

    try:

        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS evaluation_vc_time INTEGER DEFAULT 0')

    except Exception as e:

        print(f"[Migration] users evaluation_vc_time migration warning: {e}")



async def migrate_users_event_points(conn):
    """users に event_points 列を追加。"""
    try:

        await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS event_points INTEGER DEFAULT 0')

    except Exception as e:

        print(f"[Migration] users event_points migration warning: {e}")



async def create_user_game_stats(conn):
    """ゲームの戦績のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS user_game_stats (

                guild_id     BIGINT,

                user_id      BIGINT,

                game_type    TEXT,

                plays        INTEGER DEFAULT 0,

                wins         INTEGER DEFAULT 0,

                losses       INTEGER DEFAULT 0,

                draws        INTEGER DEFAULT 0,

                total_bet    BIGINT DEFAULT 0,

                total_payout BIGINT DEFAULT 0,

                net_profit   BIGINT DEFAULT 0,

                max_win      BIGINT DEFAULT 0,

                extra_data   JSONB DEFAULT '{}'::jsonb,

                updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (guild_id, user_id, game_type)

            )

        ''')

