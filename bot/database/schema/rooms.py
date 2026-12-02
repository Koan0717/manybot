"""部屋・自動VC・部屋の料金のテーブル。"""


async def create_rooms(conn):
    """部屋のテーブル。"""
    await conn.execute('''

            CREATE TABLE IF NOT EXISTS rooms (

                channel_id BIGINT PRIMARY KEY,

                owner_id BIGINT,

                room_type TEXT,

                expire_at TIMESTAMP,

                guild_id BIGINT

            )

        ''')



async def create_auto_vc(conn):
    """自動VC（トリガーと設定）のテーブル。"""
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



async def migrate_rooms_trigger_channel(conn):
    """部屋に trigger_channel_id 列を追加。"""
    try:

        await conn.execute('ALTER TABLE rooms ADD COLUMN IF NOT EXISTS trigger_channel_id BIGINT')

    except Exception as e:

        print(f"[Migration] rooms migration warning: {e}")



async def migrate_rooms_guild_and_auto_vc_panel(conn):
    """部屋に guild_id 列、自動VCに show_panel 列を追加。"""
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



async def create_room_prices_and_panels(conn):
    """部屋の料金（既定値の投入を含む）・部屋パネル・ロール別料金のテーブル。"""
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

