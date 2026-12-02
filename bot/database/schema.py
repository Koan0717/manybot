"""テーブル作成とマイグレーション。"""

from .core import get_all_configured_pools, get_master_pool
from .antigrief import migrate_legacy_ng_keywords


class _ResilientConn:
    """
    setup_db_schema() は数十個E CREATE TABLE / ALTER TABLE を頁Eに実行するが、E
    途中の1斁E例外を投げると(型不一致・ロチE・権限エラーなど)、後続E
    チEEブル作EめEラム追加マイグレーションが一刁E行されずに関数全体が
    そこで止まってしまぁE題があった、E

    こEラチEーは conn.execute() の呼び出しだけを横取りし、失敗してめE
    警告を出して次の斁E進めるようにする。setup_db_schema() 本体ESQLは
    一刁E更せず、安E性だけを底上げする、E
    """

    def __init__(self, conn):
        self._conn = conn

    async def execute(self, query, *args, **kwargs):
        try:
            return await self._conn.execute(query, *args, **kwargs)
        except Exception as e:
            preview = " ".join(query.split())[:100]
            print(f"[Schema] Statement failed, continuing with next: {preview}... ({e})")
            return None

    def __getattr__(self, name):
        return getattr(self._conn, name)


async def setup_db_schema(p):

    async with p.acquire() as raw_conn:

        conn = _ResilientConn(raw_conn)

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

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS rooms (

                channel_id BIGINT PRIMARY KEY,

                owner_id BIGINT,

                room_type TEXT,

                expire_at TIMESTAMP,

                guild_id BIGINT

            )

        ''')

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS evaluation_periods (

                guild_id BIGINT,

                user_id BIGINT,

                PRIMARY KEY (guild_id, user_id),

                start_time TIMESTAMP,

                end_time TIMESTAMP

            )

        ''')

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS auto_vc_triggers (

                channel_id BIGINT PRIMARY KEY

            )

        ''')

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS auto_vc_config (

                channel_id BIGINT PRIMARY KEY,

                base_name TEXT DEFAULT '',

                allow_rename BOOLEAN DEFAULT TRUE,

                include_owner_name BOOLEAN DEFAULT TRUE,

                use_numbering BOOLEAN DEFAULT FALSE,

                allow_limit_change BOOLEAN DEFAULT TRUE,

                show_panel BOOLEAN DEFAULT TRUE,

                is_invite_only BOOLEAN DEFAULT FALSE,

                invite_visible_role_ids BIGINT[] DEFAULT '{}',

                allowed_role_ids BIGINT[] DEFAULT '{}'

            )

        ''')

        # VCトリガーで作ったVCで画面共有を許可するか（ダッシュボードのVCトリガー設定）

        await conn.execute('ALTER TABLE auto_vc_config ADD COLUMN IF NOT EXISTS allow_stream BOOLEAN DEFAULT TRUE')

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS inquiry_panels (

                channel_id BIGINT PRIMARY KEY,

                mention_role_id BIGINT,

                mention_role_ids BIGINT[]

            )

        ''')

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS bot_settings (

                guild_id BIGINT,

                setting_key TEXT,

                setting_value TEXT,

                PRIMARY KEY (guild_id, setting_key)

            )

        ''')

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS antigrief_settings (

                guild_id BIGINT PRIMARY KEY,

                target_category_ids BIGINT[],

                target_channel_ids BIGINT[],

                exempt_role_ids BIGINT[]

            )

        ''')

        try:

            await conn.execute('ALTER TABLE inquiry_panels ADD COLUMN IF NOT EXISTS mention_role_ids BIGINT[]')

        except Exception as e:

            print(f"[Migration] inquiry_panels migration warning: {e}")


        try:

            await conn.execute('ALTER TABLE anonymous_chats ADD COLUMN IF NOT EXISTS panel_channel_id BIGINT')
            await conn.execute('ALTER TABLE anonymous_chats ADD COLUMN IF NOT EXISTS dest_channel_id BIGINT')
            # ダチEュボEチENext.js)側が過去に channel_id/guild_id とぁE別スキーマで
            # こEチEEブルをEに作ってしまってぁEケースがあり、その場吁E
            # panel_channel_id には一意制紁E付いてぁEぁEめE
            # INSERT ... ON CONFLICT (panel_channel_id) が失敗する。ここで補強する、E
            try:
                await conn.execute('ALTER TABLE anonymous_chats ADD CONSTRAINT anonymous_chats_panel_channel_id_key UNIQUE (panel_channel_id)')
            except Exception:
                pass  # 既に制紁Eある場合EそEまま無要E

        except Exception as e:

            print(f"[Migration] anonymous_chats migration warning: {e}")


        try:

            await conn.execute('ALTER TABLE rooms ADD COLUMN IF NOT EXISTS trigger_channel_id BIGINT')

        except Exception as e:

            print(f"[Migration] rooms migration warning: {e}")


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


        try:

            # 複数ギルドが同一DBを共有する構成では guild_id が無いと
            # 「他サーバーで作った部屋」まで重複判定に引っかかってしまうため追加
            await conn.execute('ALTER TABLE rooms ADD COLUMN IF NOT EXISTS guild_id BIGINT')

            await conn.execute('CREATE INDEX IF NOT EXISTS rooms_owner_guild_idx ON rooms (owner_id, guild_id)')

        except Exception as e:

            print(f"[Migration] rooms guild_id migration warning: {e}")


        try:

            await conn.execute('ALTER TABLE auto_vc_config ADD COLUMN IF NOT EXISTS show_panel BOOLEAN DEFAULT TRUE')

        except Exception as e:

            print(f"[Migration] auto_vc_config migration warning: {e}")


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

        try:
            await conn.execute('ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS target_category_ids BIGINT[] DEFAULT \'{}\'')
            await conn.execute('ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS target_channel_ids BIGINT[] DEFAULT \'{}\'')
            await conn.execute('ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS exempt_role_ids BIGINT[] DEFAULT \'{}\'')
            await conn.execute('ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS ng_keywords TEXT[] DEFAULT \'{}\'')
            await conn.execute('ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS admin_channel_id BIGINT')
        except Exception as e:
            print(f"[Migration] antigrief_settings migration warning: {e}")

        # BOT導入制限（許可された人以外が入れたBotを処分する）
        try:
            await conn.execute("ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS bot_guard_enabled BOOLEAN NOT NULL DEFAULT FALSE")
            await conn.execute("ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS bot_guard_action TEXT NOT NULL DEFAULT 'kick'")
            await conn.execute("ALTER TABLE antigrief_settings ADD COLUMN IF NOT EXISTS bot_guard_allowed_user_ids BIGINT[] NOT NULL DEFAULT '{}'")
            await conn.execute('''
                CREATE TABLE IF NOT EXISTS antigrief_approved_bots (
                    guild_id BIGINT NOT NULL,
                    bot_id BIGINT NOT NULL,
                    bot_name TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL DEFAULT 'manual',
                    approved_by BIGINT,
                    approved_at TIMESTAMPTZ DEFAULT NOW(),
                    PRIMARY KEY (guild_id, bot_id)
                )
            ''')
        except Exception as e:
            print(f"[Migration] antigrief bot guard migration warning: {e}")

        # NGワードルール（荒らし対策とは別の監視対象・免除設定を持つ）
        try:
            await conn.execute('''
                CREATE TABLE IF NOT EXISTS antigrief_ng_rules (
                    id SERIAL PRIMARY KEY,
                    guild_id BIGINT NOT NULL,
                    name TEXT NOT NULL DEFAULT '',
                    keywords TEXT[] NOT NULL DEFAULT '{}',
                    target_category_ids BIGINT[] NOT NULL DEFAULT '{}',
                    target_channel_ids BIGINT[] NOT NULL DEFAULT '{}',
                    exempt_role_ids BIGINT[] NOT NULL DEFAULT '{}',
                    enabled BOOLEAN NOT NULL DEFAULT TRUE,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                )
            ''')
            await conn.execute('CREATE INDEX IF NOT EXISTS antigrief_ng_rules_guild_idx ON antigrief_ng_rules (guild_id)')
            await migrate_legacy_ng_keywords(conn)
        except Exception as e:
            print(f"[Migration] antigrief_ng_rules migration warning: {e}")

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


        await conn.execute('''
            CREATE TABLE IF NOT EXISTS call_board_settings (
                guild_id BIGINT PRIMARY KEY,
                panel_channel_id BIGINT,
                board_channel_id BIGINT,
                vc_category_id BIGINT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')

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


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS room_prices (

                room_type VARCHAR(20),

                duration INTEGER,

                price INTEGER,

                PRIMARY KEY (room_type, duration)

            )

        ''')

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS room_panels (

                guild_id BIGINT,

                channel_id BIGINT,

                message_id BIGINT,

                panel_type VARCHAR(50) DEFAULT 'inn',

                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (guild_id, panel_type)

            )

        ''')


        await conn.execute('''

            INSERT INTO room_prices (room_type, duration, price) VALUES

            ('宿', 12, 10000),

            ('宿', 24, 15000),

            ('高級宿', 12, 150000),

            ('高級宿', 24, 250000),

            ('カスタムVC', 24, 30000),

            ('ゲームVC', 12, 10000),

            ('ゲームVC', 24, 15000),

            ('賭博VC', 12, 10000),

            ('賭博VC', 24, 15000)

            ON CONFLICT (room_type, duration) DO NOTHING

        ''')

        # 以前の版で文字化けした部屋名のまま登録された行を消す（どの部屋にも当たらず使われない）
        await conn.execute(
            "DELETE FROM room_prices WHERE room_type = ANY($1::text[])",
            ['螳E', '鬮倡E壼EE', '繧E繧E繧E繝\uf8f0VC', '繧E繝ｼ繝\uf8f0VC', '雉ｭ蜊啖C'],
        )


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS role_room_prices (

                role_key TEXT NOT NULL,

                room_type TEXT NOT NULL,

                duration INTEGER NOT NULL,

                price INTEGER NOT NULL,

                PRIMARY KEY (role_key, room_type, duration)

            )

        ''')


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS anonymous_chats (

                panel_channel_id BIGINT PRIMARY KEY,

                dest_channel_id BIGINT

            )

        ''')


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS custom_ticket_panels (

                channel_id BIGINT PRIMARY KEY,

                panel_title TEXT NOT NULL,

                panel_description TEXT NOT NULL,

                button_label TEXT NOT NULL,

                button_emoji TEXT,

                mention_role_ids BIGINT[] NOT NULL,

                target_role_ids BIGINT[] NOT NULL,

                ticket_prefix TEXT NOT NULL,

                panel_type TEXT DEFAULT 'custom_ticket'

            )

        ''')

        try:

            await conn.execute("ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS button_label TEXT DEFAULT 'チケットを作成する'")

            await conn.execute("ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS button_emoji TEXT")

            await conn.execute("ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS target_role_ids BIGINT[] DEFAULT '{}'::BIGINT[]")

            await conn.execute("ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS ticket_prefix TEXT DEFAULT 'ticket'")

            await conn.execute("ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS panel_type TEXT DEFAULT 'custom_ticket'")

        except Exception as e:

            print(f"[Migration] custom_ticket_panels migration warning: {e}")


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS panel_requests (

                id SERIAL PRIMARY KEY,

                guild_id BIGINT,

                channel_id BIGINT,

                panel_type VARCHAR(50),

                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP

            )

        ''')


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS log_settings (

                guild_id BIGINT,

                log_type VARCHAR(50),

                channel_id BIGINT,

                is_enabled BOOLEAN DEFAULT TRUE,

                PRIMARY KEY (guild_id, log_type)

            )

        ''')

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS evaluation_settings (

                guild_id BIGINT PRIMARY KEY,

                forum_channel_ids BIGINT[],

                self_intro_channel_ids BIGINT[]

            )

        ''')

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


        try:

            await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS initial_issued BOOLEAN DEFAULT FALSE')

        except Exception as e:

            print(f"[Migration] users initial_issued migration warning: {e}")


        try:

            await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS evaluation_vc_time INTEGER DEFAULT 0')

        except Exception as e:

            print(f"[Migration] users evaluation_vc_time migration warning: {e}")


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

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS reaction_roles (

                message_id BIGINT,

                emoji TEXT,

                role_id BIGINT,

                PRIMARY KEY (message_id, emoji)

            )

        ''')


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS user_vc_durations (

                guild_id BIGINT,

                user_id BIGINT,

                category_id BIGINT,

                duration_seconds INTEGER DEFAULT 0,

                PRIMARY KEY (guild_id, user_id, category_id)

            )

        ''')


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS sticky_templates (

                channel_id BIGINT PRIMARY KEY,

                title TEXT,

                content TEXT,

                last_message_id BIGINT

            )

        ''')

        try:

            await conn.execute('ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS title TEXT')
            await conn.execute('ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS content TEXT')
            await conn.execute('ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS last_message_id BIGINT')
            await conn.execute('ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS last_text_message_id BIGINT')

        except Exception as e:

            print(f"[Migration] sticky_templates migration warning: {e}")

        # 別の形（channel_ids 列など）で作られていたテーブルでも動くように、
        # このBotが使う channel_id 列と一意制約を足す。元からある列・データには触らない
        try:
            await conn.execute('ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS channel_id BIGINT')
            await conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS sticky_templates_channel_id_key ON sticky_templates (channel_id)')
        except Exception as e:
            print(f"[Migration] sticky_templates channel_id migration warning: {e}")
        # channel_ids が必須（NOT NULL）だと channel_id だけで登録できないので、必須を外す
        try:
            not_null_ids = await conn.fetchval(
                "SELECT is_nullable = 'NO' FROM information_schema.columns "
                "WHERE table_schema = current_schema() AND table_name = 'sticky_templates' AND column_name = 'channel_ids'"
            )
            if not_null_ids:
                await conn.execute('ALTER TABLE sticky_templates ALTER COLUMN channel_ids DROP NOT NULL')
        except Exception as e:
            print(f"[Migration] sticky_templates channel_ids migration warning: {e}")


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS shop_settings (

                guild_id BIGINT PRIMARY KEY,

                employee_role_id BIGINT,

                manager_role_id BIGINT,

                inquiry_mention_role_id BIGINT,

                inquiry_mention_role_ids BIGINT[] DEFAULT '{}'

            )

        ''')


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS shop_items (

                item_id SERIAL PRIMARY KEY,

                guild_id BIGINT,

                name TEXT,

                usage TEXT,

                price INTEGER DEFAULT 0,

                target_role_id BIGINT,

                reward_role_id BIGINT

            )

        ''')

        
        try:

            await conn.execute('ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS target_role_id BIGINT')

            await conn.execute('ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS reward_role_id BIGINT')

            await conn.execute('ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS target_role_ids BIGINT[] DEFAULT \'{}\'')

            await conn.execute('ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS reward_role_ids BIGINT[] DEFAULT \'{}\'')

            # 期限付きロール・評価期間延長の列。ダッシュボードのテーブル作成にしか無く、Bot が先に起動した新しいDBでは作られていなかった

            await conn.execute('ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS duration_days INT')

            await conn.execute('ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS is_eval_extend BOOLEAN DEFAULT FALSE')

            await conn.execute('ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS extend_days INT')

            # Migrate existing data

            await conn.execute("UPDATE shop_items SET target_role_ids = ARRAY[target_role_id] WHERE target_role_id IS NOT NULL AND (target_role_ids IS NULL OR target_role_ids = '{}')")

            await conn.execute("UPDATE shop_items SET reward_role_ids = ARRAY[reward_role_id] WHERE reward_role_id IS NOT NULL AND (reward_role_ids IS NULL OR reward_role_ids = '{}')")

        except Exception as e:

            print(f"[Migration] shop_items migration warning: {e}")


        try:

            await conn.execute('ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS inquiry_mention_role_id BIGINT')

            await conn.execute('ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS inquiry_mention_role_ids BIGINT[] DEFAULT \'{}\'')

            await conn.execute("UPDATE shop_settings SET inquiry_mention_role_ids = ARRAY[inquiry_mention_role_id] WHERE inquiry_mention_role_id IS NOT NULL AND (inquiry_mention_role_ids IS NULL OR inquiry_mention_role_ids = '{}')")

        except Exception as e:

            print(f"[Migration] shop_settings inquiry_mention_role_ids migration warning: {e}")


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS user_items (

                id SERIAL PRIMARY KEY,

                guild_id BIGINT,

                user_id BIGINT,

                item_id INTEGER,

                purchased_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP

            )

        ''')

        # 購入品の有効期限（add_user_item / get_expired_user_items が使う列）

        await conn.execute('ALTER TABLE user_items ADD COLUMN IF NOT EXISTS expire_at TIMESTAMP')

        await conn.execute('ALTER TABLE user_items ADD COLUMN IF NOT EXISTS role_removed BOOLEAN DEFAULT FALSE')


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


        try:

            await conn.execute('ALTER TABLE users ADD COLUMN IF NOT EXISTS event_points INTEGER DEFAULT 0')

        except Exception as e:

            print(f"[Migration] users event_points migration warning: {e}")


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS available_commands (

                command_name TEXT PRIMARY KEY,

                description TEXT,

                category TEXT

            )

        ''')


        await conn.execute('''

            CREATE TABLE IF NOT EXISTS command_settings (

                guild_id BIGINT,

                command_name TEXT,

                is_enabled BOOLEAN,

                PRIMARY KEY (guild_id, command_name)

            )

        ''')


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

        await conn.execute('''

            CREATE TABLE IF NOT EXISTS invite_issuers (

                guild_id   BIGINT,

                code       TEXT,

                issuer_id  BIGINT NOT NULL,

                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (guild_id, code)

            )

        ''')

        try:
            await conn.execute('ALTER TABLE gacha_prizes ADD COLUMN IF NOT EXISTS reward_role_duration_days INTEGER DEFAULT 0')
        except Exception as e:
            print(f"[Migration] gacha_prizes reward_role_duration_days warning: {e}")

        try:
            await conn.execute('ALTER TABLE gacha_settings ADD COLUMN IF NOT EXISTS panel_channel_id BIGINT DEFAULT NULL')
        except Exception as e:
            print(f"[Migration] gacha_settings panel_channel_id warning: {e}")


async def setup_db():

    p = await get_master_pool()

    async with p.acquire() as conn:

        await conn.execute("""

            CREATE TABLE IF NOT EXISTS guild_databases (

                guild_id BIGINT PRIMARY KEY,

                database_url TEXT NOT NULL

            )

        """)

    for p in await get_all_configured_pools():

        await setup_db_schema(p)
