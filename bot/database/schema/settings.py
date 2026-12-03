"""サーバー設定・ログ設定・コマンド設定・招待の発行者のテーブル。"""


async def create_bot_settings(conn):
    """サーバー設定（bot_settings）のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS bot_settings (

                guild_id BIGINT,

                setting_key TEXT,

                setting_value TEXT,

                PRIMARY KEY (guild_id, setting_key)

            )

        ''')



async def create_log_settings(conn):
    """ログ送信先の設定のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS log_settings (

                guild_id BIGINT,

                log_type VARCHAR(50),

                channel_id BIGINT,

                is_enabled BOOLEAN DEFAULT TRUE,

                PRIMARY KEY (guild_id, log_type)

            )

        ''')



async def create_command_settings(conn):
    """コマンドの一覧とサーバーごとの有効・無効のテーブル。"""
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



async def create_invite_issuers(conn):
    """招待リンクの発行者のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS invite_issuers (

                guild_id   BIGINT,

                code       TEXT,

                issuer_id  BIGINT NOT NULL,

                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (guild_id, code)

            )

        ''')

