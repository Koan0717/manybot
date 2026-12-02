"""テーブル作成とマイグレーション。

setup_db_schema() は STEPS の手順を上から順に実行する。順番には意味がある（あとの手順が前の手順で
作ったテーブルや列を前提にしている）ので、手順を足すときは末尾に足すこと。
手順の中身は機能ごとのファイル（users・rooms など）にある。
"""
from ..core import get_all_configured_pools, get_master_pool
from . import antigrief, evaluation, gacha, leveling, panels, rooms, settings, shop, users


class _ResilientConn:
    """
    setup_db_schema() は数十個の CREATE TABLE / ALTER TABLE を順に実行するが、
    途中の1文が例外を投げると（型の不一致・ロック・権限エラーなど）、それより後の
    テーブル作成や列追加のマイグレーションが一切実行されずに止まってしまう問題があった。

    このラッパーは conn.execute() の呼び出しだけを横取りし、失敗しても
    警告を出して次の文へ進めるようにする。各手順の SQL は変えずに、壊れにくさだけを上げる。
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


# 実行順。古いDBのマイグレーションと新しいテーブルの作成が混ざっているので、並べ替えないこと
STEPS = [
    users.create_users_and_history,
    rooms.create_rooms,
    evaluation.create_evaluation_periods,
    rooms.create_auto_vc,
    panels.create_inquiry_panels,
    settings.create_bot_settings,
    antigrief.create_antigrief_settings,
    panels.migrate_inquiry_and_anonymous_chats,
    rooms.migrate_rooms_trigger_channel,
    users.create_deleted_user_data,
    rooms.migrate_rooms_guild_and_auto_vc_panel,
    users.migrate_users_columns,
    antigrief.migrate_antigrief,
    leveling.migrate_reward_conditions,
    panels.create_call_board_settings,
    gacha.create_gacha_tables,
    leveling.create_level_role_rewards,
    rooms.create_room_prices_and_panels,
    panels.create_anonymous_chats_and_ticket_panels,
    settings.create_log_settings,
    evaluation.create_evaluation_settings,
    evaluation.migrate_evaluation_columns,
    evaluation.create_rank_settings,
    leveling.create_vc_coins,
    users.migrate_users_initial_and_vc_time,
    evaluation.create_interview_and_evaluation_logs,
    panels.create_reaction_roles,
    leveling.create_user_vc_durations,
    panels.create_sticky_templates,
    shop.create_shop_tables,
    leveling.create_level_coin_rewards,
    users.migrate_users_event_points,
    settings.create_command_settings,
    evaluation.create_self_intro_settings,
    users.create_user_game_stats,
    settings.create_invite_issuers,
    gacha.migrate_gacha_columns,
]


async def setup_db_schema(p):
    async with p.acquire() as raw_conn:
        conn = _ResilientConn(raw_conn)
        for step in STEPS:
            await step(conn)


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
