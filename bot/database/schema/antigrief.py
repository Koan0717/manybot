"""荒らし対策のテーブル。"""
from ..antigrief import migrate_legacy_ng_keywords


async def create_antigrief_settings(conn):
    """荒らし対策の設定のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS antigrief_settings (

                guild_id BIGINT PRIMARY KEY,

                target_category_ids BIGINT[],

                target_channel_ids BIGINT[],

                exempt_role_ids BIGINT[]

            )

        ''')



async def migrate_antigrief(conn):
    """荒らし対策の列の追加と NG ルールのテーブル。"""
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

