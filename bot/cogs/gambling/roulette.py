"""ルーレット。"""
import discord
import datetime
import random
import asyncio
import database
from helpers import JST, get_setting, check_roulette_win, format_bet_type, send_log

from .common import show_user_game_stats


class RouletteBetModal(discord.ui.Modal, title='ルーレット：賭け金入力'):
    bet_input = discord.ui.TextInput(label='賭ける金額', placeholder='例: 1000', max_length=10, required=True)
    async def on_submit(self, interaction: discord.Interaction):
        try:
            bot = interaction.client
            max_bet = int(get_setting(bot, "GAMBLE_MAX_BET") or 100000)
            bet = int(self.bet_input.value)
            currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
            if bet <= 0 or bet > max_bet:
                return await interaction.response.send_message(f"1〜{max_bet:,} the rangeで入力してください。", ephemeral=True)
            await interaction.response.defer(ephemeral=True)
            
            user_data = await database.get_user(interaction.guild.id, interaction.user.id)
            now = datetime.datetime.now(JST)
            today_str = now.strftime("%Y-%m-%d")
            count = user_data.get("chinchiro_count", 0)
            daily_bet = user_data.get("chinchiro_daily_bet", 0)
            
            if user_data.get("chinchiro_last_date") != today_str:
                await database.reset_gambling_count(interaction.guild.id, interaction.user.id, today_str)
                count = 0
                daily_bet = 0
                
            max_plays = get_setting(bot, "GAMBLE_MAX_PLAYS")
            if max_plays is None: max_plays = 10
            else: max_plays = int(max_plays)
            if max_plays > 0 and count >= max_plays:
                return await interaction.followup.send(f"本日のプレイ上限({max_plays}回)に達しました。", ephemeral=True)
                
            daily_limit = get_setting(bot, "GAMBLE_DAILY_LIMIT")
            if daily_limit is not None and int(daily_limit) > 0 and daily_bet + bet > int(daily_limit):
                return await interaction.followup.send(f"1日の賭け金上限({int(daily_limit):,} {currency_name})を超えるため賭けられません。\n本日既に賭けた額: {daily_bet:,} {currency_name}", ephemeral=True)
                
            if await database.get_balance(interaction.guild.id, interaction.user.id) < bet:
                return await interaction.followup.send("残高不足です。", ephemeral=True)
            
            view = RouletteBetTypeView(interaction.user, bet, count)
            embed = discord.Embed(
                title="🎡 ルーレット",
                description=(
                    f"**現在のベット額**: {bet} {currency_name}\n\n"
                    "賭け先を以下から選択してください。\n"
                    "- 赤 / 黒 / 偶数 / 奇数 / ロー / ハイ: **配当2.0倍**\n"
                    "- ダズン (1-12, 13-24, 25-36): **配当3.0倍**\n"
                    "- 数字1点賭け (0-36): **配当36.0倍**"
                ),
                color=0x3498db
            )
            msg = await interaction.followup.send(embed=embed, view=view, ephemeral=True)
            view.message = msg
        except ValueError:
            await interaction.followup.send("金額は半角数字で入力してください。", ephemeral=True)
        except Exception as e:
            print(f"[ERROR] RouletteBetModal: {e}")


class RouletteBetTypeView(discord.ui.View):
    def __init__(self, user, bet, count):
        super().__init__(timeout=60)
        self.user = user
        self.bet = bet
        self.count = count
        self.message = None
        self.add_item(RouletteTypeSelect())

    @discord.ui.button(label="🎯 数字1点賭け (0-36)", style=discord.ButtonStyle.secondary, row=1)
    async def bet_number_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user != self.user:
            return await interaction.response.send_message("これはあなたのゲームではありません。", ephemeral=True)
        await interaction.response.send_modal(RouletteNumberModal(self.bet, self.count, self.message))


class RouletteTypeSelect(discord.ui.Select):
    def __init__(self):
        options = [
            discord.SelectOption(label="🔴 赤に賭ける", description="配当 2.0倍", value="red"),
            discord.SelectOption(label="⚫ 黒に賭ける", description="配当 2.0倍", value="black"),
            discord.SelectOption(label="🔢 偶数に賭ける", description="配当 2.0倍 (0は除く)", value="even"),
            discord.SelectOption(label="🔣 奇数に賭ける", description="配当 2.0倍", value="odd"),
            discord.SelectOption(label="⬇️ ローに賭ける (1-18)", description="配当 2.0倍", value="low"),
            discord.SelectOption(label="⬆️ ハイに賭ける (19-36)", description="配当 2.0倍", value="high"),
            discord.SelectOption(label="1️⃣ 第1ダズン (1-12)", description="配当 3.0倍", value="dozen1"),
            discord.SelectOption(label="2️⃣ 第2ダズン (13-24)", description="配当 3.0倍", value="dozen2"),
            discord.SelectOption(label="3️⃣ 第3ダズン (25-36)", description="配当 3.0倍", value="dozen3"),
        ]
        super().__init__(placeholder="賭け先を選択してください...", min_values=1, max_values=1, options=options, row=0)

    async def callback(self, interaction: discord.Interaction):
        view = self.view
        if interaction.user != view.user:
            return await interaction.response.send_message("これはあなたのゲームではありません。", ephemeral=True)
        await interaction.response.defer(ephemeral=True)
        await run_roulette_game(interaction, view.user, view.bet, view.count, self.values[0], None)


class RouletteNumberModal(discord.ui.Modal, title='ルーレット：数字1点賭け'):
    number_input = discord.ui.TextInput(label='賭ける数字 (0〜36)', placeholder='例: 7', max_length=2, required=True)
    def __init__(self, bet, count, game_msg):
        super().__init__()
        self.bet = bet
        self.count = count
        self.game_msg = game_msg

    async def on_submit(self, interaction: discord.Interaction):
        try:
            target_num = int(self.number_input.value)
            if target_num < 0 or target_num > 36:
                return await interaction.response.send_message("0から36の間の数字を入力してください。", ephemeral=True)
            await interaction.response.defer(ephemeral=True)
            await run_roulette_game(interaction, interaction.user, self.bet, self.count, "number", target_num)
        except ValueError:
            await interaction.response.send_message("数字は半角で入力してください。", ephemeral=True)


async def run_roulette_game(interaction: discord.Interaction, user, bet, count, bet_type, target_num):
    bot = interaction.client
    user_data = await database.get_user(interaction.guild.id, user.id)
    now = datetime.datetime.now(JST)
    today_str = now.strftime("%Y-%m-%d")
    current_count = user_data.get("chinchiro_count", 0)
    daily_bet = user_data.get("chinchiro_daily_bet", 0)
    
    if user_data.get("chinchiro_last_date") != today_str:
        await database.reset_gambling_count(interaction.guild.id, user.id, today_str)
        current_count = 0
        daily_bet = 0
        
    max_plays = get_setting(bot, "GAMBLE_MAX_PLAYS")
    if max_plays is None: max_plays = 10
    else: max_plays = int(max_plays)
    if max_plays > 0 and current_count >= max_plays:
        try:
            await interaction.followup.send(f"本日のプレイ上限({max_plays}回)に達しました。", ephemeral=True)
        except Exception:
            await interaction.response.send_message(f"本日のプレイ上限({max_plays}回)に達しました。", ephemeral=True)
        return
        
    daily_limit = get_setting(bot, "GAMBLE_DAILY_LIMIT")
    currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
    if daily_limit is not None and int(daily_limit) > 0 and daily_bet + bet > int(daily_limit):
        try:
            await interaction.followup.send(f"1日の賭け金上限({int(daily_limit):,} {currency_name})を超えるため賭けられません。\n本日既に賭けた額: {daily_bet:,} {currency_name}", ephemeral=True)
        except Exception:
            await interaction.response.send_message(f"1日の賭け金上限({int(daily_limit):,} {currency_name})を超えるため賭けられません。\n本日既に賭けた額: {daily_bet:,} {currency_name}", ephemeral=True)
        return
        
    if not await database.remove_balance(interaction.guild.id, user.id, bet):
        try:
            await interaction.followup.send("残高不足です。", ephemeral=True)
        except Exception:
            await interaction.response.send_message("残高不足です。", ephemeral=True)
        return
        
    await database.increment_gambling_count(interaction.guild.id, user.id, bet)
    
    red_numbers = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
    
    def get_color_emoji(n):
        if n == 0:
            return "🟢0"
        return f"🔴{n}" if n in red_numbers else f"⚫{n}"
        
    spin_sequence = []
    for _ in range(5):
        dummy_num = random.randint(0, 36)
        spin_sequence.append(get_color_emoji(dummy_num))
        
    if bet_type == "number":
        rate_key, mul_key = "GAMBLE_ROULETTE_WIN_RATE_36X", "GAMBLE_ROULETTE_MUL_36X"
        def_rate, def_mul = 0.0264, 36.0
    elif bet_type in ("dozen1", "dozen2", "dozen3"):
        rate_key, mul_key = "GAMBLE_ROULETTE_WIN_RATE_3X", "GAMBLE_ROULETTE_MUL_3X"
        def_rate, def_mul = 0.316, 3.0
    else:
        rate_key, mul_key = "GAMBLE_ROULETTE_WIN_RATE_2X", "GAMBLE_ROULETTE_MUL_2X"
        def_rate, def_mul = 0.475, 2.0
        
    p_win = get_setting(bot, rate_key)
    if p_win is None: p_win = def_rate
    
    multiplier = get_setting(bot, mul_key)
    if multiplier is None: multiplier = def_mul
    
    winning_nums = [n for n in range(37) if check_roulette_win(n, bet_type, target_num)[0]]
    losing_nums = [n for n in range(37) if not check_roulette_win(n, bet_type, target_num)[0]]
    
    if random.random() < p_win:
        forced_win = True
    else:
        forced_win = False
        
    if forced_win is True:
        final_number = random.choice(winning_nums) if winning_nums else random.randint(0, 36)
    else:
        final_number = random.choice(losing_nums) if losing_nums else random.randint(0, 36)
    
    currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
    embed = discord.Embed(
        title="🎡 ルーレット回転中...",
        description=f"賭け先: **{format_bet_type(bet_type, target_num)}**\n賭け金: **{bet} {currency_name}**\n\n"
                    f"spinning: [ {' ➔ '.join(spin_sequence[:3])} ]",
        color=0x3498db
    )
    
    try:
        await interaction.edit_original_response(embed=embed, view=None)
    except Exception as e:
        print(f"[ERROR] run_roulette_game spin1: {e}")
        if not interaction.is_expired():
            try:
                await interaction.response.edit_message(embed=embed, view=None)
            except Exception:
                await interaction.followup.send(embed=embed, ephemeral=True)
        else:
            await interaction.channel.send(embed=embed)
        
    await asyncio.sleep(1.2)
    
    embed.title = "🎡 ルーレット減速中..."
    embed.description = f"賭け先: **{format_bet_type(bet_type, target_num)}**\n賭け金: **{bet} {currency_name}**\n\n" \
                        f"spinning: [ {' ➔ '.join(spin_sequence[2:])} ➔ ??? ]"
    
    try:
        await interaction.edit_original_response(embed=embed)
    except Exception as e:
        print(f"[ERROR] run_roulette_game spin2: {e}")
        await interaction.followup.edit_message(message_id=interaction.message.id, embed=embed)
    
    await asyncio.sleep(1.2)
    
    is_win, _ = check_roulette_win(final_number, bet_type, target_num)
    win_amount = int(bet * multiplier) if is_win else 0
    tax_msg = ""
    
    if win_amount > 0:
        if get_setting(bot, "GAMBLE_TAX_ENABLED"):
            tax_rate = get_setting(bot, "GAMBLE_TAX_RATE")
            if tax_rate is None: tax_rate = 0.05
            net_profit = win_amount - bet
            tax_amount = int(net_profit * tax_rate)
            win_amount = bet + (net_profit - tax_amount)
            tax_msg = f"\n※ カジノ手数料 ({tax_rate*100:.1f}%) として **{tax_amount:,} {currency_name}** が引かれました。"
        await database.add_balance(interaction.guild.id, user.id, win_amount)
        
    color_emoji = get_color_emoji(final_number)
    if is_win:
        title = "🏆 当たり！"
        color = discord.Color.gold()
        desc = f"結果: **{color_emoji}**\n賭け先: **{format_bet_type(bet_type, target_num)}**\n\n" \
               f"見事に的中しました！\n**{win_amount} {currency_name}** 獲得！{tax_msg}"
    else:
        title = "💀 ハズレ…"
        color = discord.Color.red()
        desc = f"結果: **{color_emoji}**\n賭け先: **{format_bet_type(bet_type, target_num)}**\n\n" \
               f"残念、ハズレです...\n**{bet} {currency_name}** 没収。"
               
    embed = discord.Embed(title=title, description=desc, color=color)
    embed.set_footer(text=f"本日 {current_count+1}/10回目")
    
    try:
        await interaction.edit_original_response(embed=embed)
    except Exception as e:
        print(f"[ERROR] run_roulette_game result: {e}")
        await interaction.followup.edit_message(message_id=interaction.message.id, embed=embed)

    # ギャンブルログ送信
    embed_log = discord.Embed(title="🎡 ギャンブルログ: ルーレット", color=color, timestamp=discord.utils.utcnow())
    embed_log.add_field(name="プレイヤー", value=f"{user.mention} (ID: {user.id})", inline=True)
    embed_log.add_field(name="賭け金", value=f"{bet:,} {currency_name}", inline=True)
    if win_amount > 0:
        embed_log.add_field(name="結果", value="当たり 🏆", inline=True)
        embed_log.add_field(name="獲得額 (配当)", value=f"+{win_amount - bet:,} {currency_name} (倍率: {multiplier}倍)", inline=True)
    else:
        embed_log.add_field(name="結果", value="ハズレ 💀", inline=True)
        embed_log.add_field(name="損失額", value=f"-{bet:,} {currency_name}", inline=True)
    embed_log.add_field(name="賭け先", value=format_bet_type(bet_type, target_num), inline=True)
    embed_log.add_field(name="出目", value=color_emoji, inline=True)
    await send_log(bot, interaction.guild, "gambling", embed_log)

    # 戦績記録
    try:
        extra_key = None
        if is_win:
            if multiplier >= 30:
                extra_key = "win_36x"
            elif multiplier >= 3:
                extra_key = "win_3x"
            else:
                extra_key = "win_2x"

        await database.record_game_result(
            interaction.guild.id, user.id, "roulette",
            is_win=is_win,
            is_draw=False,
            bet=bet,
            payout=win_amount if is_win else 0,
            extra_key=extra_key
        )
    except Exception as e:
        print(f"[ERROR] record_game_result (roulette): {e}")


class RouletteView(discord.ui.View):
    def __init__(self, show_stats: bool = True):
        super().__init__(timeout=None)
        if not show_stats:
            self.remove_item(self.stats_btn)

    @discord.ui.button(label="🎡 ルーレットで遊ぶ", style=discord.ButtonStyle.primary, custom_id="persistent_roulette_btn")
    async def play(self, it, btn):
        await it.response.send_modal(RouletteBetModal())

    @discord.ui.button(label="📊 自分の戦績", style=discord.ButtonStyle.secondary, custom_id="persistent_roulette_stats_btn")
    async def stats_btn(self, it, btn):
        await show_user_game_stats(it, "roulette")
