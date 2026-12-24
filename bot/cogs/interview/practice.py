"""面接官コマンドの練習モード（/面接官 練習 <コマンド>）。

すべて本人だけに見える（ephemeral）ドライランで、実際のロール変更・削除・通貨発行・
告知送信・DB記録・ログ出力は一切行わない。
練習開始ボタンを押すと、Botが入界待機者役になってステップごとに指示を出す。
"""
import discord
from helpers import (
    NEW_MEMBER_ROLE_NAME,
    PENDING_MEMBER_ROLE_NAME,
    get_entry_grant_roles,
    get_role_by_setting,
    get_setting,
)

from cogs.interview_announce import (
    DEFAULT_MESSAGE,
    DEFAULT_REMINDER_MESSAGE,
    REMINDER_KEY,
    get_announce_times,
)

from .names import (
    NAME_PATTERN,
    NAME_RULE_TEXT,
    READING_PATTERN,
    is_self_apply_enabled,
    normalize_name,
)

PRACTICE_BADGE = "【練習モード】"
PRACTICE_FOOTER = "🧪 練習モード — 本人だけに表示されています。実際の変更・送信・記録は行われません。"


def _to_int(value) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def build_help_embed() -> discord.Embed:
    """`/面接官 help` と練習プレビューで共通利用するヘルプ Embed。"""
    embed = discord.Embed(
        title="🎤 面接官用コマンドの使い方",
        description="新規メンバーの入界手続きの処理を行うことができます。",
        color=discord.Color.blue(),
    )
    embed.add_field(
        name="1. /面接官 入界許可実行",
        value="このチャンネルに名前を書き込んだ待機メンバーの入界手続き（仮ロール付与、初期通貨付与、ログ出力など）を完了します。出戻りの人には初期通貨を配りません。",
        inline=False,
    )
    embed.add_field(
        name="2. /面接官 チャット削除 <件数>",
        value="チャンネル内のメッセージを指定された件数分、一括削除します。",
        inline=False,
    )
    embed.add_field(
        name="3. /面接官 入界パネル",
        value="入界待機者が自分で名前・よみかたを入力して入界できるパネルを、このチャンネルに設置します（運営・面接官・面接官統括が設置できます。パネルは自己申告型がONのときだけ使えます）。",
        inline=False,
    )
    embed.add_field(
        name="4. /面接官 告知パネル",
        value="時刻のボタンで入店の儀などの告知を送信できるパネルを、このチャンネルに設置します。",
        inline=False,
    )
    embed.add_field(
        name="5. /面接官 練習 <コマンド>",
        value="各コマンドの説明と実際の表示プレビューを本人だけに表示し、Botを入界待機者役にして安全に練習できます。",
        inline=False,
    )
    return embed


# ---------------------------------------------------------------- 入界許可実行（ロールプレイ）

class PracticeExecuteRoleplayView(discord.ui.View):
    def __init__(self, currency_name: str, grant_names: str, pending_name: str, scenario: str = "normal", step: int = 0):
        super().__init__(timeout=300)
        self.currency_name = currency_name
        self.grant_names = grant_names
        self.pending_name = pending_name
        self.scenario = scenario
        self.step = step
        self._build_buttons()

    def _build_buttons(self):
        self.clear_items()
        if self.step == 0:
            start = discord.ui.Button(label="練習を始める（Botが待機者役）", style=discord.ButtonStyle.success, emoji="🎮")
            start.callback = self._start
            self.add_item(start)
        elif self.step == 1:
            run_btn = discord.ui.Button(label="/面接官 入界許可実行（練習）", style=discord.ButtonStyle.primary, emoji="▶️")
            run_btn.callback = self._run_command
            self.add_item(run_btn)
            switch_dup = discord.ui.Button(label="名前重複で試す", style=discord.ButtonStyle.secondary, emoji="⚠️")
            switch_dup.callback = self._to_conflict
            self.add_item(switch_dup)
            switch_ret = discord.ui.Button(label="出戻りで試す", style=discord.ButtonStyle.secondary, emoji="🔁")
            switch_ret.callback = self._to_returning
            self.add_item(switch_ret)
        elif self.step == 2 and self.scenario == "conflict":
            ask_btn = discord.ui.Button(label="待機者に別の名前をお願いする", style=discord.ButtonStyle.primary, emoji="💬")
            ask_btn.callback = self._ask_new_name
            self.add_item(ask_btn)
        elif self.step == 3 and self.scenario == "conflict":
            retry_btn = discord.ui.Button(label="もう一度 /面接官 入界許可実行", style=discord.ButtonStyle.success, emoji="🔄")
            retry_btn.callback = self._complete
            self.add_item(retry_btn)
        elif self.step == 2 and self.scenario == "returning":
            done_btn = discord.ui.Button(label="出戻りの説明をして完了", style=discord.ButtonStyle.success, emoji="💬")
            done_btn.callback = self._complete_returning
            self.add_item(done_btn)
        else:
            again = discord.ui.Button(label="最初からもう一度練習", style=discord.ButtonStyle.secondary, emoji="🔁")
            again.callback = self._start
            self.add_item(again)

    async def _start(self, interaction: discord.Interaction):
        self.scenario = "normal"
        self.step = 1
        self._build_buttons()
        embed = discord.Embed(
            title="🧑 【待機者Bot】入界待機者が名前を書き込みました",
            description=(
                "💬 **待機者（Bot）**: 「はじめまして！面接よろしくお願いします。\n"
                "希望する名前は **東京都・世田谷区** です！」"
            ),
            color=discord.Color.teal(),
        )
        embed.add_field(
            name="👉 面接官への指示",
            value="名前が確認できたら、下の **「/面接官 入界許可実行（練習）」** ボタンを押してください。\n"
                  "（※別パターンも試したい場合は「名前重複で試す」「出戻りで試す」を押せます）",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _to_conflict(self, interaction: discord.Interaction):
        self.scenario = "conflict"
        self.step = 2
        self._build_buttons()
        embed = discord.Embed(
            title=f"{PRACTICE_BADGE} 名前重複が発生しました！",
            description=(
                "**チャンネルに送られる警告:**\n"
                f"⚠️ {interaction.user.mention} さんの希望した名前「東京都・世田谷区」は、すでに鯖内で使用されている名前です。\n"
                "別の名前をこのチャンネルに記入してください。\n"
                "（※名前が記入されたら、面接官の方は再度コマンドを実行してください）"
            ),
            color=discord.Color.orange(),
        )
        embed.add_field(
            name="👉 面接官への指示",
            value="処理が自動で中断されました。下の **「待機者に別の名前をお願いする」** を押して、再入力してもらいましょう。",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _ask_new_name(self, interaction: discord.Interaction):
        self.step = 3
        self._build_buttons()
        embed = discord.Embed(
            title="🧑 【待機者Bot】別の名前を記入しました",
            description="💬 **待機者（Bot）**: 「すみません、かぶっていましたね！\nでは **東京都・杉並区** でお願いします！」",
            color=discord.Color.teal(),
        )
        embed.add_field(
            name="👉 面接官への指示",
            value="新しい名前が記入されたら、下の **「もう一度 /面接官 入界許可実行」** を押して完了させましょう。",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _to_returning(self, interaction: discord.Interaction):
        self.scenario = "returning"
        self.step = 2
        self._build_buttons()
        embed = discord.Embed(
            title=f"{PRACTICE_BADGE} 出戻りメンバーの実行結果",
            description=(
                f"✅ {interaction.user.mention} の入界手続きを完了しました！\n"
                "❌ 初期通貨の配布失敗：出戻り（初期発行済み）のため配布していません。\n"
                f"名前変更: 元の名前 → 東京都・世田谷区\n"
                f"待機ロール: 「{self.pending_name}」を外し、「{self.grant_names}」を付与\n"
                f"現在の残高: 0 {self.currency_name}"
            ),
            color=discord.Color.gold(),
        )
        embed.add_field(
            name="👉 面接官への指示",
            value="出戻りの人には初期通貨は配布されません。待機者へ「お帰りなさい！初期通貨は以前受け取り済みのため付与されません」と案内して完了ボタンを押してください。",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _complete_returning(self, interaction: discord.Interaction):
        self.step = 9
        self._build_buttons()
        embed = discord.Embed(
            title="🎉 練習クリア！（出戻り対応）",
            description="💬 **待機者（Bot）**: 「なるほど、わかりました！案内ありがとうございます！」",
            color=discord.Color.green(),
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _run_command(self, interaction: discord.Interaction):
        await self._complete(interaction, chosen_name="東京都・世田谷区")

    async def _complete(self, interaction: discord.Interaction, chosen_name: str = "東京都・杉並区"):
        self.step = 9
        self._build_buttons()
        embed = discord.Embed(
            title="🎉 練習クリア！（入界許可実行）",
            description=(
                f"✅ 待機者（Bot）の入界手続きを完了しました！（1,000 {self.currency_name} 発行済み）\n"
                f"名前変更: 元の名前 → {chosen_name}\n"
                f"待機ロール: 「{self.pending_name}」を外し、「{self.grant_names}」を付与\n"
                f"現在の残高: 1,000 {self.currency_name}\n\n"
                f"💬 **待機者（Bot）**: 「手続きありがとうございます！これからよろしくお願いします！」"
            ),
            color=discord.Color.green(),
        )
        embed.add_field(
            name="面接官ログに出る内容",
            value=f"📝 **面接官アクション: 入界許可**\n対象メンバー・名前・付与ロール・初期発行額・面接官（{interaction.user.mention}）が記録されます。",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)


# ---------------------------------------------------------------- チャット削除（ロールプレイ）

class PracticeClearChatView(discord.ui.View):
    def __init__(self, step: int = 0):
        super().__init__(timeout=300)
        self.step = step
        self._build_buttons()

    def _build_buttons(self):
        self.clear_items()
        if self.step == 0:
            start = discord.ui.Button(label="練習を始める", style=discord.ButtonStyle.success, emoji="🎮")
            start.callback = self._start
            self.add_item(start)
        elif self.step == 1:
            b_zero = discord.ui.Button(label="0件で試す（ミス例）", style=discord.ButtonStyle.secondary)
            b_zero.callback = self._zero
            b_ok = discord.ui.Button(label="10件削除する（正解）", style=discord.ButtonStyle.primary, emoji="🧹")
            b_ok.callback = self._ok
            b_perm = discord.ui.Button(label="権限不足で試す", style=discord.ButtonStyle.danger)
            b_perm.callback = self._perm
            self.add_item(b_zero)
            self.add_item(b_ok)
            self.add_item(b_perm)
        else:
            again = discord.ui.Button(label="もう一度試す", style=discord.ButtonStyle.secondary, emoji="🔁")
            again.callback = self._start
            self.add_item(again)

    async def _start(self, interaction: discord.Interaction):
        self.step = 1
        self._build_buttons()
        embed = discord.Embed(
            title="🧑 【練習Bot】面接チャンネルが雑談で埋まっています",
            description="💬 **進行Bot**: 「面接を始める前に、直近の **10件** だけ削除してください。」",
            color=discord.Color.teal(),
        )
        embed.add_field(
            name="👉 面接官への指示",
            value="下のボタンで、実際にどんな結果が返るか試してみましょう。",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _zero(self, interaction: discord.Interaction):
        embed = discord.Embed(
            title=f"{PRACTICE_BADGE} 0件以下を指定した場合",
            description="Botの返信: `1以上の件数を指定してください。`\n\n👉 **指示**: 1以上の数字を指定して「10件削除する（正解）」を押してみましょう。",
            color=discord.Color.orange(),
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _perm(self, interaction: discord.Interaction):
        embed = discord.Embed(
            title=f"{PRACTICE_BADGE} Botの権限が足りない場合",
            description="❌ エラー: Botにこのチャンネルの「メッセージの管理」権限がありません。\nチャンネル設定でBotに権限を付与してください。\n\n👉 **指示**: 本番でこの表示が出たら、チャンネル権限でBotの「メッセージの管理」をONにしましょう。",
            color=discord.Color.red(),
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _ok(self, interaction: discord.Interaction):
        self.step = 2
        self._build_buttons()
        embed = discord.Embed(
            title="🎉 練習クリア！（チャット削除）",
            description="🧹 メッセージを 10 件削除しました。\n（練習なので実際のメッセージは消えていません）\n\n💬 **進行Bot**: 「スッキリしました！次の面接を始められます。」",
            color=discord.Color.green(),
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)


# ---------------------------------------------------------------- 入界パネル（ロールプレイ）

class PracticeEntryModal(discord.ui.Modal, title="入界手続き（練習）"):
    name_input = discord.ui.TextInput(label="名前", placeholder="例: 東京都・世田谷区", max_length=32, required=True)
    reading_input = discord.ui.TextInput(label="よみかた（ひらがな）", placeholder="例: とうきょうとせたがやく", max_length=64, required=True)

    async def on_submit(self, interaction: discord.Interaction):
        name = normalize_name(self.name_input.value)
        reading = normalize_name(self.reading_input.value)
        if not NAME_PATTERN.match(name):
            return await interaction.response.send_message(
                f"{PRACTICE_BADGE} ❌ 名前「{name}」に使えない文字が含まれています。\n{NAME_RULE_TEXT}\n👉 もう一度ボタンを押して、使える文字だけで試してみましょう。",
                ephemeral=True,
            )
        if not READING_PATTERN.match(reading):
            return await interaction.response.send_message(
                f"{PRACTICE_BADGE} ❌ よみかた「{reading}」はひらがなだけで入力してください。\n{NAME_RULE_TEXT}\n👉 もう一度ボタンを押して、ひらがなだけで試してみましょう。",
                ephemeral=True,
            )
        await interaction.response.send_message(
            f"🎉 **練習クリア！（入界パネル）**\n"
            f"✅ 形式チェック OK！本番なら「**{name}**」（{reading}）で登録され、チャンネルに以下が送られます：\n"
            f"> ✅ {interaction.user.mention} さんの入界手続きが完了しました！（名前: {name}）\n"
            f"💬 **待機者（Bot）**: 「入力できました！入界完了です、ありがとうございます！」\n"
            "（※練習なのでロール変更・通貨発行・DB記録は行っていません）",
            ephemeral=True,
        )


class PracticeEntryPanelView(discord.ui.View):
    def __init__(self, step: int = 0):
        super().__init__(timeout=300)
        self.step = step
        self._build_buttons()

    def _build_buttons(self):
        self.clear_items()
        if self.step == 0:
            start = discord.ui.Button(label="練習を始める（Botが待機者役）", style=discord.ButtonStyle.success, emoji="🎮")
            start.callback = self._start
            self.add_item(start)
        elif self.step == 1:
            place = discord.ui.Button(label="/面接官 入界パネル を設置（練習）", style=discord.ButtonStyle.primary, emoji="📌")
            place.callback = self._place
            self.add_item(place)
        else:
            btn = discord.ui.Button(label="入界手続きを開始（練習）", style=discord.ButtonStyle.success, emoji="📝")
            btn.callback = self._open_modal
            self.add_item(btn)

    async def _start(self, interaction: discord.Interaction):
        self.step = 1
        self._build_buttons()
        embed = discord.Embed(
            title="🧑 【待機者Bot】質問があります",
            description="💬 **待機者（Bot）**: 「こんにちは！自分で名前を入力して入界したいのですが、パネルが見当たりません…」",
            color=discord.Color.teal(),
        )
        embed.add_field(
            name="👉 面接官への指示",
            value="下の **「/面接官 入界パネル を設置（練習）」** ボタンを押して、待機者に入界パネルを出してあげましょう。",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _place(self, interaction: discord.Interaction):
        self.step = 2
        self._build_buttons()
        embed = discord.Embed(
            title="📝 入界手続き",
            description="下のボタンを押して、サーバーで使う「名前」と「よみかた」を入力してください。\n"
                        "名前・よみかたがサーバー内の人と被っていなければ、そのまま入界手続きが完了します。\n\n" + NAME_RULE_TEXT,
            color=discord.Color.green(),
        )
        embed.add_field(
            name="💬 待機者（Bot）＆ 面接官への指示",
            value="待機者（Bot）: 「パネルが出ました！押して入力してみますね。」\n"
                  "👉 下の **「入界手続きを開始（練習）」** を押すと、待機者と同じ入力画面を試せます。",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _open_modal(self, interaction: discord.Interaction):
        await interaction.response.send_modal(PracticeEntryModal())


# ---------------------------------------------------------------- 告知パネル（ロールプレイ）

class PracticeAnnouncePanelView(discord.ui.View):
    def __init__(self, bot, guild: discord.Guild, step: int = 0):
        super().__init__(timeout=300)
        self.bot = bot
        self.guild = guild
        self.step = step
        self.sent_time = False
        self._build_buttons()

    def _build_buttons(self):
        self.clear_items()
        if self.step == 0:
            start = discord.ui.Button(label="練習を始める（Botが待機者役）", style=discord.ButtonStyle.success, emoji="🎮")
            start.callback = self._start
            self.add_item(start)
        elif self.step == 1:
            place = discord.ui.Button(label="/面接官 告知パネル を設置（練習）", style=discord.ButtonStyle.primary, emoji="📌")
            place.callback = self._place
            self.add_item(place)
        else:
            for t in get_announce_times(self.bot, self.guild.id)[:19]:
                btn = discord.ui.Button(label=f"{t}（練習）", emoji="📢", style=discord.ButtonStyle.primary)
                btn.callback = self._make_announce_cb(t)
                self.add_item(btn)
            rem = discord.ui.Button(label="5分前告知（練習）", emoji="⏰", style=discord.ButtonStyle.danger)
            rem.callback = self._make_announce_cb(REMINDER_KEY)
            self.add_item(rem)

    async def _start(self, interaction: discord.Interaction):
        self.step = 1
        self._build_buttons()
        embed = discord.Embed(
            title="🧑 【待機者Bot】入店の儀の時間を確認したいです",
            description="💬 **待機者（Bot）**: 「今日の入店の儀は何時からですか？告知が出たら参加します！」",
            color=discord.Color.teal(),
        )
        embed.add_field(
            name="👉 面接官への指示",
            value="下の **「/面接官 告知パネル を設置（練習）」** ボタンを押して告知パネルを表示しましょう。",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    async def _place(self, interaction: discord.Interaction):
        self.step = 2
        self._build_buttons()
        announce_id = _to_int(get_setting(self.bot, "INTERVIEW_ANNOUNCE_CHANNEL_ID", self.guild.id))
        announce_ch = self.guild.get_channel_or_thread(announce_id) if announce_id else None
        announce_text = announce_ch.mention if announce_ch else "未設定"
        embed = discord.Embed(
            title="📢 告知パネル",
            description="面接官は時刻のボタンを押すと、その時刻の告知を送信できます。\n"
                        "「5分前告知」で開始5分前のお知らせを送信します。",
            color=discord.Color.from_rgb(255, 140, 190),
        )
        embed.add_field(name="告知チャンネル", value=announce_text, inline=False)
        embed.add_field(
            name="👉 面接官への指示",
            value="まず **時刻ボタン（例: 20:30 や 21:30）** を押して告知を送信してみましょう！",
            inline=False,
        )
        embed.set_footer(text=PRACTICE_FOOTER)
        await interaction.response.edit_message(embeds=[embed], view=self)

    def _make_announce_cb(self, key: str):
        async def _cb(interaction: discord.Interaction):
            guild_id = self.guild.id
            if key == REMINDER_KEY:
                label = "5分前告知"
                text = get_setting(self.bot, "INTERVIEW_ANNOUNCE_REMINDER_MESSAGE", guild_id) or DEFAULT_REMINDER_MESSAGE
            else:
                label = f"{key}の告知"
                text = (get_setting(self.bot, "INTERVIEW_ANNOUNCE_MESSAGE", guild_id) or DEFAULT_MESSAGE).replace("{time}", key)

            announce_id = _to_int(get_setting(self.bot, "INTERVIEW_ANNOUNCE_CHANNEL_ID", guild_id))
            announce_ch = self.guild.get_channel_or_thread(announce_id) if announce_id else None
            announce_label = announce_ch.mention if announce_ch else "（未設定）"

            notify_id = _to_int(get_setting(self.bot, "INTERVIEW_MANAGER_NOTIFY_CHANNEL_ID", guild_id))
            notify_ch = self.guild.get_channel_or_thread(notify_id) if notify_id else None
            notify_label = notify_ch.mention if notify_ch else "（未設定）"

            if key != REMINDER_KEY:
                self.sent_time = True
                next_guide = "💬 **待機者（Bot）**: 「告知ありがとうございます！参加します！」\n👉 **次の操作**: 開始5分前を想定して、赤い **「⏰ 5分前告知（練習）」** ボタンも押してみましょう。"
                title = f"{PRACTICE_BADGE} {label} の送信プレビュー"
                color = discord.Color.from_rgb(255, 140, 190)
            else:
                next_guide = "💬 **待機者（Bot）**: 「5分前ですね！VCに向かいます！」"
                title = "🎉 練習クリア！（告知パネル）" if self.sent_time else f"{PRACTICE_BADGE} 5分前告知 の送信プレビュー"
                color = discord.Color.green() if self.sent_time else discord.Color.from_rgb(255, 140, 190)

            embed = discord.Embed(title=title, description=str(text)[:2000], color=color)
            embed.add_field(
                name="本番で送信される先",
                value=f"告知チャンネル: {announce_label}\n統括への通知先: {notify_label}",
                inline=False,
            )
            embed.add_field(name="👉 待機者（Bot）＆ 次の指示", value=next_guide, inline=False)
            embed.set_footer(text=PRACTICE_FOOTER)
            await interaction.response.send_message(embed=embed, ephemeral=True)
        return _cb


def build_practice_response(bot, guild: discord.Guild, command_name: str) -> tuple[list[discord.Embed], discord.ui.View | None]:
    """指定された面接官コマンドの（説明 Embed + プレビュー Embed, 練習用 View）を返す。"""
    if command_name == "入界許可実行":
        currency_name = get_setting(bot, "CURRENCY_NAME", guild.id) or "コイン"
        grant_roles = get_entry_grant_roles(bot, guild)
        pending_role = get_role_by_setting(bot, guild, "PENDING_MEMBER_ROLE_ID", PENDING_MEMBER_ROLE_NAME)
        grant_names = "、".join(r.name for r in grant_roles) if grant_roles else NEW_MEMBER_ROLE_NAME
        pending_name = pending_role.name if pending_role else PENDING_MEMBER_ROLE_NAME

        desc_embed = discord.Embed(
            title="🎤 練習: /面接官 入界許可実行",
            description="このチャンネルの直近50件から、待機ロールを持ち名前を書き込んだメンバーを自動で検出し、入界手続きを完了するコマンドです。",
            color=discord.Color.teal(),
        )
        desc_embed.add_field(name="必要な権限", value="面接官ロール（Bot側:「メッセージ履歴を読む」「ロールの管理」「ニックネームの管理」＋ロール順位が対象より上）", inline=False)
        desc_embed.add_field(
            name="手順",
            value="1. 待機メンバーにこのチャンネルへ希望する名前を書き込んでもらう\n"
                  "2. `/面接官 入界許可実行` を実行する\n"
                  f"3. 待機ロール「{pending_name}」を外し、「{grant_names}」を付与・名前変更・初期通貨発行・ログ出力が自動で行われる",
            inline=False,
        )
        desc_embed.set_footer(text=PRACTICE_FOOTER)

        preview_embed = discord.Embed(
            title=f"{PRACTICE_BADGE} 本番での表示プレビュー",
            description=(
                f"✅ @待機メンバー の入界手続きを完了しました！（1,000 {currency_name} 発行済み）\n"
                "名前変更: 元の名前 → 希望ネーム\n"
                f"待機ロール: 「{pending_name}」を外しました\n"
                f"現在の残高: 1,000 {currency_name}\n"
                "自己紹介の転載: 転載済み"
            ),
            color=discord.Color.green(),
        )
        preview_embed.add_field(
            name="🎮 ロールプレイ練習",
            value="下の **「練習を始める（Botが待機者役）」** を押すと、Botが入界待機者として話しかけて指示を出します。",
            inline=False,
        )
        preview_embed.set_footer(text=PRACTICE_FOOTER)
        return [desc_embed, preview_embed], PracticeExecuteRoleplayView(currency_name, grant_names, pending_name)

    if command_name == "チャット削除":
        desc_embed = discord.Embed(
            title="🎤 練習: /面接官 チャット削除 <件数>",
            description="現在のチャンネル内のメッセージを、指定した件数分だけ一括削除するコマンドです。",
            color=discord.Color.teal(),
        )
        desc_embed.add_field(name="必要な権限", value="面接官ロール（Bot側: このチャンネルの「メッセージの管理」権限）", inline=False)
        desc_embed.add_field(name="引数", value="`count`（必須）: 削除するメッセージの件数（1以上の整数）", inline=False)
        desc_embed.add_field(name="注意", value="削除したメッセージは元に戻せません。練習ではメッセージは一切削除されません。", inline=False)
        desc_embed.set_footer(text=PRACTICE_FOOTER)

        preview_embed = discord.Embed(
            title=f"{PRACTICE_BADGE} 本番での表示プレビュー",
            description="成功時: `🧹 メッセージを 10 件削除しました。`\n"
                        "下の **「練習を始める」** を押すと、進行Botの指示に沿って成功・ミス・権限不足を試せます。",
            color=discord.Color.blue(),
        )
        preview_embed.set_footer(text=PRACTICE_FOOTER)
        return [desc_embed, preview_embed], PracticeClearChatView()

    if command_name == "入界パネル":
        enabled = is_self_apply_enabled(bot, guild.id)
        status_text = "🟢 ON（利用可能）" if enabled else "⚠️ OFF（ダッシュボードの面接官設定でONにするまで使えません）"

        desc_embed = discord.Embed(
            title="🎤 練習: /面接官 入界パネル",
            description="入界待機者が自分で名前・よみかたを入力して入界できるパネルを、このチャンネルに設置するコマンドです。",
            color=discord.Color.teal(),
        )
        desc_embed.add_field(name="必要な権限", value="運営・面接官・面接官統括のいずれかのロール", inline=False)
        desc_embed.add_field(name="現在の自己申告型設定", value=status_text, inline=False)
        desc_embed.set_footer(text=PRACTICE_FOOTER)

        preview_embed = discord.Embed(
            title="📝 入界手続き",
            description="下のボタンを押して、サーバーで使う「名前」と「よみかた」を入力してください。\n"
                        "名前・よみかたがサーバー内の人と被っていなければ、そのまま入界手続きが完了します。\n\n" + NAME_RULE_TEXT,
            color=discord.Color.green(),
        )
        preview_embed.add_field(
            name="🎮 ロールプレイ練習",
            value="下の **「練習を始める（Botが待機者役）」** を押すと、Botが待機者として質問し、パネル設置〜入力まで案内します。",
            inline=False,
        )
        preview_embed.set_footer(text=PRACTICE_FOOTER)
        return [desc_embed, preview_embed], PracticeEntryPanelView()

    if command_name == "告知パネル":
        announce_id = _to_int(get_setting(bot, "INTERVIEW_ANNOUNCE_CHANNEL_ID", guild.id))
        announce_ch = guild.get_channel_or_thread(announce_id) if announce_id else None
        announce_text = announce_ch.mention if announce_ch else "未設定（ダッシュボードの面接官設定で設定してください）"

        desc_embed = discord.Embed(
            title="🎤 練習: /面接官 告知パネル",
            description="時刻ボタンや「5分前告知」ボタンを押すだけで、入店の儀などの告知を告知チャンネルに送信し、面接官統括へ通知するパネルを設置します。",
            color=discord.Color.teal(),
        )
        desc_embed.add_field(name="必要な権限", value="面接官ロール", inline=False)
        desc_embed.add_field(name="現在の告知チャンネル", value=announce_text, inline=False)
        desc_embed.set_footer(text=PRACTICE_FOOTER)

        preview_embed = discord.Embed(
            title="📢 告知パネル",
            description="面接官は時刻のボタンを押すと、その時刻の告知を送信できます。\n"
                        "「5分前告知」で開始5分前のお知らせを送信します。\n"
                        "送信すると面接官統括にもお知らせが届きます。",
            color=discord.Color.from_rgb(255, 140, 190),
        )
        preview_embed.add_field(name="告知チャンネル", value=announce_text, inline=False)
        preview_embed.add_field(
            name="🎮 ロールプレイ練習",
            value="下の **「練習を始める（Botが待機者役）」** を押すと、待機者Botの呼びかけから告知送信→5分前告知まで順番に練習できます。",
            inline=False,
        )
        preview_embed.set_footer(text=PRACTICE_FOOTER)
        return [desc_embed, preview_embed], PracticeAnnouncePanelView(bot, guild)

    # help
    desc_embed = discord.Embed(
        title="🎤 練習: /面接官 help",
        description="面接官コマンドの一覧と簡潔な説明を、本人だけに見えるメッセージで表示するコマンドです。",
        color=discord.Color.teal(),
    )
    desc_embed.add_field(name="必要な権限", value="制限なし（誰でも確認可能）", inline=False)
    desc_embed.add_field(name="表示内容", value="下のプレビュー Embed がそのまま本人に表示されます。", inline=False)
    desc_embed.set_footer(text=PRACTICE_FOOTER)
    return [desc_embed, build_help_embed()], None
