"""接続プールとサーバーごとの接続先の振り分け。"""
import asyncpg
import datetime
import os

from dotenv import load_dotenv

load_dotenv()


DATABASE_URL = os.getenv("DATABASE_URL")


JST = datetime.timezone(datetime.timedelta(hours=9))


def get_now_naive() -> datetime.datetime:

    return datetime.datetime.now(JST).replace(tzinfo=None)


pools = {}


# guild_id -> (database_url or None, 取得時刻)
# ダッシュボードで接続先を変更した場合に再起動なしで反映されるよう、
# 一定時間で自動的に再取得する
guild_to_db = {}


GUILD_DB_CACHE_TTL_SECONDS = 300


master_pool = None


class GuildDatabaseUnavailable(Exception):
    """専用DBが設定されているのに接続できない場合に送出する。

    ここでマスターDBにフォールバックしてしまうと、別のDBに対して
    読み書きを行い「データが全部リセットされた」ように見えてしまうため、
    黙って代替せずエラーとして扱う。"""

    def __init__(self, guild_id, original):
        self.guild_id = guild_id
        self.original = original
        super().__init__(
            f"ギルド {guild_id} の専用データベースに接続できません: {original}"
        )


def invalidate_guild_db_cache(guild_id: int = None):
    """接続先のキャッシュを破棄する。guild_id 未指定で全件破棄。"""
    if guild_id is None:
        guild_to_db.clear()
    else:
        guild_to_db.pop(guild_id, None)


async def get_master_pool():

    global master_pool

    if master_pool is None:

        master_pool = await asyncpg.create_pool(DATABASE_URL, statement_cache_size=0, min_size=1, max_size=10)

    return master_pool


async def get_all_configured_pools():

    p = await get_master_pool()

    try:

        urls = await p.fetch("SELECT DISTINCT database_url FROM guild_databases")

        all_pools = [p]

        for r in urls:

            url = r['database_url']

            if not url:

                continue

            try:

                if url not in pools:

                    pools[url] = await asyncpg.create_pool(url, statement_cache_size=0, min_size=1, max_size=10)

                if pools[url] not in all_pools:

                    all_pools.append(pools[url])

            except Exception as e:

                print(f"❁E[DB Error] Supabase (専用DB) への接続に失敗しました ({url}): {e}")

        return all_pools

    except asyncpg.exceptions.UndefinedTableError:

        return [p]


def _normalize_db_url(val):
    """空文字や空白だけのURLは「専用DB未設定」として扱う。

    ダッシュボードから空文字が保存されてしまうと、専用DBを指していたはずの
    ギルドが黙ってマスターDBに切り替わるため、ここで None に正規化する。"""
    if val is None:
        return None
    val = str(val).strip()
    return val or None


async def get_guild_db_url(guild_id: int):

    cached = guild_to_db.get(guild_id)

    if cached is not None:

        url, fetched_at = cached

        if (datetime.datetime.now() - fetched_at).total_seconds() < GUILD_DB_CACHE_TTL_SECONDS:

            return url

    p = await get_master_pool()

    try:

        val = await p.fetchval("SELECT database_url FROM guild_databases WHERE guild_id = $1", guild_id)

        val = _normalize_db_url(val)

        guild_to_db[guild_id] = (val, datetime.datetime.now())

        return val

    except asyncpg.exceptions.UndefinedTableError:

        return None


async def get_pool(guild_id: int = None):

    if guild_id is None:

        try:

            import sys

            f = sys._getframe(1)

            for _ in range(15):

                if f is None: break

                locs = f.f_locals

                if 'interaction' in locs:

                    obj = locs['interaction']

                    if hasattr(obj, 'guild') and obj.guild:

                        guild_id = obj.guild.id

                        break

                elif 'message' in locs:

                    obj = locs['message']

                    if hasattr(obj, 'guild') and obj.guild:

                        guild_id = obj.guild.id

                        break

                elif 'member' in locs:

                    obj = locs['member']

                    if hasattr(obj, 'guild') and obj.guild:

                        guild_id = obj.guild.id

                        break

                elif 'guild' in locs:

                    obj = locs['guild']

                    if hasattr(obj, 'id'):

                        guild_id = obj.id

                        break

                elif 'channel' in locs:

                    obj = locs['channel']

                    if hasattr(obj, 'guild') and obj.guild:

                        guild_id = obj.guild.id

                        break

                f = f.f_back

        except Exception:

            pass


    if guild_id:

        url = await get_guild_db_url(guild_id)

        if url:

            try:

                if url not in pools:

                    pools[url] = await asyncpg.create_pool(url, statement_cache_size=0, min_size=1, max_size=10)

                return pools[url]

            except Exception as e:

                print(f"[DB Error] Supabase (専用DB) への接続に失敗しました (ギルドID: {guild_id}): {e}")

                # マスターDBで代替すると、そのギルドのデータが空に見えたうえで
                # 新しいデータが別のDBに書き込まれてしまう。データを分裂させない
                # ため、フォールバックせずエラーにする
                raise GuildDatabaseUnavailable(guild_id, e) from e

    return await get_master_pool()
