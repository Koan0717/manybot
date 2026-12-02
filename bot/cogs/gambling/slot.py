"""スロット。"""
import discord
import datetime
import random
import database
from helpers import JST, get_setting, send_log

from .common import show_user_game_stats


class SlotBetModal(discord.ui.Modal, title='スロット：賭け金入力'):
    bet_input = discord.ui.TextInput(label='賭ける金額', placeholder='例: 1000', max_length=10, required=True)
    async def on_submit(self, it: discord.Interaction):
        try:
            bot = it.client
            max_bet = int(get_setting(bot, "GAMBLE_MAX_BET") or 100000)
            max_plays = get_setting(bot, "GAMBLE_MAX_PLAYS") or 10
            bet = int(self.bet_input.value)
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
            if not await database.remove_balance(it.guild.id, it.user.id, bet):
                return await it.followup.send("残高不足です。", ephemeral=True)
            await database.increment_gambling_count(it.guild.id, it.user.id, bet)
            p_7 = get_setting(bot, "GAMBLE_SLOT_RATE_7")
            if p_7 is None: p_7 = 0.002
            p_star = get_setting(bot, "GAMBLE_SLOT_RATE_STAR")
            if p_star is None: p_star = 0.002
            p_triple = get_setting(bot, "GAMBLE_SLOT_RATE_THREE")
            if p_triple is None: p_triple = 0.012
            p_double = get_setting(bot, "GAMBLE_SLOT_RATE_TWO")
            if p_double is None: p_double = 0.328
            
            p_sum = p_7 + p_star + p_triple + p_double
            if p_sum > 1.0:
                p_7 /= p_sum
                p_star /= p_sum
                p_triple /= p_sum
                p_double /= p_sum
                
            rand = random.random()
            if rand < p_7:
                r = ["7️⃣", "7️⃣", "7️⃣"]
            elif rand < p_7 + p_star:
                r = ["⭐", "⭐", "⭐"]
            elif rand < p_7 + p_star + p_triple:
                other_emo = ["🍒", "🍋", "🍉", "🔔", "💎", "🍀"]
                chosen = random.choice(other_emo)
                r = [chosen, chosen, chosen]
            elif rand < p_7 + p_star + p_triple + p_double:
                emo = ["🍒", "🍋", "🍉", "🔔", "⭐", "7️⃣", "💎", "🍀"]
                c1 = random.choice(emo)
                remaining = [e for e in emo if e != c1]
                c2 = random.choice(remaining)
                r = [c1, c1, c2]
                random.shuffle(r)
            else:
                emo = ["🍒", "🍋", "🍉", "🔔", "⭐", "7️⃣", "💎", "🍀"]
                r = random.sample(emo, 3)
                
            mul_7 = get_setting(bot, "GAMBLE_SLOT_MUL_7") or 10.0
            mul_star = get_setting(bot, "GAMBLE_SLOT_MUL_STAR") or 5.0
            mul_three = get_setting(bot, "GAMBLE_SLOT_MUL_THREE") or 3.0
            mul_two = get_setting(bot, "GAMBLE_SLOT_MUL_TWO") or 1.5
            
            mul = mul_7 if r[0]==r[1]==r[2]=="7️⃣" else (mul_star if r[0]==r[1]==r[2]=="⭐" else (mul_three if r[0]==r[1]==r[2] else (mul_two if len(set(r))<3 else 0)))
            win = int(bet * mul)
            currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
            tax_msg = ""
            if win > 0:
                if get_setting(bot, "GAMBLE_TAX_ENABLED"):
                    tax_rate = get_setting(bot, "GAMBLE_TAX_RATE")
                    if tax_rate is None: tax_rate = 0.05
                    net_profit = win - bet
                    tax_amount = int(net_profit * tax_rate)
                    win = bet + (net_profit - tax_amount)
                    tax_msg = f"\n※ カジノ手数料 ({tax_rate*100:.1f}%) として **{tax_amount:,} {currency_name}** が引かれました。"
                await database.add_balance(it.guild.id, it.user.id, win)
            embed = discord.Embed(title="🎰 スロット結果", description=f"{r}\n{'🏆 当たり！' if win>0 else '💀 ハズレ'} {win} {currency_name} 獲得{tax_msg}", color=discord.Color.gold() if win>0 else discord.Color.red())
            await it.followup.send(embed=embed, ephemeral=True)

            # ギャンブルログ送信
            embed_log = discord.Embed(
                title="🎰 ギャンブルログ: スロット",
                color=discord.Color.gold() if win > 0 else discord.Color.red(),
                timestamp=discord.utils.utcnow()
            )
            embed_log.add_field(name="プレイヤー", value=f"{it.user.mention} (ID: {it.user.id})", inline=True)
            embed_log.add_field(name="賭け金", value=f"{bet:,} {currency_name}", inline=True)
            
            if win > 0:
                embed_log.add_field(name="結果", value="当たり 🏆", inline=True)
                embed_log.add_field(name="獲得額 (配当)", value=f"+{win:,} {currency_name} (倍率: {mul}倍)", inline=True)
            else:
                embed_log.add_field(name="結果", value="ハズレ 💀", inline=True)
                embed_log.add_field(name="損失額", value=f"-{bet:,} {currency_name}", inline=True)
                
            embed_log.add_field(name="出目", value=" | ".join(r), inline=True)
            await send_log(bot, it.guild, "gambling", embed_log)

            # 戦績記録
            try:
                extra_key = None
                if r[0] == r[1] == r[2] == "7️⃣":
                    extra_key = "slot_7"
                elif r[0] == r[1] == r[2] == "⭐":
                    extra_key = "slot_star"
                elif r[0] == r[1] == r[2]:
                    extra_key = "slot_three"
                elif len(set(r)) < 3:
                    extra_key = "slot_two"

                await database.record_game_result(
                    it.guild.id, it.user.id, "slot",
                    is_win=(win > 0),
                    is_draw=False,
                    bet=bet,
                    payout=win,
                    extra_key=extra_key
                )
            except Exception as e:
                print(f"[ERROR] record_game_result (slot): {e}")
        except Exception as e:
            print(f"[ERROR] スロット: {e}")
            if not it.response.is_done():
                await it.response.send_message('エラー', ephemeral=True)
            else:
                await it.followup.send('エラー', ephemeral=True)


class SlotView(discord.ui.View):
    def __init__(self, show_stats: bool = True):
        super().__init__(timeout=None)
        if not show_stats:
            self.remove_item(self.stats_btn)

    @discord.ui.button(label="🎰 スロットで遊ぶ", style=discord.ButtonStyle.primary, custom_id="persistent_slot_btn")
    async def play(self, it, btn):
        await it.response.send_modal(SlotBetModal())

    @discord.ui.button(label="📊 自分の戦績", style=discord.ButtonStyle.secondary, custom_id="persistent_slot_stats_btn")
    async def stats_btn(self, it, btn):
        await show_user_game_stats(it, "slot")
