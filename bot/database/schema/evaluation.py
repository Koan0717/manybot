"""評価・面接・ランク・自己紹介のテーブル。"""


async def create_evaluation_periods(conn):
    """評価期間のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS evaluation_periods (

                guild_id BIGINT,

                user_id BIGINT,

                PRIMARY KEY (guild_id, user_id),

                start_time TIMESTAMP,

                end_time TIMESTAMP

            )

        ''')



async def create_evaluation_settings(conn):
    """評価の設定のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS evaluation_settings (

                guild_id BIGINT PRIMARY KEY,

                forum_channel_ids BIGINT[],

                self_intro_channel_ids BIGINT[]

            )

        ''')



async def migrate_evaluation_columns(conn):
    """評価の設定・評価期間・評価記録の列の追加と列名の移行（ついでに log_settings・auto_vc_config の列も追加）。"""
    try:

        await conn.execute('ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS forum_channel_ids BIGINT[] DEFAULT \'{}\'')

        await conn.execute('ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS self_intro_channel_ids BIGINT[] DEFAULT \'{}\'')

        await conn.execute('ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN DEFAULT TRUE')

        await conn.execute('ALTER TABLE log_settings ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN DEFAULT TRUE')

        await conn.execute('ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS auto_generate_period BOOLEAN DEFAULT TRUE')

        await conn.execute('ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS auto_fail_on_deadline BOOLEAN DEFAULT FALSE')

        await conn.execute('ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS evaluation_duration_days INT DEFAULT 14')

        await conn.execute('ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS period_button_enabled BOOLEAN DEFAULT FALSE')

        await conn.execute("ALTER TABLE evaluation_settings ADD COLUMN IF NOT EXISTS period_channel_ids BIGINT[] DEFAULT '{}'")

        await conn.execute("ALTER TABLE auto_vc_config ADD COLUMN IF NOT EXISTS is_invite_only BOOLEAN DEFAULT FALSE")

        await conn.execute("ALTER TABLE auto_vc_config ADD COLUMN IF NOT EXISTS invite_visible_role_ids BIGINT[] DEFAULT '{}'")

        await conn.execute("ALTER TABLE auto_vc_config ADD COLUMN IF NOT EXISTS allowed_role_ids BIGINT[] DEFAULT '{}'")

        # evaluation_periods カラム移行 (start_date/end_date -> start_time/end_time, member_id/target_id -> user_id)
        eval_period_renames = [
            ("start_date", "start_time"),
            ("end_date", "end_time"),
            ("member_id", "user_id"),
            ("target_user_id", "user_id"),
            ("target_id", "user_id"),
            ("server_id", "guild_id"),
        ]
        for old_col, new_col in eval_period_renames:
            try:
                await conn.execute(f'ALTER TABLE evaluation_periods RENAME COLUMN {old_col} TO {new_col}')
            except Exception:
                pass

        try:
            await conn.execute('ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS guild_id BIGINT')
            await conn.execute('ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS user_id BIGINT')
            await conn.execute('ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS start_time TIMESTAMP')
            await conn.execute('ALTER TABLE evaluation_periods ADD COLUMN IF NOT EXISTS end_time TIMESTAMP')
        except Exception:
            pass

        # user_evaluations カラム移行
        eval_user_renames = [
            ("user_id", "target_user_id"),
            ("member_id", "target_user_id"),
        ]
        for old_col, new_col in eval_user_renames:
            try:
                await conn.execute(f'ALTER TABLE user_evaluations RENAME COLUMN {old_col} TO {new_col}')
            except Exception:
                pass

    except Exception as e:

        print(f"[Migration] evaluation_settings migration warning: {e}")



async def create_rank_settings(conn):
    """ランクの設定のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS rank_settings (

                guild_id BIGINT PRIMARY KEY,

                whitelist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',

                blacklist_channel_ids BIGINT[] NOT NULL DEFAULT '{}',

                whitelist_category_ids BIGINT[] NOT NULL DEFAULT '{}',

                blacklist_category_ids BIGINT[] NOT NULL DEFAULT '{}',

                enable_exclude_rank_role BOOLEAN NOT NULL DEFAULT FALSE,

                exclude_rank_role_ids BIGINT[] NOT NULL DEFAULT '{}'

            )

        ''')

    try:

        try:

            await conn.execute('ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS enable_exclude_rank_role BOOLEAN NOT NULL DEFAULT FALSE')

        except Exception as e:

            pass

        try:

            await conn.execute('ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS exclude_rank_role_ids BIGINT[] NOT NULL DEFAULT \'{}\'')

        except Exception as e:

            pass

        try:

            await conn.execute('ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS ephemeral_rank_commands BOOLEAN NOT NULL DEFAULT FALSE')

        except Exception as e:

            pass

        await conn.execute('ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS whitelist_category_ids BIGINT[] NOT NULL DEFAULT \'{}\'')

    except Exception as e:

        print(f"[Migration] rank_settings migration warning: {e}")

    try:

        await conn.execute('ALTER TABLE rank_settings ADD COLUMN IF NOT EXISTS blacklist_category_ids BIGINT[] NOT NULL DEFAULT \'{}\'')

    except Exception as e:

        print(f"[Migration] rank_settings migration warning: {e}")



async def create_interview_and_evaluation_logs(conn):
    """面接官の記録と評価の記録のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS interviewer_logs (

                interviewer_id BIGINT,

                target_user_id BIGINT,

                guild_id BIGINT,

                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (interviewer_id, target_user_id)

            )

        ''')

    await conn.execute('''

            CREATE TABLE IF NOT EXISTS interviewer_stats (

                guild_id BIGINT,

                interviewer_id BIGINT,

                total_handled INTEGER DEFAULT 0,

                PRIMARY KEY (guild_id, interviewer_id)

            )

        ''')

    await conn.execute('''

            CREATE TABLE IF NOT EXISTS user_evaluations (

                id SERIAL PRIMARY KEY,

                guild_id BIGINT,

                target_user_id BIGINT,

                evaluator_id BIGINT,

                result TEXT,

                created_at TIMESTAMP

            )

        ''')



async def create_self_intro_settings(conn):
    """自己紹介のロール設定と歓迎メッセージのテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS self_intro_role_settings (

                guild_id            BIGINT PRIMARY KEY,

                channel_id          BIGINT,

                welcome_channel_id  BIGINT,

                role_id             BIGINT,

                template            TEXT,

                is_enabled          BOOLEAN DEFAULT TRUE

            )

        ''')

    # 自己紹介チャンネルを複数設定できるようにする（channel_id は1つ目。以前の設定との互換用）

    await conn.execute("ALTER TABLE self_intro_role_settings ADD COLUMN IF NOT EXISTS channel_ids BIGINT[] DEFAULT '{}'")

    # チャンネルごとの追加ロール

    await conn.execute("ALTER TABLE self_intro_role_settings ADD COLUMN IF NOT EXISTS channel_roles_enabled BOOLEAN DEFAULT FALSE")

    await conn.execute("ALTER TABLE self_intro_role_settings ADD COLUMN IF NOT EXISTS channel_roles JSONB DEFAULT '[]'::jsonb")

    await conn.execute('''

            CREATE TABLE IF NOT EXISTS self_intro_welcome_messages (

                guild_id    BIGINT,

                user_id     BIGINT,

                message_id  BIGINT,

                channel_id  BIGINT,

                PRIMARY KEY (guild_id, user_id)

            )

        ''')

