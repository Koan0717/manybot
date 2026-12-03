"""コイントス。"""
import discord
import datetime
import random
import database
from helpers import JST, get_setting, send_log

from .common import show_user_game_stats


class CoinflipBetModal(discord.ui.Modal, title='コイントス：賭け金入力'):
    bet_input = discord.ui.TextInput(label='賭ける金額', placeholder='例: 1000', max_length=10, required=True)
    async def on_submit(self, it: discord.Interaction):
        try:
            bet = int(self.bet_input.value)
        except ValueError:
            return await it.response.send_message("数字を入力してください。", ephemeral=True)
        try:
            bot = it.client
            max_bet = int(get_setting(bot, "GAMBLE_MAX_BET") or 100000)
            max_plays = get_setting(bot, "GAMBLE_MAX_PLAYS") or 10
            if bet <= 0 or bet > max_bet:
                return await it.response.send_message(f"1〜{max_bet:,}の範囲で入力してください。", ephemeral=True)
            await it.response.defer(ephemeral=True)
            user_data = await database.get_user(it.guild.id, it.user.id)
            now = datetime.datetime.now(JST)
            today_str = now.strftime("%Y-%m-%d")
            count = user_data.get("chinchiro_count", 0)
            daily_bet = user_data.get("chinchiro_daily_bet", 0)
            if user_data.get("chinchiro_last_date") != today_str:
                await database.reset_gambling_count(it.guild.id, it.user.id, today_str)
                count = 0
                daily_bet = 0
            max_plays = int(max_plays)
            if max_plays > 0 and count >= max_plays:
                return await it.followup.send(f"本日のプレイ上限({max_plays}回)に達しました。", ephemeral=True)
            daily_limit = get_setting(bot, "GAMBLE_DAILY_LIMIT")
            currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
            if daily_limit is not None and int(daily_limit) > 0 and daily_bet + bet > int(daily_limit):
                return await it.followup.send(f"1日の賭け金上限({int(daily_limit):,} {currency_name})を超えるため賭けられません。\n本日既に賭けた額: {daily_bet:,} {currency_name}", ephemeral=True)
            if await database.get_balance(it.guild.id, it.user.id) < bet:
                return await it.followup.send("残高不足です。", ephemeral=True)
            await it.followup.send(f"🪙 **コイントス！** (本日 {count+1}/{max_plays if max_plays > 0 else '無制限'}回目)\n「表」か「裏」か？", view=CoinflipGameView(it.user, bet, count), ephemeral=True)
        except Exception as e:
            print(f"[ERROR] コイントス開始: {e}")
            msg = "エラーが発生しました。時間をおいてもう一度お試しください。"
            if it.response.is_done():
                await it.followup.send(msg, ephemeral=True)
            else:
                await it.response.send_message(msg, ephemeral=True)


class CoinflipGameView(discord.ui.View):
    def __init__(self, user, bet, count):
        super().__init__(timeout=60)
        self.user, self.bet, self.count = user, bet, count
        
    async def process(self, it, choice):
        bot = it.client
        if it.user != self.user: return
        if not await database.remove_balance(it.guild.id, self.user.id, self.bet):
            return await it.response.edit_message(content="残高不足", view=None)
        await database.increment_gambling_count(it.guild.id, self.user.id, self.bet)
        
        p_win = get_setting(bot, "GAMBLE_COINFLIP_RATE_WIN")
        p_lose = get_setting(bot, "GAMBLE_COINFLIP_RATE_LOSE")
        if p_win is None: p_win = 0.475
        if p_lose is None: p_lose = 0.525
        
        total = p_win + p_lose
        if total <= 0: total = 1.0
        win_prob = p_win / total
        
        if random.random() < win_prob:
            res = choice
        else:
            res = "tails" if choice == "heads" else "heads"
            
        currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
        tax_msg = ""
        if choice == res:
            mul = get_setting(bot, "GAMBLE_COINFLIP_MUL")
            if mul is None: mul = 2.0
            win_amount = int(self.bet * mul)
            if get_setting(bot, "GAMBLE_TAX_ENABLED"):
                tax_rate = get_setting(bot, "GAMBLE_TAX_RATE")
                if tax_rate is None: tax_rate = 0.05
                net_profit = win_amount - self.bet
                tax_amount = int(net_profit * tax_rate)
                win_amount = self.bet + (net_profit - tax_amount)
                tax_msg = f"\n※ カジノ手数料 ({tax_rate*100:.1f}%) として **{tax_amount:,} {currency_name}** が引かれました。"
            await database.add_balance(it.guild.id, self.user.id, win_amount)
            msg, color = f"🏆 当たり！ {win_amount} {currency_name} 獲得{tax_msg}", discord.Color.gold()
        else:
            msg, color = f"💀 外れ… {self.bet} {currency_name} 没収", discord.Color.red()
        await it.response.edit_message(content=None, embed=discord.Embed(title="🪙 結果", description=f"結果: {'表' if res=='heads' else '裏'}\n{msg}", color=color), view=None)

        # ギャンブルログ送信
        embed_log = discord.Embed(
            title="🪙 ギャンブルログ: コイントス",
            color=discord.Color.gold() if choice == res else discord.Color.red(),
            timestamp=discord.utils.utcnow()
        )
        embed_log.add_field(name="プレイヤー", value=f"{self.user.mention} (ID: {self.user.id})", inline=True)
        embed_log.add_field(name="賭け金", value=f"{self.bet:,} {currency_name}", inline=True)
        
        if choice == res:
            embed_log.add_field(name="結果", value="勝ち (当たり) 🏆", inline=True)
            embed_log.add_field(name="獲得額 (配当)", value=f"+{win_amount:,} {currency_name}", inline=True)
        else:
            embed_log.add_field(name="結果", value="負け (外れ) 💀", inline=True)
            embed_log.add_field(name="損失額", value=f"-{self.bet:,} {currency_name}", inline=True)
            
        embed_log.add_field(name="選択", value="表" if choice=="heads" else "裏", inline=True)
        embed_log.add_field(name="実際の結果", value="表" if res=="heads" else "裏", inline=True)
        await send_log(bot, it.guild, "gambling", embed_log)

        # 戦績記録
        try:
            is_win = (choice == res)
            await database.record_game_result(
                it.guild.id, self.user.id, "coinflip",
                is_win=is_win,
                is_draw=False,
                bet=self.bet,
                payout=win_amount if is_win else 0
            )
        except Exception as e:
            print(f"[ERROR] record_game_result (coinflip): {e}")
        
    @discord.ui.button(label="表", emoji="⚪")
    async def heads(self, it, btn): await self.process(it, "heads")
    @discord.ui.button(label="裏", emoji="⚫")
    async def tails(self, it, btn): await self.process(it, "tails")


class CoinflipView(discord.ui.View):
    def __init__(self, show_stats: bool = True):
        super().__init__(timeout=None)
        if not show_stats:
            self.remove_item(self.stats_btn)

    @discord.ui.button(label="🪙 コイントスで遊ぶ", style=discord.ButtonStyle.primary, custom_id="persistent_coinflip_btn")
    async def play(self, it, btn):
        await it.response.send_modal(CoinflipBetModal())

    @discord.ui.button(label="📊 自分の戦績", style=discord.ButtonStyle.secondary, custom_id="persistent_coinflip_stats_btn")
    async def stats_btn(self, it, btn):
        await show_user_game_stats(it, "coinflip")
