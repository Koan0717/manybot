import time

import asyncpg
import discord
from discord.ext import commands, tasks

import database

# API設定（ダッシュボード /api-settings/[guild_id]）の「API通知」。
# 有効なAPIキーがあるサーバーだけ、メッセージを api_message_feed に記録する。
# 外部アプリはダッシュボードの GET /api/v1/guilds/{guild_id}/notifications でこれを受け取る。
#
#  - viewer_ids: キーを使う人のうち、そのチャンネルを見られる人（「全メッセージ」で返す相手）
#  - target_ids: そのうち、メンション・ロールメンション・@everyone・返信で呼ばれた人（「自分宛てだけ」で返す相手）
# テーブル定義はダッシュボード側（dashboard/src/lib/apiKeys.ts の ensureApiSchema）と同じ。

# キーを使う人の一覧を読み直す間隔（秒）。キーを発行・無効化してから反映されるまでの最大時間
_HOLDERS_TTL = 60
# 記録を残す日数
_KEEP_DAYS = 7
_MAX_CONTENT = 2000

_ensured_pools = set()


async def _ensure_feed_schema(pool):
    if id(pool) in _ensured_pools:
        return
    async with pool.acquire() as conn:
        await conn.execute('''
            CREATE TABLE IF NOT EXISTS api_message_feed (
                id BIGSERIAL PRIMARY KEY,
                guild_id BIGINT NOT NULL,
                channel_id BIGINT NOT NULL,
                channel_name TEXT NOT NULL DEFAULT '',
                message_id BIGINT NOT NULL,
                author_id BIGINT NOT NULL,
                author_name TEXT NOT NULL DEFAULT '',
                author_avatar_url TEXT,
                author_is_bot BOOLEAN NOT NULL DEFAULT FALSE,
                content TEXT NOT NULL DEFAULT '',
                viewer_ids BIGINT[] NOT NULL DEFAULT '{}',
                target_ids BIGINT[] NOT NULL DEFAULT '{}',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        ''')
        await conn.execute(
            'CREATE INDEX IF NOT EXISTS idx_api_message_feed_guild ON api_message_feed (guild_id, id DESC)'
        )
    _ensured_pools.add(id(pool))


def _message_text(message: discord.Message) -> str:
    """通知に載せる本文。本文が空なら埋め込み・添付・スタンプから作る"""
    text = message.content or ''
    if not text and message.embeds:
        e = message.embeds[0]
        text = '\n'.join(s for s in (e.title, e.description) if s)
    extras = []
    if message.attachments:
        extras.append(f'[添付ファイル {len(message.attachments)}件]')
    if message.stickers:
        extras.append(f'[スタンプ: {message.stickers[0].name}]')
    if extras:
        text = (text + '\n' if text else '') + ' '.join(extras)
    return text[:_MAX_CONTENT]


class ApiNotify(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        # guild_id -> (読んだ時刻, キーを使う人のID一覧)
        self._holders = {}
        self.prune_feed.start()

    def cog_unload(self):
        self.prune_feed.cancel()

    async def _key_holders(self, guild_id: int):
        cached = self._holders.get(guild_id)
        if cached and time.monotonic() - cached[0] < _HOLDERS_TTL:
            return cached[1]
        holders = []
        try:
            pool = await database.get_pool(guild_id)
            rows = await pool.fetch(
                '''SELECT DISTINCT user_id FROM api_keys
                    WHERE guild_id = $1 AND NOT revoked AND (expires_at IS NULL OR expires_at > NOW())''',
                guild_id,
            )
            holders = [r['user_id'] for r in rows]
        except asyncpg.exceptions.UndefinedTableError:
            holders = []  # まだ一度もAPI設定を開いていないサーバー
        except Exception as e:
            print(f'[api_notify] キーを使う人の取得に失敗 guild={guild_id}: {e}')
            # 取れなかったときは前回の一覧をしばらく使う
            holders = cached[1] if cached else []
        self._holders[guild_id] = (time.monotonic(), holders)
        return holders

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message):
        if not message.guild or message.type not in (discord.MessageType.default, discord.MessageType.reply):
            return
        guild = message.guild
        holders = await self._key_holders(guild.id)
        if not holders:
            return

        channel = message.channel
        replied_to = None
        ref = message.reference
        if ref and isinstance(ref.resolved, discord.Message):
            replied_to = ref.resolved.author.id
        mentioned = {u.id for u in message.mentions}
        role_ids = {r.id for r in message.role_mentions}

        viewers, targets = [], []
        for uid in holders:
            member = guild.get_member(uid)
            if member is None:
                continue
            try:
                if not channel.permissions_for(member).view_channel:
                    continue
            except Exception:
                continue
            viewers.append(uid)
            if (
                uid in mentioned
                or uid == replied_to
                or message.mention_everyone
                or (role_ids and any(r.id in role_ids for r in member.roles))
            ):
                targets.append(uid)
        if not viewers:
            return

        author = message.author
        try:
            pool = await database.get_pool(guild.id)
            await _ensure_feed_schema(pool)
            await pool.execute(
                '''INSERT INTO api_message_feed
                     (guild_id, channel_id, channel_name, message_id, author_id, author_name, author_avatar_url,
                      author_is_bot, content, viewer_ids, target_ids)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::bigint[], $11::bigint[])''',
                guild.id,
                channel.id,
                getattr(channel, 'name', '') or '',
                message.id,
                author.id,
                getattr(author, 'display_name', None) or author.name,
                str(author.display_avatar.url) if author.display_avatar else None,
                author.bot,
                _message_text(message),
                viewers,
                targets,
            )
        except Exception as e:
            print(f'[api_notify] メッセージの記録に失敗 guild={guild.id}: {e}')

    @tasks.loop(hours=1)
    async def prune_feed(self):
        """古い記録を消す（キャッシュにあるサーバー＝最近メッセージがあったサーバーだけ）"""
        for guild_id in list(self._holders.keys()):
            try:
                pool = await database.get_pool(guild_id)
                await pool.execute(
                    f"DELETE FROM api_message_feed WHERE guild_id = $1 AND created_at < NOW() - INTERVAL '{_KEEP_DAYS} days'",
                    guild_id,
                )
            except asyncpg.exceptions.UndefinedTableError:
                pass
            except Exception as e:
                print(f'[api_notify] 古い記録の削除に失敗 guild={guild_id}: {e}')

    @prune_feed.before_loop
    async def _before_prune(self):
        await self.bot.wait_until_ready()


async def setup(bot):
    await bot.add_cog(ApiNotify(bot))
