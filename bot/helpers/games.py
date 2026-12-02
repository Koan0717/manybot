"""カジノの計算（ブラックジャック・ルーレット）と戦績の表示。"""
import discord


def create_blackjack_deck():
    suits = ["♠️", "♥️", "♦️", "♣️"]
    values = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
    deck = [{"suit": suit, "value": val} for suit in suits for val in values]
    import random
    random.shuffle(deck)
    return deck


def calculate_blackjack_score(hand):
    score = 0
    aces = 0
    for card in hand:
        val = card["value"]
        if val in ["J", "Q", "K"]:
            score += 10
        elif val == "A":
            score += 11
            aces += 1
        else:
            score += int(val)
    while score > 21 and aces > 0:
        score -= 10
        aces -= 1
    return score


def check_roulette_win(number, bet_type, target_val=None):
    red_numbers = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
    black_numbers = {2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35}
    
    if number == 0:
        if bet_type == "number" and target_val == 0:
            return True, 36
        return False, 0

    if bet_type == "red":
        is_win = number in red_numbers
        return is_win, 2 if is_win else 0
    elif bet_type == "black":
        is_win = number in black_numbers
        return is_win, 2 if is_win else 0
    elif bet_type == "even":
        is_win = number % 2 == 0
        return is_win, 2 if is_win else 0
    elif bet_type == "odd":
        is_win = number % 2 != 0
        return is_win, 2 if is_win else 0
    elif bet_type == "low":
        is_win = 1 <= number <= 18
        return is_win, 2 if is_win else 0
    elif bet_type == "high":
        is_win = 19 <= number <= 36
        return is_win, 2 if is_win else 0
    elif bet_type == "dozen1":
        is_win = 1 <= number <= 12
        return is_win, 3 if is_win else 0
    elif bet_type == "dozen2":
        is_win = 13 <= number <= 24
        return is_win, 3 if is_win else 0
    elif bet_type == "dozen3":
        is_win = 25 <= number <= 36
        return is_win, 3 if is_win else 0
    elif bet_type == "number":
        is_win = number == target_val
        return is_win, 36 if is_win else 0
        
    return False, 0


def format_bet_type(bet_type, target_num=None):
    names = {
        "red": "🔴 赤 (Red)",
        "black": "⚫ 黒 (Black)",
        "even": "🔢 偶数 (Even)",
        "odd": "🔣 奇数 (Odd)",
        "low": "⬇️ ロー (Low: 1-18)",
        "high": "⬆️ ハイ (High: 19-36)",
        "dozen1": "1️⃣ 第1ダズン (1-12)",
        "dozen2": "2️⃣ 第2ダズン (13-24)",
        "dozen3": "3️⃣ 第3ダズン (25-36)",
    }
    if bet_type == "number":
        return f"🎯 数字 1点賭け: {target_num}"
    return names.get(bet_type, bet_type)


def create_game_stats_embed(user: discord.User or discord.Member, game_type: str, stats: dict, currency_name: str = "コイン") -> discord.Embed:
    """
    ユーザーのゲーム/ギャンブル戦績Embedを生成する。
    """
    game_meta = {
        "chinchiro": {"name": "チンチロリン", "emoji": "🎲", "color": discord.Color.dark_green()},
        "coinflip": {"name": "コイントス", "emoji": "🪙", "color": discord.Color.blue()},
        "slot": {"name": "スロット", "emoji": "🎰", "color": discord.Color.gold()},
        "blackjack": {"name": "ブラックジャック", "emoji": "🃏", "color": discord.Color.dark_red()},
        "roulette": {"name": "ルーレット", "emoji": "🎡", "color": discord.Color.red()},
        "horse": {"name": "競馬", "emoji": "🏇", "color": discord.Color.dark_teal()},
        "highlow": {"name": "High & Low", "emoji": "🃏", "color": discord.Color.dark_green()},
        "othello": {"name": "オセロ", "emoji": "♟️", "color": discord.Color.green()},
        "chess": {"name": "チェス", "emoji": "♟️", "color": discord.Color.dark_gold()},
        "shogi": {"name": "将棋", "emoji": "☗", "color": discord.Color.from_rgb(222, 178, 108)},
        "poker": {"name": "ポーカー", "emoji": "🃏", "color": discord.Color.from_rgb(26, 122, 70)},
    }

    meta = game_meta.get(game_type, {"name": game_type, "emoji": "🎮", "color": discord.Color.blurple()})

    if not stats:
        stats = {}

    plays = stats.get("plays", 0)
    wins = stats.get("wins", 0)
    losses = stats.get("losses", 0)
    draws = stats.get("draws", 0)
    total_bet = stats.get("total_bet", 0)
    total_payout = stats.get("total_payout", 0)
    net_profit = stats.get("net_profit", 0)
    max_win = stats.get("max_win", 0)
    extra = stats.get("extra_data", {}) or {}

    win_decisive = wins + losses
    win_rate = (wins / win_decisive * 100) if win_decisive > 0 else 0.0

    embed_color = meta["color"]
    if plays > 0:
        if net_profit > 0:
            embed_color = discord.Color.gold()
        elif net_profit < 0:
            embed_color = discord.Color.red()

    embed = discord.Embed(
        title=f"{meta['emoji']} {meta['name']} 戦績",
        description=f"{user.mention} のこれまでの戦績データです。",
        color=embed_color,
        timestamp=discord.utils.utcnow()
    )
    if hasattr(user, 'display_avatar') and user.display_avatar:
        embed.set_thumbnail(url=user.display_avatar.url)

    embed.add_field(name="🎮 総プレイ回数", value=f"**{plays:,}** 回", inline=True)
    if game_type in ("othello", "chess", "shogi", "poker") or draws > 0:
        embed.add_field(name="🏆 勝敗", value=f"**{wins:,}** 勝 **{losses:,}** 敗 (**{draws:,}** 分)", inline=True)
    else:
        embed.add_field(name="🏆 勝敗", value=f"**{wins:,}** 勝 **{losses:,}** 敗", inline=True)
    embed.add_field(name="📈 勝率", value=f"**{win_rate:.1f}%**", inline=True)

    # 収支情報
    profit_prefix = "+" if net_profit > 0 else ""
    profit_emoji = "🟢" if net_profit > 0 else ("🔴" if net_profit < 0 else "⚪")

    embed.add_field(name="💰 総ベット額", value=f"{total_bet:,} {currency_name}", inline=True)
    embed.add_field(name="🎁 総獲得額", value=f"{total_payout:,} {currency_name}", inline=True)
    embed.add_field(name=f"{profit_emoji} 純損益", value=f"**{profit_prefix}{net_profit:,}** {currency_name}", inline=True)
    embed.add_field(name="🌟 最高獲得額", value=f"{max_win:,} {currency_name}", inline=True)

    # ゲーム別詳細情報
    if game_type == "chinchiro":
        detail_lines = [
            f"- **ピンゾロ**: {extra.get('pinzoro', 0):,} 回",
            f"- **アラシ**: {extra.get('arashi', 0):,} 回",
            f"- **シゴロ**: {extra.get('shigoro', 0):,} 回",
            f"- **通常出目**: {extra.get('normal', 0):,} 回",
            f"- **ヒフミ**: {extra.get('hifumi', 0):,} 回",
        ]
        embed.add_field(name="🎲 役の履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "slot":
        detail_lines = [
            f"- **7️⃣7️⃣7️⃣**: {extra.get('slot_7', 0):,} 回",
            f"- **⭐⭐⭐**: {extra.get('slot_star', 0):,} 回",
            f"- **絵柄3つ揃い**: {extra.get('slot_three', 0):,} 回",
            f"- **絵柄2つ揃い**: {extra.get('slot_two', 0):,} 回",
        ]
        embed.add_field(name="🎰 当選履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "blackjack":
        detail_lines = [
            f"- **ブラックジャック勝利**: {extra.get('bj_win', 0):,} 回",
            f"- **通常勝利**: {extra.get('normal_win', 0):,} 回",
            f"- **サレンダー**: {extra.get('surrender', 0):,} 回",
            f"- **バスト**: {extra.get('bust', 0):,} 回",
        ]
        embed.add_field(name="🃏 詳細履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "roulette":
        detail_lines = [
            f"- **数字1点的中 (36倍)**: {extra.get('win_36x', 0):,} 回",
            f"- **ダズン的中 (3倍)**: {extra.get('win_3x', 0):,} 回",
            f"- **赤黒/偶奇等的中 (2倍)**: {extra.get('win_2x', 0):,} 回",
        ]
        embed.add_field(name="🎡 当選履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "horse":
        detail_lines = [
            f"- **単勝的中 (1着)**: {extra.get('tan_win', 0):,} 回",
            f"- **複勝的中 (1〜3着)**: {extra.get('fuku_win', 0):,} 回",
        ]
        embed.add_field(name="🏇 的中履歴", value="\n".join(detail_lines), inline=False)

    elif game_type == "highlow":
        detail_lines = [
            f"- **最大連勝で受け取り**: {extra.get('max_streak', 0):,} 回",
            f"- **途中で受け取り**: {extra.get('cashout', 0):,} 回",
            f"- **ハズレ**: {extra.get('miss', 0):,} 回",
        ]
        embed.add_field(name="🃏 詳細履歴", value="\n".join(detail_lines), inline=False)

    elif game_type in ("othello", "chess", "shogi", "poker"):
        pvp_w = extra.get("pvp_wins", 0)
        pvp_l = extra.get("pvp_losses", 0)
        pvp_d = extra.get("pvp_draws", 0)
        ai_w = extra.get("ai_wins", 0)
        ai_l = extra.get("ai_losses", 0)
        ai_d = extra.get("ai_draws", 0)
        detail_lines = [
            f"- **PvP対戦**: {pvp_w:,} 勝 {pvp_l:,} 敗 ({pvp_d:,} 分)",
            f"- **AI対戦**: {ai_w:,} 勝 {ai_l:,} 敗 ({ai_d:,} 分)",
        ]
        embed.add_field(name="♟️ モード別成績", value="\n".join(detail_lines), inline=False)

    return embed
