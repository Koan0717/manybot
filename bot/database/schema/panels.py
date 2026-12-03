"""各種パネル（問い合わせ・匿名チャット・チケット・募集掲示板・リアクションロール・常設テンプレート）のテーブル。"""


async def create_inquiry_panels(conn):
    """問い合わせパネルのテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS inquiry_panels (

                channel_id BIGINT PRIMARY KEY,

                mention_role_id BIGINT,

                mention_role_ids BIGINT[]

            )

        ''')



async def migrate_inquiry_and_anonymous_chats(conn):
    """問い合わせパネルと匿名チャットの列の追加。"""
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



async def create_call_board_settings(conn):
    """募集掲示板の設定のテーブル。"""
    await conn.execute('''
            CREATE TABLE IF NOT EXISTS call_board_settings (
                guild_id BIGINT PRIMARY KEY,
                panel_channel_id BIGINT,
                board_channel_id BIGINT,
                vc_category_id BIGINT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')



async def create_anonymous_chats_and_ticket_panels(conn):
    """匿名チャット・自由チケットパネル・パネル申請のテーブル。"""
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



async def create_reaction_roles(conn):
    """リアクションロールのテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS reaction_roles (

                message_id BIGINT,

                emoji TEXT,

                role_id BIGINT,

                PRIMARY KEY (message_id, emoji)

            )

        ''')



async def create_sticky_templates(conn):
    """常設テンプレートのテーブルと列の移行。"""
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
        # ダッシュボードの「テンプレ設定」: サーバーごとの一覧と、テンプレートの上に出す説明パネル（埋め込み）
        await conn.execute('ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS guild_id BIGINT')
        await conn.execute('ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS panel_description TEXT')
        await conn.execute('ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS panel_color TEXT')
        await conn.execute('ALTER TABLE sticky_templates ADD COLUMN IF NOT EXISTS last_panel_message_id BIGINT')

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

