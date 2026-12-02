"""データベースの診断・比較・統合の結果表示。"""
import discord
import database


async def build_db_diagnosis_embed(guild_id: int, refresh: bool = False) -> discord.Embed:
    """データベース診断の結果を Embed にまとめる。"""
    info = await database.diagnose_guild_database(guild_id, refresh=refresh)

    def fmt(counts: dict) -> str:
        if not counts:
            return "未確認"
        if counts.get("error"):
            return f"取得失敗 ({counts['error'][:100]})"
        return f"登録 {counts.get('users', 0)} 人 / ランク・所持金あり {counts.get('active', 0)} 人"

    using_dedicated = info["using"] == "dedicated"
    embed = discord.Embed(
        title="🗄️ データベース診断",
        description=f"サーバーID: `{guild_id}`",
        color=discord.Color.green() if using_dedicated or not info["has_row"] else discord.Color.red()
    )
    embed.add_field(
        name="専用DBの設定",
        value=(
            "未設定（マスターDBを使用）" if not info["has_row"]
            else "⚠️ **空の値が保存されています**（設定が消えた状態）" if info["url_is_blank"]
            else f"`{database.mask_db_url(info['raw_url'])}`"
        ),
        inline=False
    )
    if info["dedicated_ok"] is False:
        embed.add_field(
            name="専用DBへの接続",
            value=f"❌ 失敗\n```{str(info['dedicated_error'])[:300]}```",
            inline=False
        )
    elif info["dedicated_ok"] is True:
        embed.add_field(name="専用DBへの接続", value="✅ 成功", inline=False)

    embed.add_field(name="現在読み書きしているDB", value="専用DB" if using_dedicated else "マスターDB", inline=False)
    embed.add_field(name="マスターDBのデータ", value=fmt(info["master"]), inline=False)
    if info["dedicated"]:
        embed.add_field(name="専用DBのデータ", value=fmt(info["dedicated"]), inline=False)

    master_active = (info["master"] or {}).get("active") or 0
    dedicated_active = (info["dedicated"] or {}).get("active") or 0
    if info["url_is_blank"]:
        verdict = (
            "専用DBの接続先が空になっています。データは元の専用DBに残っている可能性が高いです。"
            "正しい接続URLを再設定してから、`refresh: True` を付けて再実行してください。"
        )
    elif info["dedicated_ok"] is False:
        verdict = (
            "専用DBに接続できていません。データは専用DB側に残っています。"
            "DBが停止していないか、URLとパスワードを確認してください。"
        )
    elif not using_dedicated and master_active > 0:
        verdict = "専用DBは未設定で、マスターDBにデータがあります。正常な状態です。"
    elif using_dedicated and dedicated_active == 0 and master_active > 0:
        verdict = (
            "専用DB側が空で、マスターDB側にデータが残っています。"
            "以前はマスターDBを使っていた可能性があります。データの移行が必要です。"
        )
    elif using_dedicated and dedicated_active > 0 and master_active > 0:
        verdict = (
            "両方のDBにデータがあります。一時的に接続先が切り替わり、"
            "データが分裂している可能性があります。統合が必要か確認してください。"
        )
    else:
        verdict = "接続先とデータの場所は一致しています。"
    embed.add_field(name="判定", value=verdict, inline=False)

    return embed


def _fmt_totals(t: dict) -> str:
    if not t:
        return "なし"
    return (
        f"人数 {t.get('users', 0)}\n"
        f"所持金 合計 {t.get('balance', 0):,}\n"
        f"チャットXP 合計 {t.get('tc_xp', 0):,}\n"
        f"VC XP 合計 {t.get('vc_xp', 0):,}"
    )


async def build_db_compare_embed(guild_id: int) -> discord.Embed:
    """マスターDBと専用DBの中身を突き合わせた結果を Embed にまとめる。"""
    info = await database.compare_guild_databases(guild_id)

    if not info["ok"]:
        return discord.Embed(
            title="🔍 データベース比較",
            description=f"❌ 比較できませんでした: {info.get('error')}",
            color=discord.Color.red()
        )

    embed = discord.Embed(
        title="🔍 データベース比較",
        description=f"サーバーID: `{guild_id}`\n読み取りのみで、データは変更していません。",
        color=discord.Color.blue()
    )
    embed.add_field(name="マスターDB", value=_fmt_totals(info["totals"]["master"]), inline=True)
    embed.add_field(name="専用DB（現在使用中）", value=_fmt_totals(info["totals"]["dedicated"]), inline=True)
    embed.add_field(
        name="在籍の内訳",
        value=(
            f"両方にいる {info['both']} 人\n"
            f"マスターだけ {info['master_only']} 人\n"
            f"専用DBだけ {info['dedicated_only']} 人"
        ),
        inline=False
    )
    embed.add_field(
        name="両方にいる人の中身",
        value=(
            f"完全に同じ {info['same']} 人\n"
            f"マスターの方が多い {info['master_ahead']} 人\n"
            f"専用DBの方が多い {info['dedicated_ahead']} 人\n"
            f"項目ごとに入り混じり {info['mixed']} 人"
        ),
        inline=False
    )

    if info["samples"]:
        lines = []
        for s in info["samples"][:3]:
            m, d = s["master"], s["dedicated"]
            lines.append(
                f"<@{s['user_id']}>\n"
                f"　マスター: Lv{m['tc_level']}/{m['vc_level']} 所持金{m['balance']:,}\n"
                f"　専用DB: Lv{d['tc_level']}/{d['vc_level']} 所持金{d['balance']:,}"
            )
        embed.add_field(name="差が大きい人（上位3件）", value="\n".join(lines)[:1024], inline=False)

    if info["master_ahead"] > info["dedicated_ahead"]:
        advice = (
            "マスターDBの方が進んでいる人が多いです。"
            "マスター側が新しいデータの可能性が高いため、統合を検討してください。"
        )
    elif info["dedicated_ahead"] > info["master_ahead"]:
        advice = (
            "専用DBの方が進んでいる人が多いです。"
            "現在使っている専用DBが新しいので、取り込み漏れの人だけ補えば十分かもしれません。"
        )
    else:
        advice = "どちらが新しいか判断が難しい状態です。差が大きい人の中身を確認してください。"

    embed.add_field(
        name="次の手順",
        value=(
            f"{advice}\n\n"
            "統合の下見（書き込みなし）:\n`!db統合 max`\n"
            "実際に統合する:\n`!db統合 max 実行`"
        ),
        inline=False
    )
    return embed


async def build_db_merge_embed(guild_id: int, strategy: str, dry_run: bool) -> discord.Embed:
    """統合の下見、または実行結果を Embed にまとめる。"""
    info = await database.merge_guild_databases(guild_id, strategy=strategy, dry_run=dry_run)

    if not info["ok"]:
        return discord.Embed(
            title="🧩 データ統合",
            description=f"❌ 失敗しました: {info.get('error')}",
            color=discord.Color.red()
        )

    strategy_label = {
        "max": "項目ごとに大きい方を採用（誰のランクも下がらない）",
        "master": "マスターDBの値を優先",
        "dedicated": "専用DBの値を優先し、欠けている人だけ取り込む",
    }[strategy]

    embed = discord.Embed(
        title="🧩 データ統合" + ("（下見）" if dry_run else "（実行済み）"),
        description=(
            f"統合方法: {strategy_label}\n"
            + ("**まだ何も書き込んでいません。**" if dry_run
               else "専用DBへ書き込みました。変更前の内容は `merge_backup_users` に退避済みです。")
        ),
        color=discord.Color.orange() if dry_run else discord.Color.green()
    )
    embed.add_field(
        name="対象",
        value=(
            f"新しく取り込む {info['inserted']} 人\n"
            f"値を更新する {info['updated']} 人\n"
            f"変更なし {info['unchanged']} 人"
        ),
        inline=False
    )
    if not dry_run:
        embed.add_field(name="退避した件数", value=f"{info['backed_up']} 件", inline=False)

    if info["changes"]:
        lines = []
        for c in info["changes"][:3]:
            after = c["after"]
            before = c["before"]
            if before is None:
                lines.append(f"<@{c['user_id']}> 新規取り込み: Lv{after['tc_level']}/{after['vc_level']} 所持金{after['balance']:,}")
            else:
                lines.append(
                    f"<@{c['user_id']}>\n"
                    f"　変更前: Lv{before['tc_level']}/{before['vc_level']} 所持金{before['balance']:,}\n"
                    f"　変更後: Lv{after['tc_level']}/{after['vc_level']} 所持金{after['balance']:,}"
                )
        embed.add_field(name="変更例（上位3件）", value="\n".join(lines)[:1024], inline=False)

    if dry_run and (info["inserted"] or info["updated"]):
        embed.add_field(
            name="実行するには",
            value=f"`!db統合 {strategy} 実行`",
            inline=False
        )
    return embed
