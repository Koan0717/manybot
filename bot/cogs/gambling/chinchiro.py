"""チンチロリン。"""
import discord
import datetime
import random
import asyncio
import database
from helpers import JST, get_setting, send_log

from . import common
from .common import show_user_game_stats


class ChinchiroBetModal(discord.ui.Modal, title='チンチロリン：賭け金入力'):
    bet_input = discord.ui.TextInput(label='賭ける金額', placeholder='例: 1000', max_length=10, required=True)
    async def on_submit(self, interaction: discord.Interaction):
        try:
            bet = int(self.bet_input.value)
        except ValueError:
            return await interaction.response.send_message("数字を入力してください。", ephemeral=True)
        try:
            bot = interaction.client
            max_bet = int(get_setting(bot, "GAMBLE_MAX_BET") or 100000)
            currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
            if bet <= 0 or bet > max_bet:
                return await interaction.response.send_message(f"1〜{max_bet:,}の範囲で入力してください。", ephemeral=True)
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
            await database.remove_balance(interaction.guild.id, interaction.user.id, bet)
            await database.increment_gambling_count(interaction.guild.id, interaction.user.id, bet)
            view = ChinchiroGameView(interaction.user, bet)
            await interaction.followup.send(f"🎲 **チンチロリン開始！** (本日 {count+1}/{max_plays if max_plays > 0 else '無制限'}回目)\n賭け金: **{bet} {currency_name}**", view=view, ephemeral=True)
        except Exception as e:
            print(f"[ERROR] チンチロ開始: {e}")
            msg = "エラーが発生しました。時間をおいてもう一度お試しください。"
            if interaction.response.is_done():
                await interaction.followup.send(msg, ephemeral=True)
            else:
                await interaction.response.send_message(msg, ephemeral=True)


class ChinchiroGameView(discord.ui.View):
    def __init__(self, user, bet):
        super().__init__(timeout=60)
        self.user = user
        self.bet = bet
        self.player_rolls = 0
        self.player_history = []
        self.player_hand = None
        self.player_rank = 0
        self.player_name = ""
        self.player_mul = 1
        
        # ゲーム開始時にどの役にするかを事前抽選
        self.target_hand_type = self.determine_target_hand()

    def determine_target_hand(self):
        bot = common._bot_instance
        p_pinzoro = get_setting(bot, "GAMBLE_CHINCHIRO_RATE_PINZORO")
        if p_pinzoro is None: p_pinzoro = 0.02
        p_arashi = get_setting(bot, "GAMBLE_CHINCHIRO_RATE_ARASHI")
        if p_arashi is None: p_arashi = 0.05
        p_shigoro = get_setting(bot, "GAMBLE_CHINCHIRO_RATE_SHIGORO")
        if p_shigoro is None: p_shigoro = 0.08
        p_normal = get_setting(bot, "GAMBLE_CHINCHIRO_RATE_NORMAL_WIN")
        if p_normal is None: p_normal = 0.295
        p_hifumi = get_setting(bot, "GAMBLE_CHINCHIRO_RATE_HIFUMI")
        if p_hifumi is None: p_hifumi = 0.11
        p_lose = get_setting(bot, "GAMBLE_CHINCHIRO_RATE_LOSE")
        if p_lose is None: p_lose = 0.445
        
        total = p_pinzoro + p_arashi + p_shigoro + p_normal + p_hifumi + p_lose
        if total <= 0:
            total = 1.0
            
        r = random.random() * total
        if r < p_pinzoro:
            return "pinzoro"
        elif r < p_pinzoro + p_arashi:
            return "arashi"
        elif r < p_pinzoro + p_arashi + p_shigoro:
            return "shigoro"
        elif r < p_pinzoro + p_arashi + p_shigoro + p_normal:
            return "normal"
        elif r < p_pinzoro + p_arashi + p_shigoro + p_normal + p_hifumi:
            return "hifumi"
        else:
            return "lose"

    def generate_force_hand(self, hand_type):
        if hand_type == "pinzoro":
            return [1, 1, 1]
        elif hand_type == "arashi":
            num = random.randint(2, 6)
            return [num, num, num]
        elif hand_type == "shigoro":
            return [4, 5, 6]
        elif hand_type == "hifumi":
            return [1, 2, 3]
        elif hand_type == "normal":
            while True:
                num1 = random.randint(1, 6)
                num2 = random.randint(1, 6)
                if num1 != num2:
                    d = [num1, num1, num2]
                    h, _, _ = self.get_rank_and_score(d)
                    if h.startswith("出目"):
                        return d
        else:
            return self.generate_no_hand()

    def generate_no_hand(self):
        while True:
            d = [random.randint(1, 6) for _ in range(3)]
            d.sort()
            if d[0] != d[1] and d[1] != d[2]:
                if d != [1, 2, 3] and d != [4, 5, 6]:
                    return d

    def get_rank_and_score(self, d):
        bot = common._bot_instance
        mul_pinzoro = get_setting(bot, "GAMBLE_CHINCHIRO_MUL_PINZORO") or 5.0
        mul_arashi = get_setting(bot, "GAMBLE_CHINCHIRO_MUL_ARASHI") or 3.0
        mul_shigoro = get_setting(bot, "GAMBLE_CHINCHIRO_MUL_SHIGORO") or 2.0
        mul_hifumi = get_setting(bot, "GAMBLE_CHINCHIRO_MUL_HIFUMI") or -2.0
        mul_normal = get_setting(bot, "GAMBLE_CHINCHIRO_MUL_NORMAL") or 1.0

        d.sort()
        if d == [1,1,1]: return "ピンゾロ", 1000, mul_pinzoro
        if d == [2,2,2]: return "アラシ(2)", 900, mul_arashi
        if d == [3,3,3]: return "アラシ(3)", 800, mul_arashi
        if d == [4,4,4]: return "アラシ(4)", 700, mul_arashi
        if d == [5,5,5]: return "アラシ(5)", 600, mul_arashi
        if d == [6,6,6]: return "アラシ(6)", 500, mul_arashi
        if d == [4,5,6]: return "シゴロ", 400, mul_shigoro
        if d == [1,2,3]: return "ヒフミ", -100, mul_hifumi
        if d[0]==d[1]: return f"出目{d[2]}", 100+d[2], mul_normal
        if d[1]==d[2]: return f"出目{d[0]}", 100+d[0], mul_normal
        if d[0]==d[2]: return f"出目{d[1]}", 100+d[1], mul_normal
        return "役なし", 0, mul_normal

    @discord.ui.button(label="🎲 サイコロを振る！(残り3回)", style=discord.ButtonStyle.success)
    async def roll(self, interaction, button):
        if interaction.user != self.user: return
        
        self.player_rolls += 1
        
        # 1〜2回目は「役なし」で引っ張るリアル演出 (40%で早めに出る)
        is_final_roll = (self.player_rolls >= 3) or (random.random() < 0.4)
        if is_final_roll:
            pd = self.generate_force_hand(self.target_hand_type)
        else:
            pd = self.generate_no_hand()
            
        ph, pr, pm = self.get_rank_and_score(pd)
        self.player_history.append(f"{pd} {ph}")
        
        if ph != "役なし" or self.player_rolls >= 3:
            self.player_hand = pd
            self.player_rank = pr
            self.player_name = ph
            self.player_mul = pm
            
            button.disabled = True
            button.label = "🎲 プレイヤーの役確定"
            await interaction.response.edit_message(view=self)
            
            await self.run_npc_turn(interaction)
        else:
            button.label = f"🎲 サイコロを振る！(残り{3 - self.player_rolls}回)"
            embed = discord.Embed(title="🎲 チンチロリン進行中", color=discord.Color.blue())
            embed.add_field(name="👤 あなたの履歴", value="\n".join(self.player_history), inline=False)
            await interaction.response.edit_message(content=interaction.message.content, embed=embed, view=self)

    async def run_npc_turn(self, interaction):
        bot = interaction.client
        npc_rolls = 0
        npc_history = []
        npc_rank = 0
        npc_name = ""
        npc_mul = 1
        
        await asyncio.sleep(1.0)
        
        if self.player_name == "シゴロ":
            win_status = "player_win"
            npc_name = "なし"
            npc_history = ["出番なし"]
            npc_rank = 0
            npc_mul = 1
            pm = self.player_mul
            bm = npc_mul
        else:
            is_player_win_type = self.target_hand_type in ("pinzoro", "arashi", "shigoro", "normal")
            
            while npc_rolls < 3:
                npc_rolls += 1
                for _ in range(50):
                    bd = [random.randint(1,6) for _ in range(3)]
                    bh, br, bm = self.get_rank_and_score(bd)
                    if is_player_win_type:
                        # NPCはプレイヤーより弱い役
                        if br < self.player_rank: break
                    else:
                        # NPCはプレイヤーより強い役
                        if br > self.player_rank: break
                        
                npc_history.append(f"{bd} {bh}")
                if bh != "役なし" or npc_rolls >= 3:
                    npc_rank = br
                    npc_name = bh
                    npc_mul = bm
                    
                    # 強制敗北補正 (どうしてもNPCが強くならなかった場合)
                    if not is_player_win_type and br <= self.player_rank:
                        if self.player_rank == 0:
                            npc_rank = 101
                            npc_name = "出目1"
                            npc_mul = 1
                            npc_history[-1] = f"[2, 2, 1] 出目1"
                        elif self.player_rank < 106:
                            better_eye = (self.player_rank - 100) + 1
                            if better_eye > 6: better_eye = 6
                            npc_rank = 100 + better_eye
                            npc_name = f"出目{better_eye}"
                            npc_mul = 1
                            other = 1 if better_eye != 1 else 2
                            npc_history[-1] = f"[{other}, {other}, {better_eye}] 出目{better_eye}"
                    break
                    
            pr = self.player_rank
            br = npc_rank
            pm = self.player_mul
            bm = npc_mul
            
            if pr == br:
                win_status = "draw"
            elif self.player_name == "役なし" and npc_name == "役なし":
                win_status = "draw"
            elif pr > br:
                win_status = "player_win"
            else:
                win_status = "npc_win"
            
        res = ""
        color = discord.Color.default()
        currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
        tax_msg = ""
        
        if win_status == "draw":
            await database.add_balance(interaction.guild.id, self.user.id, self.bet)
            res = f"🤝 引き分け！お互い役なし\n賭け金 {self.bet} {currency_name} が戻りました。"
            color = discord.Color.light_grey()
        elif win_status == "player_win":
            win_mul = pm
            if bm < 0:
                win_mul = pm * abs(bm)
                
            win_amount = int(self.bet * win_mul)
            if get_setting(bot, "GAMBLE_TAX_ENABLED"):
                tax_rate = get_setting(bot, "GAMBLE_TAX_RATE")
                if tax_rate is None: tax_rate = 0.05
                tax_amount = int(win_amount * tax_rate)
                win_amount = win_amount - tax_amount
                tax_msg = f"\n※ カジノ手数料 ({tax_rate*100:.1f}%) として **{tax_amount:,} {currency_name}** が引かれました。"
                
            await database.add_balance(interaction.guild.id, self.user.id, self.bet + win_amount)
            res = f"🏆 勝ち！ {win_amount} {currency_name} 獲得！{tax_msg}"
            color = discord.Color.gold()
        else:
            loss_mul = bm if bm > 0 else 1
            if pm < 0:
                loss_mul = loss_mul * abs(pm)
                
            extra_loss = self.bet * (loss_mul - 1)
            if extra_loss > 0:
                current_bal = await database.get_balance(interaction.guild.id, self.user.id)
                if current_bal >= extra_loss:
                    await database.remove_balance(interaction.guild.id, self.user.id, extra_loss)
                    res = f"💀 負け… (合計 {self.bet * loss_mul} {currency_name} 没収)"
                else:
                    await database.remove_balance(interaction.guild.id, self.user.id, current_bal)
                    res = f"💀 負け… (残高不足のため、残高全額没収)"
            else:
                res = f"💀 負け… {self.bet} {currency_name} 没収"
            color = discord.Color.red()
            
        embed = discord.Embed(title="🎲 チンチロリン結果", color=color)
        embed.add_field(name="👤 あなたの履歴", value="\n".join(self.player_history), inline=False)
        embed.add_field(name="🤖 Botの履歴", value="\n".join(npc_history), inline=False)
        embed.add_field(name="最終結果", value=f"👤 {self.player_name} vs 🤖 {npc_name}\n\n**{res}**", inline=False)
        
        try:
            await interaction.edit_original_response(embed=embed, view=None)
        except Exception as e:
            print(f"[ERROR] run_npc_turn edit: {e}")
            try:
                await interaction.message.edit(embed=embed, view=None)
            except Exception:
                pass

        # ギャンブルログ送信
        embed_log = discord.Embed(
            title="🎲 ギャンブルログ: チンチロリン",
            color=discord.Color.gold() if win_status == "player_win" else (discord.Color.red() if win_status == "npc_win" else discord.Color.light_grey()),
            timestamp=discord.utils.utcnow()
        )
        embed_log.add_field(name="プレイヤー", value=f"{self.user.mention} (ID: {self.user.id})", inline=True)
        embed_log.add_field(name="賭け金", value=f"{self.bet:,} {currency_name}", inline=True)
        
        if win_status == "draw":
            embed_log.add_field(name="結果", value="引き分け 🤝", inline=True)
            embed_log.add_field(name="獲得額", value="±0", inline=True)
        elif win_status == "player_win":
            embed_log.add_field(name="結果", value="プレイヤー勝利 🏆", inline=True)
            embed_log.add_field(name="獲得額 (配当)", value=f"+{win_amount:,} {currency_name}", inline=True)
        else:
            embed_log.add_field(name="結果", value="ディーラー勝利 (負け) 💀", inline=True)
            actual_loss = self.bet
            if extra_loss > 0:
                actual_loss = self.bet + min(extra_loss, current_bal if 'current_bal' in locals() else extra_loss)
            embed_log.add_field(name="損失額", value=f"-{actual_loss:,} {currency_name}", inline=True)
            
        embed_log.add_field(name="プレイヤーの役", value=self.player_name, inline=True)
        embed_log.add_field(name="Botの役", value=npc_name, inline=True)
        await send_log(bot, interaction.guild, "gambling", embed_log)

        # 戦績記録
        try:
            extra_key = None
            if "ピンゾロ" in self.player_name:
                extra_key = "pinzoro"
            elif "アラシ" in self.player_name:
                extra_key = "arashi"
            elif "シゴロ" in self.player_name:
                extra_key = "shigoro"
            elif "ヒフミ" in self.player_name:
                extra_key = "hifumi"
            elif "出目" in self.player_name:
                extra_key = "normal"

            payout_val = win_amount if win_status == "player_win" else (self.bet if win_status == "draw" else 0)
            actual_loss_val = self.bet
            if win_status == "npc_win" and 'extra_loss' in locals() and extra_loss > 0:
                actual_loss_val = self.bet + min(extra_loss, current_bal if 'current_bal' in locals() else extra_loss)
            bet_val = actual_loss_val if win_status == "npc_win" else self.bet

            await database.record_game_result(
                interaction.guild.id, self.user.id, "chinchiro",
                is_win=(win_status == "player_win"),
                is_draw=(win_status == "draw"),
                bet=bet_val,
                payout=payout_val,
                extra_key=extra_key
            )
        except Exception as e:
            print(f"[ERROR] record_game_result (chinchiro): {e}")


class ChinchiroView(discord.ui.View):
    def __init__(self, show_stats: bool = True):
        super().__init__(timeout=None)
        if not show_stats:
            self.remove_item(self.stats_btn)

    @discord.ui.button(label="🎲 チンチロリンで遊ぶ", style=discord.ButtonStyle.primary, custom_id="persistent_chinchiro_btn")
    async def play(self, it, btn):
        await it.response.send_modal(ChinchiroBetModal())

    @discord.ui.button(label="📊 自分の戦績", style=discord.ButtonStyle.secondary, custom_id="persistent_chinchiro_stats_btn")
    async def stats_btn(self, it, btn):
        await show_user_game_stats(it, "chinchiro")
