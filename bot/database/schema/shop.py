"""ショップのテーブル。"""


async def create_shop_tables(conn):
    """ショップ（設定・商品・所持品）のテーブルと列の追加。"""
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

