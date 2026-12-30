"""問い合わせ・匿名チャット・チケット・固定メッセージ・リアクションロール・自己紹介・通話募集・招待リンクのパネル。"""
import json

from .core import get_all_configured_pools, get_pool


async def add_inquiry_panel(channel_id: int, mention_role_ids: list[int]):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO inquiry_panels (channel_id, mention_role_ids) 

            VALUES ($1, $2) 

            ON CONFLICT (channel_id) 

            DO UPDATE SET mention_role_ids = $2

        ''', channel_id, mention_role_ids)


async def get_inquiry_panel_roles(channel_id: int) -> list[int]:

    p = await get_pool()

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT mention_role_ids, mention_role_id FROM inquiry_panels WHERE channel_id = $1', channel_id)

        if row:

            if row['mention_role_ids'] is not None:

                return row['mention_role_ids']

            elif row['mention_role_id'] is not None:

                return [row['mention_role_id']]

        return []


async def remove_inquiry_panel(channel_id: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('DELETE FROM inquiry_panels WHERE channel_id = $1', channel_id)


async def add_anonymous_chat(panel_channel_id: int, dest_channel_id: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO anonymous_chats (panel_channel_id, dest_channel_id) 

            VALUES ($1, $2) 

            ON CONFLICT (panel_channel_id) 

            DO UPDATE SET dest_channel_id = $2

        ''', panel_channel_id, dest_channel_id)


async def get_anonymous_chat(panel_channel_id: int) -> int:

    p = await get_pool()

    async with p.acquire() as conn:

        row = await conn.fetchrow('SELECT dest_channel_id FROM anonymous_chats WHERE panel_channel_id = $1', panel_channel_id)

        return row['dest_channel_id'] if row else None


async def remove_anonymous_chat(channel_id: int):

    p = await get_pool()

    async with p.acquire() as conn:

        await conn.execute('DELETE FROM anonymous_chats WHERE panel_channel_id = $1 OR dest_channel_id = $1', channel_id)


async def get_panel_channel_by_dest(dest_channel_id: int) -> list[int]:

    p = await get_pool()

    async with p.acquire() as conn:

        rows = await conn.fetch('SELECT panel_channel_id FROM anonymous_chats WHERE dest_channel_id = $1', dest_channel_id)

        return [r['panel_channel_id'] for r in rows]


_ticket_schema_ready = set()


async def _ensure_ticket_panel_schema(p):
    """1チャンネルに複数パネルを置けるよう、パネルIDの付与とチャンネルの一意制約の撤廃を行う(冪等)。"""
    if id(p) in _ticket_schema_ready:
        return
    ok = True
    try:
        async with p.acquire() as conn:
            for sql in (
                "ALTER TABLE panel_requests ADD COLUMN IF NOT EXISTS panel_id BIGINT",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS guild_id BIGINT",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS id SERIAL",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS staff_role_ids BIGINT[] DEFAULT '{}'::BIGINT[]",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS forum_post_title TEXT",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS forum_post_content TEXT",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS output_channel_id BIGINT",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS survey_questions JSONB DEFAULT '[]'::jsonb",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS single_response_only BOOLEAN DEFAULT FALSE",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_payment_enabled BOOLEAN DEFAULT FALSE",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_first_free_enabled BOOLEAN DEFAULT FALSE",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_price_mode TEXT DEFAULT 'uniform'",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_default_price INTEGER DEFAULT 0",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_staff_prices JSONB DEFAULT '{}'::jsonb",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_price_items JSONB DEFAULT '[]'::jsonb",
                "ALTER TABLE custom_ticket_panels ADD COLUMN IF NOT EXISTS stamp_staff_item_prices JSONB DEFAULT '{}'::jsonb",
                "ALTER TABLE custom_ticket_panels DROP CONSTRAINT IF EXISTS custom_ticket_panels_pkey",
                "DROP INDEX IF EXISTS idx_custom_ticket_panels_channel_id",
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_custom_ticket_panels_id ON custom_ticket_panels (id)",
                """CREATE TABLE IF NOT EXISTS survey_ticket_responses (
                    id SERIAL PRIMARY KEY,
                    panel_id INT NOT NULL,
                    guild_id BIGINT NOT NULL,
                    user_id BIGINT NOT NULL,
                    user_name TEXT NOT NULL DEFAULT '',
                    user_display_name TEXT NOT NULL DEFAULT '',
                    answers JSONB NOT NULL DEFAULT '{}'::jsonb,
                    questions_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
                    output_channel_id BIGINT,
                    output_message_id BIGINT,
                    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )""",
                "CREATE INDEX IF NOT EXISTS idx_survey_ticket_responses_panel_id ON survey_ticket_responses (panel_id, submitted_at DESC)",
                "CREATE INDEX IF NOT EXISTS idx_survey_ticket_responses_panel_user ON survey_ticket_responses (panel_id, user_id)",
                """CREATE TABLE IF NOT EXISTS stamp_ticket_usages (
                    id SERIAL PRIMARY KEY,
                    guild_id BIGINT NOT NULL,
                    user_id BIGINT NOT NULL,
                    panel_id BIGINT,
                    staff_user_id BIGINT,
                    price_paid INTEGER NOT NULL DEFAULT 0,
                    used_first_free BOOLEAN NOT NULL DEFAULT FALSE,
                    channel_id BIGINT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )""",
                "ALTER TABLE stamp_ticket_usages ADD COLUMN IF NOT EXISTS item_id TEXT",
                "ALTER TABLE stamp_ticket_usages ADD COLUMN IF NOT EXISTS item_name TEXT",
                "CREATE INDEX IF NOT EXISTS idx_stamp_ticket_usages_guild_user ON stamp_ticket_usages (guild_id, user_id)",
            ):
                try:
                    await conn.execute(sql)
                except Exception as e:
                    ok = False
                    print(f"[Migration] custom_ticket_panels schema warning ({sql}): {e}")
    except Exception as e:
        ok = False
        print(f"[Migration] custom_ticket_panels schema check failed: {e}")
    if ok:
        _ticket_schema_ready.add(id(p))


async def save_custom_ticket_panel(guild_id: int, channel_id: int, panel_title: str, panel_description: str, button_label: str = "チケットを作成する", button_emoji: str = None, mention_role_ids: list[int] = None, target_role_ids: list[int] = None, ticket_prefix: str = "ticket", panel_type: str = "custom_ticket", panel_id: int = None, staff_role_ids: list[int] = None) -> int:
    """パネルを保存してそのIDを返す。panel_id指定なら更新、未指定なら同じチャンネルでも新規追加する。"""
    mention_role_ids = mention_role_ids or []
    target_role_ids = target_role_ids or []
    staff_role_ids = staff_role_ids or []

    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        if panel_id is not None:
            updated = await conn.fetchval('''
                UPDATE custom_ticket_panels SET
                    panel_title = $2,
                    panel_description = $3,
                    button_label = $4,
                    button_emoji = $5,
                    mention_role_ids = $6,
                    target_role_ids = $7,
                    ticket_prefix = $8,
                    panel_type = $9,
                    staff_role_ids = $11
                WHERE id = $1 AND (guild_id = $10 OR guild_id IS NULL)
                RETURNING id
            ''', panel_id, panel_title, panel_description, button_label, button_emoji, mention_role_ids, target_role_ids, ticket_prefix, panel_type, guild_id, staff_role_ids)
            if updated is not None:
                return updated

        return await conn.fetchval('''
            INSERT INTO custom_ticket_panels (
                guild_id, channel_id, panel_title, panel_description, button_label, button_emoji, mention_role_ids, target_role_ids, ticket_prefix, panel_type, staff_role_ids
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING id
        ''', guild_id, channel_id, panel_title, panel_description, button_label, button_emoji, mention_role_ids, target_role_ids, ticket_prefix, panel_type, staff_role_ids)


async def get_custom_ticket_panel(guild_id: int, channel_id: int, panel_id: int = None) -> dict:
    """panel_id指定ならそのパネル、未指定(旧ボタン)ならそのチャンネルで最も古いパネルを返す。"""
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        if panel_id is not None:
            row = await conn.fetchrow('''
                SELECT id, panel_title, panel_description, button_label, button_emoji, mention_role_ids, target_role_ids, ticket_prefix, panel_type, staff_role_ids, forum_post_title, forum_post_content, output_channel_id, survey_questions, single_response_only, stamp_payment_enabled, stamp_first_free_enabled, stamp_price_mode, stamp_default_price, stamp_staff_prices, stamp_price_items, stamp_staff_item_prices
                FROM custom_ticket_panels
                WHERE id = $1
            ''', panel_id)
        else:
            row = await conn.fetchrow('''
                SELECT id, panel_title, panel_description, button_label, button_emoji, mention_role_ids, target_role_ids, ticket_prefix, panel_type, staff_role_ids, forum_post_title, forum_post_content, output_channel_id, survey_questions, single_response_only, stamp_payment_enabled, stamp_first_free_enabled, stamp_price_mode, stamp_default_price, stamp_staff_prices, stamp_price_items, stamp_staff_item_prices
                FROM custom_ticket_panels
                WHERE channel_id = $1
                ORDER BY id ASC
                LIMIT 1
            ''', channel_id)

        if row:
            raw_questions = row["survey_questions"]
            if isinstance(raw_questions, str):
                try:
                    raw_questions = json.loads(raw_questions)
                except Exception:
                    raw_questions = []
            questions = [q for q in (raw_questions or []) if isinstance(q, dict)]
            return {
                "id": row["id"],
                "panel_title": row["panel_title"],
                "panel_description": row["panel_description"],
                "button_label": row["button_label"],
                "button_emoji": row["button_emoji"],
                "mention_role_ids": row["mention_role_ids"] or [],
                "target_role_ids": row["target_role_ids"] or [],
                "staff_role_ids": row["staff_role_ids"] or [],
                "ticket_prefix": row["ticket_prefix"] or "ticket",
                "panel_type": row["panel_type"] or "custom_ticket",
                "forum_post_title": row["forum_post_title"] or "",
                "forum_post_content": row["forum_post_content"] or "",
                "output_channel_id": row["output_channel_id"],
                "survey_questions": questions,
                "single_response_only": bool(row["single_response_only"]),
                "stamp_payment_enabled": bool(row["stamp_payment_enabled"]),
                "stamp_first_free_enabled": bool(row["stamp_first_free_enabled"]),
                "stamp_price_mode": "per_staff" if row["stamp_price_mode"] == "per_staff" else "uniform",
                "stamp_default_price": max(0, int(row["stamp_default_price"] or 0)),
                "stamp_staff_prices": _parse_stamp_staff_prices(row["stamp_staff_prices"]),
                "stamp_price_items": _parse_stamp_price_items(row["stamp_price_items"]),
                "stamp_staff_item_prices": _parse_stamp_staff_item_prices(row["stamp_staff_item_prices"]),
            }

        return None




def _parse_stamp_staff_prices(raw) -> dict[str, int]:
    """スタンプチケットの担当者ごと料金マップ {user_id: price} を正規化する。"""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            return {}
    if not isinstance(raw, dict):
        return {}
    out: dict[str, int] = {}
    for k, v in raw.items():
        sid = str(k).strip()
        if not sid.isdigit():
            continue
        try:
            price = int(v)
        except (TypeError, ValueError):
            continue
        if price >= 0:
            out[sid] = price
    return out


def _parse_stamp_price_items(raw) -> list[dict]:
    """スタンプチケットの制作項目リスト [{id, name, price, first_free_eligible}] を正規化する。"""
    import re
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            return []
    if not isinstance(raw, list):
        return []
    items: list[dict] = []
    used_ids: set[str] = set()
    for i, entry in enumerate(raw):
        if len(items) >= 25:
            break
        if not isinstance(entry, dict):
            continue
        name = str(entry.get("name") or "").strip()[:80]
        if not name:
            continue
        raw_id = str(entry.get("id") or "")
        base = raw_id if re.fullmatch(r"[A-Za-z0-9_-]{1,40}", raw_id) else f"item_{i + 1}"
        unique_id = base
        suffix = 1
        while unique_id in used_ids:
            tag = f"_{suffix}"
            suffix += 1
            unique_id = f"{base[:40 - len(tag)]}{tag}"
        used_ids.add(unique_id)
        try:
            price = max(0, int(float(entry.get("price") or 0)))
        except (TypeError, ValueError):
            price = 0
        items.append({
            "id": unique_id,
            "name": name,
            "price": price,
            "first_free_eligible": entry.get("first_free_eligible", True) is not False,
        })
    return items


def _parse_stamp_staff_item_prices(raw) -> dict[str, dict[str, int]]:
    """スタンプチケットの担当者×項目ごと料金マップ {user_id: {item_id: price}} を正規化する。"""
    import re
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            return {}
    if not isinstance(raw, dict):
        return {}
    out: dict[str, dict[str, int]] = {}
    for raw_staff_id, item_map in raw.items():
        staff_id = str(raw_staff_id).strip()
        if not staff_id.isdigit() or not isinstance(item_map, dict):
            continue
        parsed_items: dict[str, int] = {}
        for raw_item_id, val in item_map.items():
            item_id = str(raw_item_id).strip()
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", item_id):
                continue
            if val is None or val == "" or isinstance(val, bool):
                continue
            try:
                price = int(float(val))
            except (TypeError, ValueError):
                continue
            if price >= 0:
                parsed_items[item_id] = price
        if parsed_items:
            out[staff_id] = parsed_items
    return out


async def get_stamp_ticket_panel(guild_id: int, channel_id: int = None) -> dict | None:
    """スタンプチケットパネルの料金設定を取得する。channel_id優先、なければギルド内の最新stampパネル。"""
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        row = None
        if channel_id is not None:
            row = await conn.fetchrow('''
                SELECT id, panel_title, panel_description, button_label, button_emoji,
                       mention_role_ids, target_role_ids, ticket_prefix, panel_type,
                       staff_role_ids, stamp_payment_enabled, stamp_first_free_enabled,
                       stamp_price_mode, stamp_default_price, stamp_staff_prices,
                       stamp_price_items, stamp_staff_item_prices
                FROM custom_ticket_panels
                WHERE channel_id = $1 AND panel_type IN ('stamp', 'stamp_req', 'emblem_req')
                ORDER BY id DESC
                LIMIT 1
            ''', channel_id)
        if row is None:
            row = await conn.fetchrow('''
                SELECT id, panel_title, panel_description, button_label, button_emoji,
                       mention_role_ids, target_role_ids, ticket_prefix, panel_type,
                       staff_role_ids, stamp_payment_enabled, stamp_first_free_enabled,
                       stamp_price_mode, stamp_default_price, stamp_staff_prices,
                       stamp_price_items, stamp_staff_item_prices
                FROM custom_ticket_panels
                WHERE guild_id = $1 AND panel_type IN ('stamp', 'stamp_req', 'emblem_req')
                ORDER BY id DESC
                LIMIT 1
            ''', guild_id)
        if not row:
            return None
        return {
            "id": row["id"],
            "panel_title": row["panel_title"],
            "panel_description": row["panel_description"],
            "button_label": row["button_label"],
            "button_emoji": row["button_emoji"],
            "mention_role_ids": row["mention_role_ids"] or [],
            "target_role_ids": row["target_role_ids"] or [],
            "staff_role_ids": row["staff_role_ids"] or [],
            "ticket_prefix": row["ticket_prefix"] or "stamp",
            "panel_type": row["panel_type"] or "stamp",
            "stamp_payment_enabled": bool(row["stamp_payment_enabled"]),
            "stamp_first_free_enabled": bool(row["stamp_first_free_enabled"]),
            "stamp_price_mode": "per_staff" if row["stamp_price_mode"] == "per_staff" else "uniform",
            "stamp_default_price": max(0, int(row["stamp_default_price"] or 0)),
            "stamp_staff_prices": _parse_stamp_staff_prices(row["stamp_staff_prices"]),
            "stamp_price_items": _parse_stamp_price_items(row["stamp_price_items"]),
            "stamp_staff_item_prices": _parse_stamp_staff_item_prices(row["stamp_staff_item_prices"]),
        }


async def has_used_stamp_ticket(guild_id: int, user_id: int) -> bool:
    """サーバー内でスタンプチケットを作成したことがあるかを返す。"""
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        found = await conn.fetchval(
            'SELECT 1 FROM stamp_ticket_usages WHERE guild_id = $1 AND user_id = $2 LIMIT 1',
            guild_id, user_id,
        )
        return bool(found)


async def claim_stamp_ticket_first_free(
    guild_id: int,
    user_id: int,
    panel_id: int | None = None,
    staff_user_id: int | None = None,
    item_id: str | None = None,
    item_name: str | None = None,
) -> int | None:
    """初回無料枠を排他ロック付きで確保する。使用済みなら None を返す。"""
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        async with conn.transaction():
            await conn.execute(
                "SELECT pg_advisory_xact_lock(hashtext($1))",
                f"stamp_ticket:{guild_id}:{user_id}",
            )
            already = await conn.fetchval(
                'SELECT 1 FROM stamp_ticket_usages WHERE guild_id = $1 AND user_id = $2 LIMIT 1',
                guild_id, user_id,
            )
            if already:
                return None
            return await conn.fetchval(
                '''INSERT INTO stamp_ticket_usages (
                       guild_id, user_id, panel_id, staff_user_id, price_paid, used_first_free, item_id, item_name
                   ) VALUES ($1, $2, $3, $4, 0, TRUE, $5, $6)
                   RETURNING id''',
                guild_id, user_id, panel_id, staff_user_id, item_id, item_name,
            )


async def record_stamp_ticket_usage(
    guild_id: int,
    user_id: int,
    panel_id: int | None = None,
    staff_user_id: int | None = None,
    price_paid: int = 0,
    used_first_free: bool = False,
    channel_id: int | None = None,
    item_id: str | None = None,
    item_name: str | None = None,
) -> int:
    """スタンプチケットの作成履歴を記録してIDを返す。"""
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        return await conn.fetchval(
            '''INSERT INTO stamp_ticket_usages (
                   guild_id, user_id, panel_id, staff_user_id, price_paid, used_first_free, channel_id, item_id, item_name
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
               RETURNING id''',
            guild_id, user_id, panel_id, staff_user_id, price_paid, used_first_free, channel_id, item_id, item_name,
        )


async def update_stamp_ticket_usage_channel(guild_id: int, usage_id: int, channel_id: int) -> None:
    """確保済みのスタンプチケット利用履歴に作成チャンネルIDを紐づける。"""
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        await conn.execute(
            'UPDATE stamp_ticket_usages SET channel_id = $2 WHERE id = $1 AND guild_id = $3',
            usage_id, channel_id, guild_id,
        )


async def delete_stamp_ticket_usage(guild_id: int, usage_id: int) -> None:
    """チケット作成失敗時に確保済みの初回無料履歴を取り消す。"""
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        await conn.execute(
            'DELETE FROM stamp_ticket_usages WHERE id = $1 AND guild_id = $2',
            usage_id, guild_id,
        )


async def remove_custom_ticket_panel(guild_id: int, channel_id: int, panel_id: int = None):
    """panel_id指定ならそのパネルのみ、未指定ならそのチャンネルのパネルをすべて削除する。"""
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        if panel_id is not None:
            await conn.execute('DELETE FROM survey_ticket_responses WHERE panel_id = $1', panel_id)
            await conn.execute('DELETE FROM custom_ticket_panels WHERE id = $1', panel_id)
        else:
            await conn.execute(
                'DELETE FROM survey_ticket_responses WHERE panel_id IN (SELECT id FROM custom_ticket_panels WHERE channel_id = $1)',
                channel_id,
            )
            await conn.execute('DELETE FROM custom_ticket_panels WHERE channel_id = $1', channel_id)


async def has_survey_ticket_response(guild_id: int, panel_id: int, user_id: int) -> bool:
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        found = await conn.fetchval(
            'SELECT 1 FROM survey_ticket_responses WHERE panel_id = $1 AND user_id = $2 LIMIT 1',
            panel_id, user_id,
        )
        return bool(found)


async def create_survey_ticket_response(
    guild_id: int,
    panel_id: int,
    user_id: int,
    user_name: str,
    user_display_name: str,
    answers: dict,
    questions_snapshot: list,
    single_response_only: bool = False,
) -> int | None:
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        async with conn.transaction():
            if single_response_only:
                await conn.execute(
                    "SELECT pg_advisory_xact_lock(hashtext($1))",
                    f"survey_ticket:{panel_id}:{user_id}",
                )
                already = await conn.fetchval(
                    'SELECT 1 FROM survey_ticket_responses WHERE panel_id = $1 AND user_id = $2 LIMIT 1',
                    panel_id, user_id,
                )
                if already:
                    return None
            return await conn.fetchval(
                '''INSERT INTO survey_ticket_responses (
                       panel_id, guild_id, user_id, user_name, user_display_name, answers, questions_snapshot
                   ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)
                   RETURNING id''',
                panel_id,
                guild_id,
                user_id,
                user_name,
                user_display_name,
                json.dumps(answers, ensure_ascii=False),
                json.dumps(questions_snapshot, ensure_ascii=False),
            )


async def update_survey_ticket_response_message(
    guild_id: int,
    response_id: int,
    output_channel_id: int,
    output_message_id: int,
):
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        await conn.execute(
            'UPDATE survey_ticket_responses SET output_channel_id = $2, output_message_id = $3 WHERE id = $1 AND guild_id = $4',
            response_id, output_channel_id, output_message_id, guild_id,
        )


async def delete_survey_ticket_response(guild_id: int, response_id: int):
    p = await get_pool(guild_id)
    await _ensure_ticket_panel_schema(p)
    async with p.acquire() as conn:
        await conn.execute(
            'DELETE FROM survey_ticket_responses WHERE id = $1 AND guild_id = $2',
            response_id, guild_id,
        )


async def get_panel_requests(guild_ids: list[int] = None) -> list[dict]:

    pools = await get_all_configured_pools()

    all_requests = []

    for p in pools:

        await _ensure_ticket_panel_schema(p)

        try:

            async with p.acquire() as conn:

                if guild_ids is not None:

                    rows = await conn.fetch('SELECT id, guild_id, channel_id, panel_type, panel_id FROM panel_requests WHERE guild_id = ANY($1::bigint[]) ORDER BY created_at ASC LIMIT 10', guild_ids)

                else:

                    rows = await conn.fetch('SELECT id, guild_id, channel_id, panel_type, panel_id FROM panel_requests ORDER BY created_at ASC LIMIT 10')

                all_requests.extend([dict(row) for row in rows])

        except Exception as e:

            pass

    return all_requests


async def delete_panel_request(request_id: int, guild_id: int):

    pools = await get_all_configured_pools()

    for p in pools:

        try:

            async with p.acquire() as conn:

                await conn.execute('DELETE FROM panel_requests WHERE id = $1', request_id)

        except Exception:

            pass


_STICKY_COLUMNS = (
    "guild_id, title, content, panel_description, panel_color, "
    "last_message_id, last_text_message_id, last_panel_message_id"
)


async def get_sticky_template(channel_id: int, guild_id: int = None) -> dict:
    """チャンネルの固定テンプレート。title / panel_description / panel_color は説明パネル（埋め込み）の内容。"""

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        row = await conn.fetchrow(f'SELECT {_STICKY_COLUMNS} FROM sticky_templates WHERE channel_id = $1', channel_id)

        if row:

            return {

                "guild_id": row["guild_id"],

                "title": row["title"],

                "content": row["content"],

                "panel_description": row["panel_description"],

                "panel_color": row["panel_color"],

                "last_message_id": row["last_message_id"],

                "last_text_message_id": row["last_text_message_id"],

                "last_panel_message_id": row["last_panel_message_id"],

            }

        return None


async def save_sticky_template(channel_id: int, content: str, title: str = None, guild_id: int = None):
    """テンプレートの文面を保存する（コマンドから）。説明パネルの設定はそのまま残す。"""

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO sticky_templates (channel_id, guild_id, title, content)

            VALUES ($1, $2, $3, $4)

            ON CONFLICT (channel_id)

            DO UPDATE SET content = EXCLUDED.content,
                          title = COALESCE(EXCLUDED.title, sticky_templates.title),
                          guild_id = COALESCE(sticky_templates.guild_id, EXCLUDED.guild_id)

        ''', channel_id, guild_id, title, content)


async def update_sticky_last_message(channel_id: int, message_id: int, text_message_id: int = None,
                                     panel_message_id: int = None, guild_id: int = None):
    """いま表示しているテンプレート（message_id）と説明パネル（panel_message_id）のメッセージIDを覚える。"""

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            UPDATE sticky_templates
               SET last_message_id = $2, last_text_message_id = $3, last_panel_message_id = $4,
                   guild_id = COALESCE(guild_id, $5)
             WHERE channel_id = $1

        ''', channel_id, message_id, text_message_id, panel_message_id, guild_id)


async def remove_sticky_template(channel_id: int, guild_id: int = None):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('DELETE FROM sticky_templates WHERE channel_id = $1', channel_id)


async def get_reaction_role(message_id: int, emoji: str, guild_id: int = None):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        rows = await conn.fetch('SELECT emoji, role_id FROM reaction_roles WHERE message_id = $1', message_id)

    # 絵文字の表記ゆれ（異体字セレクタ U+FE0F の有無、カスタム絵文字の名前・アニメーション表記）を吸収して比べる
    target = normalize_reaction_emoji(emoji)
    for row in rows:
        if row['emoji'] == emoji:
            return row['role_id']
    for row in rows:
        if normalize_reaction_emoji(row['emoji']) == target:
            return row['role_id']
    return None


def normalize_reaction_emoji(emoji: str) -> str:
    """リアクションロールの絵文字を比較用にそろえる。カスタム絵文字はIDで、標準絵文字は U+FE0F と空白を除いて比べる。"""
    import re
    s = (emoji or "").strip()
    m = re.fullmatch(r"<?a?:?[^:<>]*:(\d+)>?", s)
    if m:
        return f"custom:{m.group(1)}"
    return s.replace("️", "")


async def remove_reaction_role(message_id: int, emoji: str, guild_id: int = None):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('DELETE FROM reaction_roles WHERE message_id = $1 AND emoji = $2', message_id, emoji)


async def add_reaction_role(message_id: int, emoji: str, role_id: int, guild_id: int = None):

    p = await get_pool(guild_id)

    async with p.acquire() as conn:

        await conn.execute('''

            INSERT INTO reaction_roles (message_id, emoji, role_id)

            VALUES ($1, $2, $3)

            ON CONFLICT (message_id, emoji) DO UPDATE SET role_id = EXCLUDED.role_id

        ''', message_id, emoji, role_id)


async def get_self_intro_welcome_message(guild_id: int, user_id: int) -> dict:
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            'SELECT message_id, channel_id FROM self_intro_welcome_messages WHERE guild_id = $1 AND user_id = $2',
            guild_id, user_id
        )
        if row:
            return {"message_id": row['message_id'], "channel_id": row['channel_id']}
        return None


async def delete_self_intro_welcome_message(guild_id: int, user_id: int):
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        await conn.execute(
            'DELETE FROM self_intro_welcome_messages WHERE guild_id = $1 AND user_id = $2',
            guild_id, user_id
        )


async def get_call_board_settings(guild_id: int) -> dict:
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            'SELECT panel_channel_id, board_channel_id, vc_category_id FROM call_board_settings WHERE guild_id = $1',
            guild_id
        )
        if row:
            return {
                "panel_channel_id": str(row['panel_channel_id']) if row['panel_channel_id'] else "",
                "board_channel_id": str(row['board_channel_id']) if row['board_channel_id'] else "",
                "vc_category_id": str(row['vc_category_id']) if row['vc_category_id'] else ""
            }
        return {"panel_channel_id": "", "board_channel_id": "", "vc_category_id": ""}


async def save_call_board_settings(guild_id: int, panel_channel_id: int, board_channel_id: int, vc_category_id: int):
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        await conn.execute('''
            INSERT INTO call_board_settings (guild_id, panel_channel_id, board_channel_id, vc_category_id)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (guild_id) DO UPDATE
            SET panel_channel_id = $2, board_channel_id = $3, vc_category_id = $4
        ''', guild_id, panel_channel_id, board_channel_id, vc_category_id)


def _parse_channel_roles(raw) -> list:
    """チャンネルごとの追加ロール [{channel_id, role_ids, enabled}] を読み込む。"""
    try:
        items = json.loads(raw) if isinstance(raw, str) else (raw or [])
    except Exception:
        return []
    rules = []
    for item in items if isinstance(items, list) else []:
        try:
            channel_id = int(item.get("channel_id"))
            role_ids = [int(r) for r in (item.get("role_ids") or []) if str(r).isdigit()]
        except (TypeError, ValueError, AttributeError):
            continue
        rules.append({"channel_id": channel_id, "role_ids": role_ids, "enabled": item.get("enabled", True) is not False})
    return rules


async def get_self_intro_role_settings(guild_id: int) -> dict:
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            'SELECT channel_id, channel_ids, welcome_channel_id, role_id, template, is_enabled, channel_roles_enabled, channel_roles::text AS channel_roles FROM self_intro_role_settings WHERE guild_id = $1',
            guild_id
        )
        if row:
            # 複数の自己紹介チャンネル。未設定（以前の設定）なら channel_id の1つだけ
            channel_ids = [int(c) for c in (row['channel_ids'] or []) if c] or ([row['channel_id']] if row['channel_id'] else [])
            return {
                "channel_id": row['channel_id'],
                "channel_ids": channel_ids,
                "welcome_channel_id": row['welcome_channel_id'],
                "role_id": row['role_id'],
                "template": row['template'],
                "is_enabled": row['is_enabled'],
                "channel_roles_enabled": bool(row['channel_roles_enabled']),
                "channel_roles": _parse_channel_roles(row['channel_roles']),
            }
        return {"channel_id": None, "welcome_channel_id": None, "role_id": None, "template": None, "is_enabled": False}


async def save_self_intro_role_settings(guild_id: int, channel_id, welcome_channel_id, role_id, template: str, is_enabled: bool):
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        await conn.execute('''
            INSERT INTO self_intro_role_settings (guild_id, channel_id, welcome_channel_id, role_id, template, is_enabled)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (guild_id) DO UPDATE
            SET channel_id = $2, welcome_channel_id = $3, role_id = $4, template = $5, is_enabled = $6
        ''', guild_id, channel_id, welcome_channel_id, role_id, template, is_enabled)


async def save_self_intro_welcome_message(guild_id: int, user_id: int, message_id: int, channel_id: int):
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        await conn.execute('''
            INSERT INTO self_intro_welcome_messages (guild_id, user_id, message_id, channel_id)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (guild_id, user_id) DO UPDATE
            SET message_id = $3, channel_id = $4
        ''', guild_id, user_id, message_id, channel_id)


# Invite issuers (招待リンクパネルで発行したユーザーの記録)
async def save_invite_issuer(guild_id: int, code: str, issuer_id: int):
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        await conn.execute('''
            INSERT INTO invite_issuers (guild_id, code, issuer_id)
            VALUES ($1, $2, $3)
            ON CONFLICT (guild_id, code) DO UPDATE SET issuer_id = $3
        ''', guild_id, code, issuer_id)


async def get_invite_issuer(guild_id: int, code: str) -> int | None:
    pool = await get_pool(guild_id)
    async with pool.acquire() as conn:
        return await conn.fetchval(
            'SELECT issuer_id FROM invite_issuers WHERE guild_id = $1 AND code = $2',
            guild_id, code
        )
