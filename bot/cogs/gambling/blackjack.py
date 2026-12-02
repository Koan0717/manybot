"""ブラックジャック。"""
import discord
import datetime
import random
import database
from helpers import JST, get_setting, create_blackjack_deck, calculate_blackjack_score, send_log

from . import common
from .common import show_user_game_stats


class BlackjackBetModal(discord.ui.Modal, title='ブラックジャック：賭け金入力'):
    bet_input = discord.ui.TextInput(label='賭ける金額', placeholder='例: 1000', max_length=10, required=True)
    async def on_submit(self, interaction: discord.Interaction):
        try:
            bot = interaction.client
            max_bet = int(get_setting(bot, "GAMBLE_MAX_BET") or 100000)
            bet = int(self.bet_input.value)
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
            
            view = BlackjackGameView(interaction.user, bet)
            initial_blackjack_embed = await view.check_initial_blackjack()
            if initial_blackjack_embed:
                await interaction.followup.send(f"🃏 **ブラックジャック開始！** (本日 {count+1}/{max_plays if max_plays > 0 else '無制限'}回目)\n賭け金: **{bet} {currency_name}**", embed=initial_blackjack_embed, ephemeral=True)
            else:
                embed = view.build_embed(description="カードが配られました。どうしますか？")
                msg = await interaction.followup.send(f"🃏 **ブラックジャック開始！** (本日 {count+1}/{max_plays if max_plays > 0 else '無制限'}回目)\n賭け金: **{bet} {currency_name}**", embed=embed, view=view, ephemeral=True)
                view.message = msg
        except ValueError:
            try:
                await interaction.followup.send("金額は半角数字で入力してください。", ephemeral=True)
            except Exception:
                await interaction.response.send_message("金額は半角数字で入力してください。", ephemeral=True)
        except Exception as e:
            print(f"[ERROR] BlackjackBetModal: {e}")
            try:
                await interaction.followup.send("エラーが発生しました。", ephemeral=True)
            except Exception:
                await interaction.response.send_message("エラーが発生しました。", ephemeral=True)


class BlackjackGameView(discord.ui.View):
    def __init__(self, user, bet):
        super().__init__(timeout=60)
        self.user = user
        self.bet = bet
        self.deck = create_blackjack_deck()
        self.message = None
        
        # ゲーム開始時に結果を事前抽選
        self.target_outcome = self.determine_target_outcome()
        
        if self.target_outcome == "bj_win":
            # プレイヤーに強制的にブラックジャック(Aと10)を配る
            ace = next(c for c in self.deck if c['value'] == 'A')
            self.deck.remove(ace)
            ten = next(c for c in self.deck if c['value'] in ('10', 'J', 'Q', 'K'))
            self.deck.remove(ten)
            self.player_hand = [ace, ten]
            
            # ディーラーはBJ以外にする
            self.dealer_hand = [self.deck.pop(), self.deck.pop()]
            if calculate_blackjack_score(self.dealer_hand) == 21:
                returned_card = self.dealer_hand.pop()
                self.dealer_hand.append(self.deck.pop())
                self.deck.insert(0, returned_card)
        else:
            self.player_hand = [self.deck.pop(), self.deck.pop()]
            # 初期BJにならないように調整
            while calculate_blackjack_score(self.player_hand) == 21:
                returned_card = self.player_hand.pop()
                self.player_hand.append(self.deck.pop())
                self.deck.insert(0, returned_card)
            self.dealer_hand = [self.deck.pop(), self.deck.pop()]

    def determine_target_outcome(self):
        bot = common._bot_instance
        p_normal = get_setting(bot, "GAMBLE_BLACKJACK_RATE_NORMAL_WIN") or 0.38
        p_bj = get_setting(bot, "GAMBLE_BLACKJACK_RATE_BJ_WIN") or 0.05
        p_draw = get_setting(bot, "GAMBLE_BLACKJACK_RATE_DRAW") or 0.09
        p_lose = get_setting(bot, "GAMBLE_BLACKJACK_RATE_LOSE") or 0.48
        
        total = p_normal + p_bj + p_draw + p_lose
        if total <= 0: total = 1.0
        
        r = random.random() * total
        if r < p_normal:
            return "win"
        elif r < p_normal + p_bj:
            return "bj_win"
        elif r < p_normal + p_bj + p_draw:
            return "draw"
        else:
            return "lose"

    def format_hand(self, hand, hide_second=False):
        if hide_second:
            return f"{hand[0]['suit']} **{hand[0]['value']}**,  ❓ **?**"
        return ", ".join(f"{card['suit']} **{card['value']}**" for card in hand)

    def get_visible_score(self, hand, hide_second=False):
        if hide_second:
            return calculate_blackjack_score([hand[0]])
        return calculate_blackjack_score(hand)

    def build_embed(self, title="🃏 ブラックジャック", color=0x3498db, description="", is_final=False):
        embed = discord.Embed(title=title, color=color, description=description)
        
        dealer_cards = self.format_hand(self.dealer_hand, hide_second=not is_final)
        dealer_score = self.get_visible_score(self.dealer_hand, hide_second=not is_final)
        embed.add_field(
            name=f"🤖 ディーラー (Score: {dealer_score}{' + ?' if not is_final else ''})",
            value=dealer_cards,
            inline=False
        )
        
        player_cards = self.format_hand(self.player_hand)
        player_score = calculate_blackjack_score(self.player_hand)
        embed.add_field(
            name=f"👤 あなた (Score: {player_score})",
            value=player_cards,
            inline=False
        )
        return embed

    async def check_initial_blackjack(self):
        bot = common._bot_instance
        currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
        player_score = calculate_blackjack_score(self.player_hand)
        if player_score == 21:
            dealer_score = calculate_blackjack_score(self.dealer_hand)
            if dealer_score == 21:
                win_amount = self.bet
                await database.add_balance(self.user.guild.id, self.user.id, win_amount)
                title = "🤝 引き分け"
                color = discord.Color.light_grey()
                description = f"双方ブラックジャック！引き分け（プッシュ）です。\n**{win_amount} {currency_name}** が戻ります。"

                # ギャンブルログ送信
                embed_log = discord.Embed(title="🃏 ギャンブルログ: ブラックジャック", color=color, timestamp=discord.utils.utcnow())
                embed_log.add_field(name="プレイヤー", value=f"{self.user.mention} (ID: {self.user.id})", inline=True)
                embed_log.add_field(name="賭け金", value=f"{self.bet:,} {currency_name}", inline=True)
                embed_log.add_field(name="結果", value="引き分け (双方BJ) 🤝", inline=True)
                embed_log.add_field(name="獲得額", value="±0", inline=True)
                embed_log.add_field(name="プレイヤー手札", value=f"Score: {player_score}", inline=True)
                embed_log.add_field(name="ディーラー手札", value=f"Score: {dealer_score}", inline=True)
                await send_log(bot, self.user.guild, "gambling", embed_log)

                # 戦績記録 (双方BJ 引き分け)
                try:
                    await database.record_game_result(
                        self.user.guild.id, self.user.id, "blackjack",
                        is_win=False,
                        is_draw=True,
                        bet=self.bet,
                        payout=self.bet,
                        extra_key="bj_win"
                    )
                except Exception as e:
                    print(f"[ERROR] record_game_result (blackjack initial push): {e}")
            else:
                mul_bj = get_setting(bot, "GAMBLE_BLACKJACK_MUL_BJ") or 2.5
                win_amount = int(self.bet * mul_bj)
                tax_msg = ""
                if get_setting(bot, "GAMBLE_TAX_ENABLED"):
                    tax_rate = get_setting(bot, "GAMBLE_TAX_RATE")
                    if tax_rate is None: tax_rate = 0.05
                    net_profit = win_amount - self.bet
                    tax_amount = int(net_profit * tax_rate)
                    win_amount = self.bet + (net_profit - tax_amount)
                    tax_msg = f"\n※ カジノ手数料 ({tax_rate*100:.1f}%) として **{tax_amount:,} {currency_name}** が引かれました。"
                await database.add_balance(self.user.guild.id, self.user.id, win_amount)
                title = "🃏 ブラックジャック！"
                color = discord.Color.gold()
                description = f"ブラックジャック達成！\n**{win_amount} {currency_name}** 獲得！{tax_msg}"

                # ギャンブルログ送信
                embed_log = discord.Embed(title="🃏 ギャンブルログ: ブラックジャック", color=color, timestamp=discord.utils.utcnow())
                embed_log.add_field(name="プレイヤー", value=f"{self.user.mention} (ID: {self.user.id})", inline=True)
                embed_log.add_field(name="賭け金", value=f"{self.bet:,} {currency_name}", inline=True)
                embed_log.add_field(name="結果", value="プレイヤー勝利 (BJ) 🏆", inline=True)
                embed_log.add_field(name="獲得額 (配当)", value=f"+{win_amount - self.bet:,} {currency_name}", inline=True)
                embed_log.add_field(name="プレイヤー手札", value=f"Score: {player_score}", inline=True)
                embed_log.add_field(name="ディーラー手札", value=f"Score: {dealer_score}", inline=True)
                await send_log(bot, self.user.guild, "gambling", embed_log)

                # 戦績記録 (BJ勝利)
                try:
                    await database.record_game_result(
                        self.user.guild.id, self.user.id, "blackjack",
                        is_win=True,
                        is_draw=False,
                        bet=self.bet,
                        payout=win_amount,
                        extra_key="bj_win"
                    )
                except Exception as e:
                    print(f"[ERROR] record_game_result (blackjack bj win): {e}")
            return self.build_embed(title=title, color=color, description=description, is_final=True)
        return None

    async def on_timeout(self):
        for child in self.children:
            if not child.disabled:
                break
        else:
            return
        await self.resolve_stand(None)

    @discord.ui.button(label="カードを引く (Hit)", style=discord.ButtonStyle.success, emoji="🃏")
    async def hit(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user != self.user:
            return await interaction.response.send_message("これはあなたのゲームではありません。", ephemeral=True)
        if getattr(self, 'processing', False):
            try:
                await interaction.response.defer(ephemeral=True)
            except Exception:
                pass
            return
        self.processing = True
        try:
            await interaction.response.defer(ephemeral=True)
        except Exception:
            pass
        
        self.player_hand.append(self.deck.pop())
        score = calculate_blackjack_score(self.player_hand)
        
        currency_name = get_setting(interaction.client, "CURRENCY_NAME") or "コイン"
        if score > 21:
            await self.resolve_bust(interaction)
        elif score == 21:
            await self.resolve_stand(interaction)
        else:
            embed = self.build_embed(description="どうしますか？")
            try:
                await interaction.edit_original_response(embed=embed, view=self)
            except Exception:
                pass
            self.processing = False

    @discord.ui.button(label="勝負する (Stand)", style=discord.ButtonStyle.danger, emoji="🛑")
    async def stand(self, interaction: discord.Interaction, button: discord.ui.Button):
        if interaction.user != self.user:
            return await interaction.response.send_message("これはあなたのゲームではありません。", ephemeral=True)
        if getattr(self, 'processing', False):
            try:
                await interaction.response.defer(ephemeral=True)
            except Exception:
                pass
            return
        self.processing = True
        try:
            await interaction.response.defer(ephemeral=True)
        except Exception:
            pass
        
        await self.resolve_stand(interaction)

    async def resolve_bust(self, interaction: discord.Interaction):
        for child in self.children:
            child.disabled = True
        bot = interaction.client
        currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
        embed = self.build_embed(
            title="💀 バスト！",
            color=discord.Color.red(),
            description=f"手札の合計が21を超えました！\n**{self.bet} {currency_name}** 没収...",
            is_final=True
        )
        try:
            await interaction.edit_original_response(embed=embed, view=self)
        except Exception:
            try:
                if self.message:
                    await self.message.edit(embed=embed, view=self)
            except Exception:
                pass

        # ギャンブルログ送信
        player_score = calculate_blackjack_score(self.player_hand)
        dealer_score = calculate_blackjack_score(self.dealer_hand)
        embed_log = discord.Embed(title="🃏 ギャンブルログ: ブラックジャック", color=discord.Color.red(), timestamp=discord.utils.utcnow())
        embed_log.add_field(name="プレイヤー", value=f"{self.user.mention} (ID: {self.user.id})", inline=True)
        embed_log.add_field(name="賭け金", value=f"{self.bet:,} {currency_name}", inline=True)
        embed_log.add_field(name="結果", value="プレイヤー敗北 (バスト) 💀", inline=True)
        embed_log.add_field(name="損失額", value=f"-{self.bet:,} {currency_name}", inline=True)
        embed_log.add_field(name="プレイヤー手札", value=f"Score: {player_score}", inline=True)
        embed_log.add_field(name="ディーラー手札", value=f"Score: {self.get_visible_score(self.dealer_hand, hide_second=True)}", inline=True)
        await send_log(bot, interaction.guild, "gambling", embed_log)

        # 戦績記録 (バスト)
        try:
            await database.record_game_result(
                interaction.guild.id, self.user.id, "blackjack",
                is_win=False,
                is_draw=False,
                bet=self.bet,
                payout=0,
                extra_key="bust"
            )
        except Exception as e:
            print(f"[ERROR] record_game_result (blackjack bust): {e}")

    async def resolve_stand(self, interaction: discord.Interaction = None):
        bot = interaction.client if interaction else self.user.guild.me
        player_score = calculate_blackjack_score(self.player_hand)
        for child in self.children:
            child.disabled = True
            
        outcome = self.target_outcome
        if outcome == "bj_win":
            pass # bj_win is handled during initial check
            
        # ディーラーは17以上になるまでヒットし続ける
        while calculate_blackjack_score(self.dealer_hand) < 17:
            self.dealer_hand.append(self.deck.pop())
            
        dealer_score = calculate_blackjack_score(self.dealer_hand)
        
        currency_name = get_setting(bot, "CURRENCY_NAME") or "コイン"
        win_amount = 0
        is_win = False
        mul_normal = get_setting(bot, "GAMBLE_BLACKJACK_MUL_NORMAL") or 2.0
        tax_msg = ""
        
        if dealer_score > 21:
            win_amount = int(self.bet * mul_normal)
            is_win = True
            title = "🏆 勝ち！"
            color = discord.Color.gold()
        elif player_score > dealer_score:
            win_amount = int(self.bet * mul_normal)
            is_win = True
            title = "🏆 勝ち！"
            color = discord.Color.gold()
        elif player_score < dealer_score:
            title = "💀 負け…"
            color = discord.Color.red()
            description = f"ディーラーに敗北しました...\n**{self.bet} {currency_name}** 没収..."
        else:
            win_amount = self.bet
            title = "🤝 引き分け"
            color = discord.Color.light_grey()
            description = f"引き分け（プッシュ）です。\n**{win_amount} {currency_name}** が戻ります。"
            
        if is_win:
            if get_setting(bot, "GAMBLE_TAX_ENABLED"):
                tax_rate = get_setting(bot, "GAMBLE_TAX_RATE")
                if tax_rate is None: tax_rate = 0.05
                net_profit = win_amount - self.bet
                tax_amount = int(net_profit * tax_rate)
                win_amount = self.bet + (net_profit - tax_amount)
                tax_msg = f"\n※ カジノ手数料 ({tax_rate*100:.1f}%) として **{tax_amount:,} {currency_name}** が引かれました。"
            
            if dealer_score > 21:
                description = f"ディーラーがバストしました！\n**{win_amount} {currency_name}** 獲得！{tax_msg}"
            else:
                description = f"ディーラーを上回りました！\n**{win_amount} {currency_name}** 獲得！{tax_msg}"
            
        embed = self.build_embed(title=title, color=color, description=description, is_final=True)

        # UIを先に更新する (遅延を防ぐため)
        # ※ タイムアウト時(interaction=None)は必ず self.message(本人用のエフェメラル)を編集する。
        #    パネルのボタン→モーダル送信の interaction.edit_original_response() は
        #    エフェメラルではなくパネル本体を編集してしまうため使わない。
        if interaction:
            try:
                await interaction.edit_original_response(embed=embed, view=self)
            except Exception:
                try:
                    if self.message:
                        await self.message.edit(embed=embed, view=self)
                except Exception:
                    pass
        else:
            try:
                if self.message:
                    await self.message.edit(embed=embed, view=self)
            except Exception:
                pass

        if win_amount > 0:
            await database.add_balance(interaction.guild.id if interaction else self.user.guild.id, self.user.id, win_amount)

        # ギャンブルログ送信
        embed_log = discord.Embed(title="🃏 ギャンブルログ: ブラックジャック", color=color, timestamp=discord.utils.utcnow())
        embed_log.add_field(name="プレイヤー", value=f"{self.user.mention} (ID: {self.user.id})", inline=True)
        embed_log.add_field(name="賭け金", value=f"{self.bet:,} {currency_name}", inline=True)
        
        if dealer_score > 21:
            embed_log.add_field(name="結果", value="プレイヤー勝利 (ディーラーバスト) 🏆", inline=True)
            embed_log.add_field(name="獲得額 (配当)", value=f"+{win_amount - self.bet:,} {currency_name}", inline=True)
        elif player_score > dealer_score:
            embed_log.add_field(name="結果", value="プレイヤー勝利 🏆", inline=True)
            embed_log.add_field(name="獲得額 (配当)", value=f"+{win_amount - self.bet:,} {currency_name}", inline=True)
        elif player_score < dealer_score:
            embed_log.add_field(name="結果", value="プレイヤー敗北 💀", inline=True)
            embed_log.add_field(name="損失額", value=f"-{self.bet:,} {currency_name}", inline=True)
        else:
            embed_log.add_field(name="結果", value="引き分け 🤝", inline=True)
            embed_log.add_field(name="獲得額", value="±0", inline=True)
            
        embed_log.add_field(name="プレイヤー手札", value=f"Score: {player_score}", inline=True)
        embed_log.add_field(name="ディーラー手札", value=f"Score: {dealer_score}", inline=True)
        await send_log(bot, interaction.guild if interaction else self.user.guild, "gambling", embed_log)

        # 戦績記録
        try:
            g_id = interaction.guild.id if interaction else self.user.guild.id
            is_draw_val = (player_score == dealer_score and not is_win and dealer_score <= 21)
            extra_k = "normal_win" if is_win else None
            await database.record_game_result(
                g_id, self.user.id, "blackjack",
                is_win=is_win,
                is_draw=is_draw_val,
                bet=self.bet,
                payout=win_amount if is_win else (self.bet if is_draw_val else 0),
                extra_key=extra_k
            )
        except Exception as e:
            print(f"[ERROR] record_game_result (blackjack resolve_stand): {e}")


class BlackjackView(discord.ui.View):
    def __init__(self, show_stats: bool = True):
        super().__init__(timeout=None)
        if not show_stats:
            self.remove_item(self.stats_btn)

    @discord.ui.button(label="🃏 ブラックジャックで遊ぶ", style=discord.ButtonStyle.primary, custom_id="persistent_blackjack_btn")
    async def play(self, it, btn):
        await it.response.send_modal(BlackjackBetModal())

    @discord.ui.button(label="📊 自分の戦績", style=discord.ButtonStyle.secondary, custom_id="persistent_blackjack_stats_btn")
    async def stats_btn(self, it, btn):
        await show_user_game_stats(it, "blackjack")
