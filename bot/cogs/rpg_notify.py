"""RPG（ダッシュボードの ELYSIA）のイベント報酬・レイド告知・秘境探索完了のお知らせ。

ダッシュボードで達成者に報酬を配ると panel_requests に rpg_event_notify（channel_id = 0）が入り、
cogs/ipc.py がこれを呼ぶ。拡張（Cog）ではなく、ipc / cogs.rpg_bot から使う関数だけの部品。
"""
import asyncpg
import discord

import database

RAID_BOSS_NAMES = {
    "raid_star_dragon": "星喰いの巨竜・アストラ",
    "raid_nox_abyss": "虚無の王ノクス・覚醒",
    "raid_frost_titan": "氷獄の魔神・グラキエス",
    "raid_thunder_valkyrie": "雷帝ヴァルキリー",
}

EXPEDITION_AREA_NAMES = {
    "star_valley": "星屑の渓谷",
    "forgotten_ruins": "忘却の遺跡",
    "abyss_rift": "深淵の裂け目",
    "spirit_sanctuary": "精霊の聖域",
}

FACTION_LABELS = {
    "light": "光・導き",
    "fire": "炎・情熱",
    "ice": "氷・冷静",
    "thunder": "雷・革新",
    "wind": "風・自由",
    "earth": "土・安定",
    "dark": "闇・孤高",
    "colorless": "無・探求",
    "fairy": "妖精・調和",
    "none": "未所属",
}

COLOSSEUM_RANK_NAMES = [
    "ブロンズ",
    "シルバー",
    "ゴールド",
    "プラチナ",
    "マスター",
    "グランドマスター",
]

# 同じ遠征完了を何度も DM しないためのメモリ記録: (guild_id, user_id, ends_at_iso)
_notified_expeditions: set[tuple[int, int, str]] = set()


def hp_bar(cur: int, max_hp: int, length: int = 12) -> str:
    """レイドボスの HP バー（テキスト）を作る。"""
    if max_hp <= 0:
        return "░" * length
    ratio = max(0.0, min(1.0, cur / max_hp))
    filled = round(ratio * length)
    return "█" * filled + "░" * (length - filled)


def build_raid_embed(
    raid_row: dict,
    top_rows: list[dict],
    guild_name: str = "",
    faction_rows: list[dict] | None = None,
) -> discord.Embed:
    """レイド状況の Embed を作る。"""
    boss_id = str(raid_row["boss_id"])
    boss_name = RAID_BOSS_NAMES.get(boss_id, boss_id)
    max_hp = int(raid_row["max_hp"])
    cur_hp = max(0, int(raid_row["cur_hp"]))
    defeated = raid_row.get("defeated_at") is not None or cur_hp <= 0
    pct = 0 if max_hp <= 0 else round(cur_hp / max_hp * 100, 1)

    status = "🏆 討伐完了！" if defeated else "⚔️ 討伐戦 開催中"
    color = discord.Color.green() if defeated else discord.Color.red()
    title = f"レイドボス: {boss_name}"
    if guild_name:
        title = f"[{guild_name}] {title}"

    embed = discord.Embed(title=title, description=f"**{status}**（{raid_row['week_key']}）", color=color)
    embed.add_field(
        name="残りHP",
        value=f"`{hp_bar(cur_hp, max_hp)}` **{cur_hp:,} / {max_hp:,}** ({pct}%)",
        inline=False,
    )
    if faction_rows:
        flines = []
        for i, f in enumerate(faction_rows, start=1):
            fkey = str(f.get("faction") or "none")
            flabel = FACTION_LABELS.get(fkey, fkey)
            members = int(f.get("members") or 0)
            flines.append(f"**{i}.** {flabel}（{members}人）— `{int(f['total_damage']):,}` DMG")
        embed.add_field(name="派閥対抗ダメージランキング", value="\n".join(flines), inline=False)
    if top_rows:
        lines = []
        for i, r in enumerate(top_rows, start=1):
            name = r.get("display_name") or f"<@{r['user_id']}>"
            lines.append(f"**{i}.** {name} — `{int(r['total_damage']):,}` DMG")
        embed.add_field(name="与ダメージ上位", value="\n".join(lines), inline=False)
    else:
        embed.add_field(name="与ダメージ上位", value="まだ参加者がいません。", inline=False)
    return embed


async def notify_rpg_events(guild, pool=None) -> int:
    """まだ知らせていない報酬を「知らせた」にしてから DM を送る。送れた人数を返す。

    先に1つの UPDATE で印を付けるので、同じ人に2回送らない（DM が送れなくても送り直さない）。
    テーブルが無い（RPG を使っていない）ときは何もしない。
    """
    pool = pool or await database.get_pool(guild.id)
    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                """
                UPDATE rpg_event_grants g SET notified = TRUE
                  FROM rpg_events e
                 WHERE e.id = g.event_id AND g.guild_id = $1 AND NOT g.notified
                RETURNING g.user_id, e.name
                """,
                guild.id,
            )
    except asyncpg.exceptions.UndefinedTableError:
        return 0

    sent = 0
    for row in rows:
        member = guild.get_member(int(row["user_id"]))
        if member is None:
            continue
        try:
            await member.send(
                f"🎁 {guild.name} のイベント「{row['name']}」の報酬が届きました。\n"
                "RPG かメンバーページを開くと受け取れます。"
            )
            sent += 1
        except Exception:
            # DM を閉じている人などは、ゲームを開いたときに受け取れるので何もしない
            continue
    return sent


async def notify_raid_announcement(guild, channel_id: int, pool=None) -> bool:
    """最新のレイドボス状況を指定チャンネルへ告知する。送信できたら True。"""
    channel = guild.get_channel(int(channel_id)) if channel_id else None
    if channel is None:
        return False

    pool = pool or await database.get_pool(guild.id)
    try:
        async with pool.acquire() as conn:
            raid = await conn.fetchrow(
                """
                SELECT week_key, boss_id, max_hp, cur_hp, defeated_at
                  FROM rpg_raids
                 WHERE guild_id = $1
                 ORDER BY created_at DESC
                 LIMIT 1
                """,
                guild.id,
            )
            if not raid:
                return False
            top = await conn.fetch(
                """
                SELECT user_id, display_name, total_damage
                  FROM rpg_raid_contributions
                 WHERE guild_id = $1 AND week_key = $2
                 ORDER BY total_damage DESC, updated_at ASC
                 LIMIT 5
                """,
                guild.id,
                raid["week_key"],
            )
            factions = await conn.fetch(
                """
                SELECT faction, SUM(total_damage)::bigint AS total_damage, COUNT(*)::int AS members
                  FROM rpg_raid_contributions
                 WHERE guild_id = $1 AND week_key = $2
                 GROUP BY faction
                 ORDER BY total_damage DESC
                """,
                guild.id,
                raid["week_key"],
            )
    except asyncpg.exceptions.UndefinedTableError:
        return False

    embed = build_raid_embed(
        dict(raid),
        [dict(r) for r in top],
        guild_name=guild.name,
        faction_rows=[dict(f) for f in factions],
    )
    await channel.send(embed=embed)
    return True


async def notify_expeditions_completed(guild, pool=None, notified_cache: set | None = None) -> int:
    """完了した秘境探索（active = TRUE かつ ends_at <= NOW()）のプレイヤーへ DM を送る。"""
    cache = _notified_expeditions if notified_cache is None else notified_cache
    pool = pool or await database.get_pool(guild.id)
    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT user_id, area_id, ends_at
                  FROM rpg_expeditions
                 WHERE guild_id = $1 AND active = TRUE AND ends_at <= NOW()
                """,
                guild.id,
            )
    except asyncpg.exceptions.UndefinedTableError:
        return 0

    sent = 0
    for row in rows:
        uid = int(row["user_id"])
        ends_key = str(row["ends_at"])
        key = (guild.id, uid, ends_key)
        if key in cache:
            continue
        cache.add(key)

        member = guild.get_member(uid)
        if member is None:
            continue
        area_id = str(row["area_id"])
        area_name = EXPEDITION_AREA_NAMES.get(area_id, area_id)
        try:
            await member.send(
                f"🧭 {guild.name} の秘境探索「{area_name}」が完了しました！\n"
                "メンバーページの RPG タブから報酬を受け取れます。"
            )
            sent += 1
        except Exception:
            continue
    return sent
