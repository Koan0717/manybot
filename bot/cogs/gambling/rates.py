"""期待値から各ゲームの当選確率を計算し、まとめて保存する。"""
import database
from helpers import get_setting


def calculate_gamble_win_rates(game_name: str, expectation: float):
    """
    指定されたゲーム名と期待値から、プレイヤーとBot（あるいはハウス）の勝率を計算して返します。
    返り値: (player_win_rate, bot_win_rate, draw_rate) - パーセンテージ (0-100)
    """
    E = expectation
    if game_name == "coinflip":
        p_win = min(E / 2.0, 1.0) * 100
        p_lose = (1.0 - min(E / 2.0, 1.0)) * 100
        return p_win, p_lose, 0.0
        
    elif game_name == "slot":
        if E <= 1.5:
            p_win = (176.0 / 285.0) * E * 100
        else:
            p_win = 100.0
        return p_win, 100.0 - p_win, 0.0
        
    elif game_name == "chinchiro":
        if E <= 1.0:
            p_win = 44.5 * E
            p_draw = 11.0 + 44.5 * (1.0 - E) * (11.0 / 55.5)
            p_lose = 44.5 + 44.5 * (1.0 - E) * (44.5 / 55.5)
        else:
            E_clamped = min(E, 2.0)
            p_lose = max(0.0, 44.5 * (2.0 - E_clamped))
            p_draw = 11.0 + 44.5 * (E_clamped - 1.0) * (11.0 / 55.5)
            p_win = 44.5 + 44.5 * (E_clamped - 1.0) * (44.5 / 55.5)
        return p_win, p_lose, p_draw
        
    elif game_name == "roulette":
        p_win = min(E / 2.0, 1.0) * 100
        p_lose = (1.0 - min(E / 2.0, 1.0)) * 100
        return p_win, p_lose, 0.0
        
    elif game_name == "blackjack":
        if E <= 0.95:
            p_win = 43.0 * (E / 0.95)
            p_draw = 9.0
            p_lose = 100.0 - p_draw - p_win
        else:
            E_clamped = min(E, 2.0)
            p_lose = max(0.0, 48.0 * ((2.0 - E_clamped) / 1.05))
            p_draw = 9.0
            p_win = 100.0 - p_draw - p_lose
        return p_win, p_lose, p_draw
        
    elif game_name == "horse":
        p_tan = min(E / 4.5, 1.0) * 100
        p_fuku = min(E / 1.5, 1.0) * 100
        return p_tan, 100.0 - p_tan, p_fuku
        
    return 0.0, 0.0, 0.0


def get_win_rate_str(game_name: str, expectation: float):
    p_win, p_lose, p_draw = calculate_gamble_win_rates(game_name, expectation)
    if game_name == "horse":
        return f"単勝当選率: {p_win:.1f}% / 複勝当選率: {p_draw:.1f}%"
    if p_draw > 0:
        return f"プレイヤー勝率: {p_win:.1f}% / Bot勝率: {p_lose:.1f}% / 引き分け: {p_draw:.1f}%"
    else:
        if game_name == "slot":
            return f"当選率: {p_win:.1f}%"
        return f"プレイヤー勝率: {p_win:.1f}% / Bot勝率: {p_lose:.1f}%"


async def save_auto_expectation_rates(bot, interaction, game_key, E):
    """入力された期待値Eを基準にして、各ゲームの勝率設定を自動計算し一括保存します。"""
    if game_key == "chinchiro":
        p_win, p_lose, p_draw = calculate_gamble_win_rates("chinchiro", E)
        p_win_dec = p_win / 100.0
        p_draw_dec = p_draw / 100.0
        p_lose_dec = p_lose / 100.0
        
        k_win = p_win_dec / 0.445 if p_win_dec > 0 else 0
        p_pin = 0.02 * k_win
        p_ara = 0.05 * k_win
        p_shig = 0.08 * k_win
        p_norm = 0.295 * k_win
        
        k_lose = p_lose_dec / 0.555 if p_lose_dec > 0 else 0
        p_hif = 0.11 * k_lose
        p_los = 0.445 * k_lose
        
        await database.save_setting(interaction.guild.id, "GAMBLE_CHINCHIRO_RATE_PINZORO", p_pin)
        await database.save_setting(interaction.guild.id, "GAMBLE_CHINCHIRO_RATE_ARASHI", p_ara)
        await database.save_setting(interaction.guild.id, "GAMBLE_CHINCHIRO_RATE_SHIGORO", p_shig)
        await database.save_setting(interaction.guild.id, "GAMBLE_CHINCHIRO_RATE_NORMAL_WIN", p_norm)
        await database.save_setting(interaction.guild.id, "GAMBLE_CHINCHIRO_RATE_HIFUMI", p_hif)
        await database.save_setting(interaction.guild.id, "GAMBLE_CHINCHIRO_RATE_LOSE", p_los)
        
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_CHINCHIRO_RATE_PINZORO"] = p_pin
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_CHINCHIRO_RATE_ARASHI"] = p_ara
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_CHINCHIRO_RATE_SHIGORO"] = p_shig
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_CHINCHIRO_RATE_NORMAL_WIN"] = p_norm
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_CHINCHIRO_RATE_HIFUMI"] = p_hif
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_CHINCHIRO_RATE_LOSE"] = p_los
        
    elif game_key == "coinflip":
        p_win, _, _ = calculate_gamble_win_rates("coinflip", E)
        p_win_dec = p_win / 100.0
        p_lose_dec = max(0.0, 1.0 - p_win_dec)
        
        await database.save_setting(interaction.guild.id, "GAMBLE_COINFLIP_RATE_WIN", p_win_dec)
        await database.save_setting(interaction.guild.id, "GAMBLE_COINFLIP_RATE_LOSE", p_lose_dec)
        
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_COINFLIP_RATE_WIN"] = p_win_dec
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_COINFLIP_RATE_LOSE"] = p_lose_dec
        
    elif game_key == "slot":
        base_expected = 285.0 / 512.0
        k = E / base_expected
        p_7 = (1.0 / 512.0) * k
        p_star = (1.0 / 512.0) * k
        p_triple = (6.0 / 512.0) * k
        p_double = (168.0 / 512.0) * k
        
        await database.save_setting(interaction.guild.id, "GAMBLE_SLOT_RATE_7", p_7)
        await database.save_setting(interaction.guild.id, "GAMBLE_SLOT_RATE_STAR", p_star)
        await database.save_setting(interaction.guild.id, "GAMBLE_SLOT_RATE_THREE", p_triple)
        await database.save_setting(interaction.guild.id, "GAMBLE_SLOT_RATE_TWO", p_double)
        
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_SLOT_RATE_7"] = p_7
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_SLOT_RATE_STAR"] = p_star
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_SLOT_RATE_THREE"] = p_triple
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_SLOT_RATE_TWO"] = p_double
        
    elif game_key == "blackjack":
        p_win, _, p_draw = calculate_gamble_win_rates("blackjack", E)
        p_win_dec = p_win / 100.0
        p_draw_dec = p_draw / 100.0
        
        k_win = p_win_dec / 0.43 if p_win_dec > 0 else 0
        p_norm = 0.38 * k_win
        p_bj = 0.05 * k_win
        p_los = max(0.0, 1.0 - p_win_dec - p_draw_dec)
        
        await database.save_setting(interaction.guild.id, "GAMBLE_BLACKJACK_RATE_NORMAL_WIN", p_norm)
        await database.save_setting(interaction.guild.id, "GAMBLE_BLACKJACK_RATE_BJ_WIN", p_bj)
        await database.save_setting(interaction.guild.id, "GAMBLE_BLACKJACK_RATE_DRAW", p_draw_dec)
        await database.save_setting(interaction.guild.id, "GAMBLE_BLACKJACK_RATE_LOSE", p_los)
        
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_BLACKJACK_RATE_NORMAL_WIN"] = p_norm
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_BLACKJACK_RATE_BJ_WIN"] = p_bj
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_BLACKJACK_RATE_DRAW"] = p_draw_dec
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_BLACKJACK_RATE_LOSE"] = p_los
        
    elif game_key == "roulette":
        r_win_2x = min(E / 2.0, 1.0)
        r_win_3x = min(E / 3.0, 1.0)
        r_win_36x = min(E / 36.0, 1.0)
        
        await database.save_setting(interaction.guild.id, "GAMBLE_ROULETTE_WIN_RATE_2X", r_win_2x)
        await database.save_setting(interaction.guild.id, "GAMBLE_ROULETTE_WIN_RATE_3X", r_win_3x)
        await database.save_setting(interaction.guild.id, "GAMBLE_ROULETTE_WIN_RATE_36X", r_win_36x)
        
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_ROULETTE_WIN_RATE_2X"] = r_win_2x
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_ROULETTE_WIN_RATE_3X"] = r_win_3x
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_ROULETTE_WIN_RATE_36X"] = r_win_36x
        
    elif game_key == "horse":
        mul_tan = get_setting(bot, "GAMBLE_HORSE_MUL_TAN") or 4.5
        mul_fuku = get_setting(bot, "GAMBLE_HORSE_MUL_FUKU") or 1.5
        
        p_tan = min(1.0, E / mul_tan)
        p_fuku = min(1.0, E / mul_fuku)
        
        await database.save_setting(interaction.guild.id, "GAMBLE_HORSE_RATE_WIN_TAN", p_tan)
        await database.save_setting(interaction.guild.id, "GAMBLE_HORSE_RATE_WIN_FUKU", p_fuku)
        
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_HORSE_RATE_WIN_TAN"] = p_tan
        bot.bot_settings.setdefault(interaction.guild.id, {})["GAMBLE_HORSE_RATE_WIN_FUKU"] = p_fuku
