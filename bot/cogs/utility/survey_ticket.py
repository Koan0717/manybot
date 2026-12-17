"""アンケートチケット: ボタンから質問・選択肢に回答し、指定チャンネルへ回答結果を投稿する。"""
import datetime

import discord

import database
from helpers import JST


def format_survey_answer(val, required: bool = False) -> str:
    if isinstance(val, list):
        items = [str(v).strip() for v in val if str(v).strip()]
        return "、".join(items) if items else "（未回答）"
    if val is not None and str(val).strip():
        return str(val).strip()
    return "（未回答）"


def build_survey_ticket_result_embeds(
    panel: dict,
    user,
    questions: list[dict],
    answers: dict,
    submitted_at: datetime.datetime,
    response_id: int | None = None,
) -> list[discord.Embed]:
    """回答結果を送信先チャンネルに投稿する Embed 一覧を作成する。"""
    if submitted_at.tzinfo is None:
        submitted_at = submitted_at.replace(tzinfo=JST)
    jst_dt = submitted_at.astimezone(JST)

    panel_title = (panel.get("panel_title") or "アンケート").strip() or "アンケート"
    user_display = getattr(user, "display_name", None) or getattr(user, "name", None) or str(user.id)
    user_name = getattr(user, "name", None) or user_display
    user_mention = getattr(user, "mention", None) or f"<@{user.id}>"
    avatar_url = getattr(getattr(user, "display_avatar", None), "url", None)

    author_name = f"{user_display}（@{user_name}）"[:256]
    author_kwargs = {"name": author_name}
    if avatar_url:
        author_kwargs["icon_url"] = avatar_url

    first = discord.Embed(
        title=f"📋 {panel_title} 回答結果"[:256],
        description=(
            f"**回答者:** {user_mention}（{user_display} / ID: `{user.id}`）\n"
            f"**回答日時:** {discord.utils.format_dt(submitted_at, 'F')}（{jst_dt.strftime('%Y/%m/%d %H:%M:%S')} JST）"
        ),
        color=discord.Color.teal(),
        timestamp=submitted_at,
    )
    first.set_author(**author_kwargs)

    embeds = [first]
    for i, q in enumerate(questions, start=1):
        name = f"Q{i}. {q.get('title', '')}"[:256]
        value = format_survey_answer(answers.get(q.get("id")), bool(q.get("required")))[:1024]
        current = embeds[-1]
        if len(current) + len(name) + len(value) > 5800 or len(current.fields) >= 25:
            current = discord.Embed(
                title=f"📋 {panel_title}（続き）"[:256],
                color=discord.Color.teal(),
                timestamp=submitted_at,
            )
            current.set_author(**author_kwargs)
            embeds.append(current)
        current.add_field(name=name, value=value, inline=False)

    footer_text = f"{panel_title} ・ #{response_id}" if response_id is not None else panel_title
    embeds[-1].set_footer(text=footer_text[:180])
    return embeds


class SurveyTicketTextModal(discord.ui.Modal):
    def __init__(self, flow: "SurveyTicketFlowView", question: dict):
        super().__init__(title=(question.get("title") or "回答")[:45], timeout=600)
        self.flow = flow
        self.question = question
        current = flow.answers.get(question["id"])
        self.input = discord.ui.TextInput(
            label=(question.get("title") or "回答")[:45],
            style=discord.TextStyle.paragraph,
            required=bool(question.get("required")),
            max_length=1000,
            default=current if isinstance(current, str) else None,
        )
        self.add_item(self.input)

    async def on_submit(self, interaction: discord.Interaction):
        text = self.input.value.strip()
        if text:
            self.flow.answers[self.question["id"]] = text
        else:
            self.flow.answers.pop(self.question["id"], None)
        self.flow.index += 1
        await self.flow.render(interaction)


class SurveyTicketChoiceSelect(discord.ui.Select):
    def __init__(self, flow: "SurveyTicketFlowView", question: dict):
        options_text = [str(o) for o in question.get("options", [])][:25]
        current = flow.answers.get(question["id"])
        selected = set(current if isinstance(current, list) else [current] if current else [])
        multi = question.get("type") == "multi"
        super().__init__(
            placeholder="複数選択できます" if multi else "1つ選んでください",
            min_values=1,
            max_values=len(options_text) if multi else 1,
            options=[
                discord.SelectOption(label=o[:100], value=str(i), default=o in selected)
                for i, o in enumerate(options_text)
            ],
            row=0,
        )
        self.flow = flow
        self.question = question
        self.options_text = options_text

    async def callback(self, interaction: discord.Interaction):
        picked = [self.options_text[int(v)] for v in self.values]
        if self.question.get("type") == "multi":
            self.flow.answers[self.question["id"]] = picked
        else:
            self.flow.answers[self.question["id"]] = picked[0]
        self.flow.index += 1
        await self.flow.render(interaction)


class SurveyTicketFlowView(discord.ui.View):
    """回答者本人にだけ見えるメッセージで、1問ずつ回答し確認後に送信する。"""

    def __init__(self, panel: dict, user_id: int):
        super().__init__(timeout=900)
        self.panel = panel
        self.questions = [q for q in (panel.get("survey_questions") or []) if isinstance(q, dict) and q.get("id")]
        self.user_id = user_id
        self.answers: dict = {}
        self.index = 0

    def _build(self) -> discord.Embed:
        self.clear_items()
        total = len(self.questions)
        panel_title = (self.panel.get("panel_title") or "アンケート").strip() or "アンケート"

        if self.index >= total:
            embed = discord.Embed(
                title=f"📋 {panel_title} — 回答の確認"[:256],
                description="以下の内容で送信します。よろしければ「送信する」を押してください。",
                color=discord.Color.teal(),
            )
            omitted = 0
            for i, q in enumerate(self.questions, start=1):
                name = f"Q{i}. {q.get('title', '')}"[:256]
                val = format_survey_answer(self.answers.get(q["id"]), bool(q.get("required")))[:1024]
                if len(embed) + len(name) + len(val) > 5600 or len(embed.fields) >= 24:
                    omitted = total - i + 1
                    break
                embed.add_field(name=name, value=val, inline=False)
            if omitted > 0:
                embed.add_field(name="...", value=f"ほか {omitted} 問の回答も含めて送信されます。", inline=False)

            self._add_button("送信する", discord.ButtonStyle.success, self.on_submit, emoji="✅")
            if total > 0:
                self._add_button("戻る", discord.ButtonStyle.secondary, self.on_back, emoji="◀")
            self._add_button("やめる", discord.ButtonStyle.danger, self.on_cancel)
            return embed

        q = self.questions[self.index]
        qtype = q.get("type")
        required = bool(q.get("required"))
        embed = discord.Embed(
            title=f"Q{self.index + 1} / {total}" + ("（必須）" if required else "（任意）"),
            description=f"**{q.get('title', '')}**"[:4096],
            color=discord.Color.teal(),
        )
        if q.get("description"):
            embed.add_field(name="補足", value=str(q["description"])[:1024], inline=False)
        if q["id"] in self.answers:
            embed.add_field(
                name="現在の回答",
                value=format_survey_answer(self.answers.get(q["id"]), required)[:1024],
                inline=False,
            )

        if qtype in ("single", "multi") and q.get("options"):
            self.add_item(SurveyTicketChoiceSelect(self, q))
        else:
            self._add_button("回答を入力", discord.ButtonStyle.primary, self.on_text, emoji="✏️")

        if self.index > 0:
            self._add_button("戻る", discord.ButtonStyle.secondary, self.on_back, emoji="◀")
        if q["id"] in self.answers:
            self._add_button("次へ", discord.ButtonStyle.secondary, self.on_skip, emoji="▶")
        elif not required:
            self._add_button("スキップ", discord.ButtonStyle.secondary, self.on_skip)
        self._add_button("やめる", discord.ButtonStyle.danger, self.on_cancel)
        return embed

    def _add_button(self, label: str, style: discord.ButtonStyle, handler, emoji: str | None = None):
        btn = discord.ui.Button(label=label, style=style, emoji=emoji, row=1)
        btn.callback = handler
        self.add_item(btn)

    async def render(self, interaction: discord.Interaction, notice: str | None = None):
        embed = self._build()
        await interaction.response.edit_message(content=notice, embed=embed, view=self)

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        return interaction.user.id == self.user_id

    async def on_text(self, interaction: discord.Interaction):
        await interaction.response.send_modal(SurveyTicketTextModal(self, self.questions[self.index]))

    async def on_back(self, interaction: discord.Interaction):
        self.index = max(0, self.index - 1)
        await self.render(interaction)

    async def on_skip(self, interaction: discord.Interaction):
        self.index += 1
        await self.render(interaction)

    async def on_cancel(self, interaction: discord.Interaction):
        self.stop()
        await interaction.response.edit_message(content="回答を中止しました。", embed=None, view=None)

    async def on_submit(self, interaction: discord.Interaction):
        guild = interaction.guild
        channel_id = getattr(interaction.channel, "id", None) or getattr(interaction, "channel_id", None)
        panel = await database.get_custom_ticket_panel(guild.id, channel_id, self.panel["id"])
        if not panel or panel.get("panel_type") != "survey_ticket":
            self.stop()
            await interaction.response.edit_message(
                content="❌ このアンケートパネルは削除または変更されました。",
                embed=None,
                view=None,
            )
            return

        target_role_ids = {int(rid) for rid in panel.get("target_role_ids", []) if str(rid).isdigit()}
        user_role_ids = {r.id for r in getattr(interaction.user, "roles", [])}
        if target_role_ids and not (target_role_ids & user_role_ids):
            self.stop()
            await interaction.response.edit_message(
                content="❌ このアンケートに回答する権限がありません。",
                embed=None,
                view=None,
            )
            return

        questions = [q for q in (panel.get("survey_questions") or []) if isinstance(q, dict) and q.get("id")]
        if not questions:
            self.stop()
            await interaction.response.edit_message(
                content="❌ このアンケートには質問が設定されていません。",
                embed=None,
                view=None,
            )
            return

        valid_ids = {q["id"] for q in questions}
        answers = {k: v for k, v in self.answers.items() if k in valid_ids}
        missing = [i for i, q in enumerate(questions) if q.get("required") and not answers.get(q["id"])]
        if missing:
            self.panel = panel
            self.questions = questions
            self.answers = answers
            self.index = missing[0]
            await self.render(interaction, notice="⚠️ 必須の質問に回答してください。")
            return

        output_channel_id = panel.get("output_channel_id")
        dest_channel = None
        if output_channel_id:
            dest_channel = guild.get_channel(int(output_channel_id))
            if dest_channel is None and hasattr(guild, "fetch_channel"):
                try:
                    dest_channel = await guild.fetch_channel(int(output_channel_id))
                except Exception:
                    dest_channel = None
        if dest_channel is None:
            await self.render(
                interaction,
                notice="⚠️ 送信先チャンネルが見つかりません。管理者にダッシュボードでの設定を確認してもらってください。",
            )
            return

        await interaction.response.defer()

        submitted_at = datetime.datetime.now(JST)
        questions_snapshot = [
            {"id": q["id"], "title": q.get("title", ""), "type": q.get("type", "text")}
            for q in questions
        ]
        user = interaction.user
        user_name = getattr(user, "name", None) or getattr(user, "display_name", str(user.id))
        user_display = getattr(user, "display_name", None) or user_name

        response_id = await database.create_survey_ticket_response(
            guild.id,
            panel["id"],
            user.id,
            user_name,
            user_display,
            answers,
            questions_snapshot,
            single_response_only=bool(panel.get("single_response_only")),
        )
        if response_id is None:
            self.stop()
            await interaction.edit_original_response(
                content="❌ このアンケートには既に回答済みです（1人1回のみ回答可能です）。",
                embed=None,
                view=None,
            )
            return

        embeds = build_survey_ticket_result_embeds(
            panel, user, questions, answers, submitted_at, response_id=response_id
        )
        mentions = []
        for rid in panel.get("mention_role_ids", []):
            try:
                role = guild.get_role(int(rid))
                if role:
                    mentions.append(role.mention)
            except Exception:
                pass
        mention_str = " ".join(mentions) or None

        panel_title = (panel.get("panel_title") or "アンケート").strip() or "アンケート"
        try:
            if isinstance(dest_channel, discord.ForumChannel):
                tags = (
                    [dest_channel.available_tags[0]]
                    if dest_channel.flags.require_tag and dest_channel.available_tags
                    else []
                )
                thread_name = f"【{panel_title}】{user_display}（{submitted_at.strftime('%Y/%m/%d %H:%M')}）"[:100]
                created = await dest_channel.create_thread(
                    name=thread_name,
                    content=mention_str,
                    embed=embeds[0],
                    applied_tags=tags,
                )
                dest_target = created.thread
                out_ch_id = created.thread.id
                out_msg_id = created.message.id
            else:
                first_msg = await dest_channel.send(content=mention_str, embed=embeds[0])
                dest_target = dest_channel
                out_ch_id = dest_channel.id
                out_msg_id = first_msg.id
            for extra in embeds[1:]:
                await dest_target.send(embed=extra)
        except discord.Forbidden:
            try:
                await database.delete_survey_ticket_response(guild.id, response_id)
            except Exception:
                pass
            await interaction.edit_original_response(
                content=f"❌ 送信先チャンネル（{dest_channel.mention}）へ送信する権限がBotにありません。",
                embed=self._build(),
                view=self,
            )
            return
        except Exception as e:
            print(f"[SurveyTicket Error] Failed to post response: {e}")
            try:
                await database.delete_survey_ticket_response(guild.id, response_id)
            except Exception:
                pass
            await interaction.edit_original_response(
                content=f"❌ 送信先チャンネルへの投稿に失敗しました: {e}",
                embed=self._build(),
                view=self,
            )
            return

        try:
            await database.update_survey_ticket_response_message(guild.id, response_id, out_ch_id, out_msg_id)
        except Exception as e:
            print(f"[SurveyTicket Error] Failed to update response message id: {e}")

        self.stop()
        await interaction.edit_original_response(
            content="✅ アンケートの回答を送信しました。ご協力ありがとうございました！",
            embed=None,
            view=None,
        )


class SurveyTicketPanelButton(
    discord.ui.DynamicItem[discord.ui.Button],
    template=r"survey_ticket_panel:(?P<panel_id>[0-9]+)",
):
    """アンケートチケット用の固有 custom_id ボタン。"""

    def __init__(self, panel_id: int, label: str = "アンケートに回答する", emoji: str = None):
        super().__init__(discord.ui.Button(
            label=(label or "アンケートに回答する")[:80],
            emoji=emoji or None,
            style=discord.ButtonStyle.primary,
            custom_id=f"survey_ticket_panel:{panel_id}",
        ))
        self.panel_id = panel_id

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: discord.ui.Button, match, /):
        return cls(int(match["panel_id"]))

    async def callback(self, interaction: discord.Interaction):
        try:
            guild = interaction.guild
            channel_id = getattr(interaction.channel, "id", None) or getattr(interaction, "channel_id", None)
            panel = await database.get_custom_ticket_panel(guild.id, channel_id, self.panel_id)
            if not panel or panel.get("panel_type") != "survey_ticket":
                return await interaction.response.send_message(
                    "❌ パネルの設定が見つかりません。設定が削除または変更された可能性があります。",
                    ephemeral=True,
                )

            target_role_ids = {int(rid) for rid in panel.get("target_role_ids", []) if str(rid).isdigit()}
            user_role_ids = {r.id for r in getattr(interaction.user, "roles", [])}
            if target_role_ids and not (target_role_ids & user_role_ids):
                return await interaction.response.send_message(
                    "❌ このアンケートに回答する権限がありません。",
                    ephemeral=True,
                )

            questions = [q for q in (panel.get("survey_questions") or []) if isinstance(q, dict) and q.get("id")]
            if not questions:
                return await interaction.response.send_message(
                    "❌ このアンケートには質問が設定されていません。管理者に設定を依頼してください。",
                    ephemeral=True,
                )

            if not panel.get("output_channel_id"):
                return await interaction.response.send_message(
                    "❌ 送信先チャンネルが設定されていません。管理者に設定を依頼してください。",
                    ephemeral=True,
                )

            if panel.get("single_response_only"):
                if await database.has_survey_ticket_response(guild.id, panel["id"], interaction.user.id):
                    return await interaction.response.send_message(
                        "❌ このアンケートには既に回答済みです（1人1回のみ回答可能です）。",
                        ephemeral=True,
                    )

            view = SurveyTicketFlowView(panel, interaction.user.id)
            await interaction.response.send_message(embed=view._build(), view=view, ephemeral=True)
        except Exception as e:
            print(f"[SurveyTicket Error] {e}")
            if not interaction.response.is_done():
                await interaction.response.send_message(f"❌ エラーが発生しました: {e}", ephemeral=True)
            else:
                await interaction.followup.send(f"❌ エラーが発生しました: {e}", ephemeral=True)
