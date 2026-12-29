import discord
from discord.ext import commands, tasks
import database
from helpers import apply_bot_nicknames

class IPC(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.check_panel_requests.start()
        self.heartbeat.start()

    def cog_unload(self):
        self.check_panel_requests.cancel()
        self.heartbeat.cancel()

    @tasks.loop(seconds=5.0)
    async def check_panel_requests(self):
        try:
            guild_ids = [g.id for g in self.bot.guilds]
            requests = await database.get_panel_requests(guild_ids)
            for req in requests:
                try:
                    req_id = req["id"]
                    guild_id = req["guild_id"]
                    channel_id = req["channel_id"]
                    panel_type = req["panel_type"]

                    guild = self.bot.get_guild(guild_id)
                    if not guild:
                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    if channel_id == 0:
                        # ... Reload logic ...
                        if panel_type == "reload_eval":
                            try:
                                await self.bot.fetch_and_cache_evaluation_config(guild_id)
                                print(f"[IPC] Reloaded evaluation settings for guild {guild_id}: {self.bot.evaluation_settings[guild_id]}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to reload evaluation settings for guild {guild_id}: {e}")
                        
                        elif panel_type == "reload_bot_settings":
                            try:
                                self.bot.bot_settings = await database.load_settings()
                                await apply_bot_nicknames(self.bot)
                                print(f"[IPC] Reloaded bot_settings for all guilds")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to reload bot_settings: {e}")

                        elif panel_type == "reload_bot_and_role_prices":
                            try:
                                self.bot.bot_settings = await database.load_settings()
                                db_role_prices = await database.get_all_role_room_prices()
                                self.bot.role_room_prices.clear()
                                for g_id, prices in db_role_prices.items():
                                    if g_id not in self.bot.role_room_prices:
                                        self.bot.role_room_prices[g_id] = {}
                                    for rp in prices:
                                        self.bot.role_room_prices[g_id][(rp["role_key"], rp["room_type"], rp["duration"])] = rp["price"]
                                await apply_bot_nicknames(self.bot)
                                print(f"[IPC] Reloaded bot_settings and role_room_prices")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to reload bot and role prices: {e}")

                        elif panel_type == "reload_rank_and_bot_settings":
                            try:
                                self.bot.bot_settings = await database.load_settings()
                                db_rank_settings = await database.get_all_rank_settings()
                                for s in db_rank_settings:
                                    if s["guild_id"] == guild_id:
                                        self.bot.rank_settings_cache[guild_id] = {
                                            "whitelist": set(s["whitelist"]),
                                            "blacklist": set(s["blacklist"]),
                                            "categories": set(s["categories"]),
                                            "blacklist_categories": set(s["blacklist_categories"])
                                        }
                                await apply_bot_nicknames(self.bot)
                                print(f"[IPC] Reloaded rank and bot_settings for guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to reload rank and bot settings: {e}")

                        elif panel_type == "reload_vc_triggers":
                            try:
                                self.bot.auto_vc_triggers = set(await database.get_auto_vc_triggers())
                                db_configs = await database.get_all_auto_vc_configs()
                                self.bot.auto_vc_configs = { c["channel_id"]: c for c in db_configs }
                                print(f"[IPC] Reloaded VC triggers: {len(self.bot.auto_vc_triggers)} triggers")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to reload vc triggers: {e}")

                        elif panel_type == "reload_antigrief":
                            try:
                                self.bot.bot_settings = await database.load_settings()
                                await self.bot.fetch_and_cache_antigrief_config(guild_id)
                                print(f"[IPC] Reloaded antigrief settings for guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to reload antigrief settings: {e}")

                        elif panel_type == "reload_vc_coins":
                            try:
                                if hasattr(self.bot, "fetch_and_cache_vc_coins_config"):
                                    await self.bot.fetch_and_cache_vc_coins_config(guild_id)
                                self.bot.bot_settings = await database.load_settings()
                                print(f"[IPC] Reloaded vc_coins settings for guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to reload vc_coins settings: {e}")

                        elif panel_type == "reload_vc_float":
                            try:
                                cog = self.bot.get_cog("VCFloat")
                                if cog:
                                    await cog.reload_settings(guild_id)
                                print(f"[IPC] Reloaded vc_float settings for guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to reload vc_float settings: {e}")

                        elif panel_type == "refresh_survey":
                            try:
                                from cogs.survey import refresh_survey_panel
                                if req.get("panel_id"):
                                    await refresh_survey_panel(guild, int(req["panel_id"]))
                                print(f"[IPC] Refreshed survey panel {req.get('panel_id')} for guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to refresh survey panel: {e}")

                        elif panel_type == "circle_report_send":
                            # 大学サークル用ダッシュボード: 進捗レポートを送信先の人へ DM で送る
                            from cogs.circle_report import send_circle_report, mark_circle_report_failed
                            if req.get("panel_id"):
                                try:
                                    await send_circle_report(self.bot, guild, int(req["panel_id"]))
                                except Exception as e:
                                    print(f"[IPC ERROR] Failed to send circle report {req['panel_id']}: {e}")
                                    await mark_circle_report_failed(guild_id, int(req["panel_id"]), "Botの送信処理でエラーが起きました")
                        elif panel_type == "rpg_event_notify":
                            # RPG のイベント報酬を配った人へ DM でお知らせする
                            try:
                                from cogs.rpg_notify import notify_rpg_events
                                n = await notify_rpg_events(guild)
                                print(f"[IPC] Sent {n} RPG event reward notices for guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to send RPG event reward notices: {e}")
                        elif panel_type == "reload_call_board":
                            try:
                                print(f"[IPC] Processed reload_call_board for guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to process reload_call_board: {e}")

                        elif panel_type == "reload_othello_settings":
                            try:
                                self.bot.bot_settings = await database.load_settings()
                                print(f"[IPC] Reloaded othello settings for guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to reload othello settings: {e}")

                        elif panel_type == "reload_server_templates":
                            try:
                                import server_template
                                await server_template.publish_catalog(guild_id)
                                print(f"[IPC] Published server template catalog for guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to publish server template catalog: {e}")

                        elif panel_type.startswith("build_server_custom"):
                            # ダッシュボード「サーバー作成」。build_server_custom:<設定に反映 0/1>:<権限を更新 0/1>
                            import asyncio
                            import server_template
                            parts = panel_type.split(":")
                            apply_settings = len(parts) < 2 or parts[1] != "0"
                            sync_permissions = len(parts) > 2 and parts[2] == "1"
                            building = self.bot.__dict__.setdefault("server_building_guilds", set())
                            if guild_id in building:
                                print(f"[IPC] build_server_custom skipped (already running) for guild {guild_id}")
                            else:
                                building.add(guild_id)

                                async def _run(g=guild, a=apply_settings, s=sync_permissions):
                                    try:
                                        await server_template.run_dashboard_build(self.bot, g, a, s)
                                    finally:
                                        building.discard(g.id)

                                # 作成に時間がかかるので、他のリクエストを止めないよう別タスクで動かす
                                asyncio.create_task(_run())
                                print(f"[IPC] build_server_custom started for guild {guild_id}")

                        elif panel_type.startswith("apply_room_access_deny:") or panel_type.startswith("apply_room_access_allow:"):
                            try:
                                from helpers import get_setting, get_downgrade_roles
                                is_deny = panel_type.startswith("apply_room_access_deny:")
                                room_types_str = panel_type.split(":", 1)[1]
                                target_room_types = [rt.strip() for rt in room_types_str.split(",") if rt.strip()]

                                downgrade_roles = get_downgrade_roles(self.bot, guild)
                                if downgrade_roles:
                                    existing_rooms = await database.get_all_rooms_for_guild(guild_id)
                                    applied = 0
                                    allow_inn_text = get_setting(self.bot, "ROOM_ACCESS_LOW_EVAL_INN_TEXT", guild_id)
                                    for room in existing_rooms:
                                        room_type = room.get("room_type")
                                        if room_type not in target_room_types:
                                            continue
                                        ch = guild.get_channel(room["channel_id"])
                                        if not ch:
                                            continue
                                        for downgrade_role in downgrade_roles:
                                            try:
                                                if is_deny:
                                                    await ch.set_permissions(downgrade_role, view_channel=False, connect=False)
                                                else:
                                                    if room_type == "宿" and allow_inn_text is False:
                                                        await ch.set_permissions(downgrade_role, send_messages=False)
                                                    else:
                                                        await ch.set_permissions(downgrade_role, overwrite=None)
                                                applied += 1
                                            except Exception as perm_err:
                                                print(f"[IPC] apply_room_access perm error ch {room['channel_id']}: {perm_err}")
                                    action = "非表示設定" if is_deny else "表示解除"
                                    print(f"[IPC] apply_room_access ({action}) {applied}ch in guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to apply_room_access: {e}")

                        elif panel_type.startswith("apply_room_inn_text_deny") or panel_type.startswith("apply_room_inn_text_allow"):
                            try:
                                from helpers import get_setting, get_downgrade_roles
                                is_deny = panel_type.startswith("apply_room_inn_text_deny")
                                downgrade_roles = get_downgrade_roles(self.bot, guild)
                                if downgrade_roles:
                                    allow_low_eval_inn = get_setting(self.bot, "ROOM_ACCESS_LOW_EVAL_inn", guild_id)
                                    existing_rooms = await database.get_all_rooms_for_guild(guild_id)
                                    applied = 0
                                    for room in existing_rooms:
                                        if room.get("room_type") != "宿":
                                            continue
                                        ch = guild.get_channel(room["channel_id"])
                                        if not ch:
                                            continue
                                        for downgrade_role in downgrade_roles:
                                            try:
                                                # 部屋アクセス自体がOFFの場合はview_channel=Falseのまま
                                                if allow_low_eval_inn is False:
                                                    await ch.set_permissions(downgrade_role, view_channel=False, connect=False)
                                                elif is_deny:
                                                    await ch.set_permissions(downgrade_role, send_messages=False)
                                                else:
                                                    await ch.set_permissions(downgrade_role, send_messages=True)
                                                applied += 1
                                            except Exception as perm_err:
                                                print(f"[IPC] apply_room_inn_text perm error ch {room['channel_id']}: {perm_err}")
                                    action = "テキスト書き込み禁止" if is_deny else "テキスト書き込み許可"
                                    print(f"[IPC] apply_room_inn_text ({action}) {applied}ch in guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to apply_room_inn_text: {e}")

                        elif panel_type.startswith("apply_room_access_violator_deny:") or panel_type.startswith("apply_room_access_violator_allow:"):
                            try:
                                from helpers import get_violator_role_ids
                                is_deny = panel_type.startswith("apply_room_access_violator_deny:")
                                room_types_str = panel_type.split(":", 1)[1]
                                target_room_types = [rt.strip() for rt in room_types_str.split(",") if rt.strip()]

                                violator_role_ids = get_violator_role_ids(self.bot, guild_id)
                                violator_roles = [guild.get_role(rid) for rid in violator_role_ids]
                                violator_roles = [r for r in violator_roles if r]
                                if violator_roles:
                                    existing_rooms = await database.get_all_rooms_for_guild(guild_id)
                                    applied = 0
                                    for room in existing_rooms:
                                        room_type = room.get("room_type")
                                        if room_type not in target_room_types:
                                            continue
                                        ch = guild.get_channel(room["channel_id"])
                                        if not ch:
                                            continue
                                        for violator_role in violator_roles:
                                            try:
                                                if is_deny:
                                                    await ch.set_permissions(violator_role, view_channel=False, connect=False)
                                                else:
                                                    await ch.set_permissions(violator_role, overwrite=None)
                                                applied += 1
                                            except Exception as perm_err:
                                                print(f"[IPC] apply_room_access_violator perm error ch {room['channel_id']}: {perm_err}")
                                    action = "非表示設定" if is_deny else "表示解除"
                                    print(f"[IPC] apply_room_access_violator ({action}) {applied}件 in guild {guild_id}")
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to apply_room_access_violator: {e}")

                        elif panel_type.startswith("referral_admin_cancel:"):
                            # ダッシュボードで運営が招待を取り消した記録: referral_admin_cancel:<招待された人>:<招待した人>:<状態>:<戻した日数>
                            try:
                                from cogs.referral import log_admin_cancel
                                await log_admin_cancel(self.bot, guild, panel_type)
                            except Exception as e:
                                print(f"[IPC ERROR] Failed to log referral_admin_cancel: {e}")

                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    channel = guild.get_channel(channel_id)
                    if not channel:
                        try:
                            channel = await guild.fetch_channel(channel_id)
                        except discord.NotFound:
                            pass
                    
                    if not channel:
                        print(f"[IPC ERROR] Channel {channel_id} not found in guild {guild_id}.")
                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    if panel_type == "sticky_template" or panel_type.startswith("sticky_template_remove:"):
                        # ダッシュボードの「テンプレ設定」: 保存したら説明パネルとテンプレートを出し直す。
                        # 削除・チャンネル変更のときは sticky_template_remove:<メッセージID>,... で前に出したものを消す
                        import sticky_templates
                        try:
                            if panel_type == "sticky_template":
                                await sticky_templates.repost(channel, guild_id)
                            else:
                                ids = [int(x) for x in panel_type.split(":", 1)[1].split(",") if x.strip().isdigit()]
                                await sticky_templates.delete_messages(channel, *ids)
                        except discord.Forbidden:
                            print(f"[IPC ERROR] Failed to update sticky template in {channel_id}: Forbidden (No permissions)")
                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    if panel_type in ("survey", "survey_results"):
                        try:
                            from cogs.survey import post_survey_panel, post_survey_results
                            if req.get("panel_id"):
                                if panel_type == "survey":
                                    await post_survey_panel(guild, channel, int(req["panel_id"]))
                                else:
                                    await post_survey_results(guild, channel, int(req["panel_id"]))
                        except discord.Forbidden:
                            print(f"[IPC ERROR] Failed to send {panel_type} to {channel_id}: Forbidden (No permissions)")
                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    if panel_type in ("interview_entry", "interview_announce"):
                        try:
                            if panel_type == "interview_entry":
                                from cogs.interview import post_interview_entry_panel
                                await post_interview_entry_panel(guild, channel)
                            else:
                                from cogs.interview_announce import post_announce_panel
                                await post_announce_panel(self.bot, guild, channel)
                        except discord.Forbidden:
                            print(f"[IPC ERROR] Failed to send {panel_type} panel to {channel_id}: Forbidden (No permissions)")
                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    if panel_type == "circle_report_panel":
                        try:
                            from cogs.circle_report import post_circle_report_panel
                            await post_circle_report_panel(guild, channel)
                        except discord.Forbidden:
                            print(f"[IPC ERROR] Failed to send circle_report panel to {channel_id}: Forbidden (No permissions)")
                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    if panel_type == "referral":
                        try:
                            from cogs.referral import post_referral_panel
                            await post_referral_panel(guild, channel, self.bot)
                        except discord.Forbidden:
                            print(f"[IPC ERROR] Failed to send referral panel to {channel_id}: Forbidden (No permissions)")
                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    if panel_type == "rpg_raid_notify":
                        # RPG のレイドボス状況を指定チャンネルへ告知する
                        try:
                            from cogs.rpg_notify import notify_raid_announcement
                            ok = await notify_raid_announcement(guild, channel_id)
                            print(f"[IPC] Raid announcement sent={ok} for guild {guild_id} ch={channel_id}")
                        except Exception as e:
                            print(f"[IPC ERROR] Failed to send RPG raid announcement: {e}")
                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    if panel_type == "eval_report":
                        try:
                            from cogs.eval_report import post_eval_report_panel
                            await post_eval_report_panel(guild, channel, int(req["panel_id"]) if req.get("panel_id") else None)
                        except discord.Forbidden:
                            print(f"[IPC ERROR] Failed to send eval_report panel to {channel_id}: Forbidden (No permissions)")
                        await database.delete_panel_request(req_id, guild_id)
                        continue

                    embed = None
                    view = None
                    panel = None

                    if panel_type == "shop":
                        from cogs.shop import ShopPanelView
                        embed = discord.Embed(title="🛒 ショップ", description="ポイントを使ってアイテムを購入できます。", color=discord.Color.gold())
                        view = ShopPanelView()
                    elif panel_type in ("custom_ticket", "survey_ticket"):
                        panel = await database.get_custom_ticket_panel(guild_id, channel_id, req.get("panel_id"))
                        if panel:
                            embed = discord.Embed(
                                title=panel.get("panel_title", "🎫 カスタムチケット"),
                                description=panel.get("panel_description", "ボタンを押してチケットを作成できます。"),
                                color=discord.Color.blue()
                            )
                            view = discord.ui.View(timeout=None)
                            
                            ptype = panel.get("panel_type", "custom_ticket")
                            custom_id_map = {
                                "custom_ticket": "persistent_custom_ticket_panel_btn",
                                "emblem_req": "persistent_emblem_req_btn",
                                "stamp_req": "persistent_emblem_req_btn",
                                "stamp": "persistent_emblem_req_btn",
                                "confession_req": "persistent_confession_req_btn",
                                "confession": "persistent_confession_req_btn",
                                "inquiry_req": "persistent_inquiry_req_btn",
                                "interview_req": "persistent_interview_btn",
                                "interview": "persistent_interview_btn",
                                "anonymous_chat": "persistent_anon_chat_btn"
                            }
                            cid = custom_id_map.get(ptype, "persistent_custom_ticket_panel_btn")
                            
                            emoji_str = panel.get("button_emoji")
                            if ptype == "survey_ticket":
                                from cogs.utility import SurveyTicketPanelButton
                                embed.color = discord.Color.teal()
                                questions = panel.get("survey_questions") or []
                                if questions:
                                    embed.add_field(name="質問数", value=f"{len(questions)}問", inline=True)
                                if panel.get("single_response_only"):
                                    embed.set_footer(text="※ 1人1回のみ回答できます")
                                view.add_item(SurveyTicketPanelButton(
                                    panel["id"],
                                    label=panel.get("button_label") or "アンケートに回答する",
                                    emoji=emoji_str
                                ))
                            elif ptype == "reservation":
                                from cogs.utility import ReservationPanelButton
                                view.add_item(ReservationPanelButton(
                                    panel["id"],
                                    label=panel.get("button_label", "予約する"),
                                    emoji=emoji_str
                                ))
                            elif ptype == "custom_ticket":
                                # パネルごとに固有のcustom_idにして、同じチャンネルの複数パネルを区別する
                                from cogs.utility import CustomTicketPanelButton
                                view.add_item(CustomTicketPanelButton(
                                    panel["id"],
                                    label=panel.get("button_label", "チケット作成"),
                                    emoji=emoji_str
                                ))
                            else:
                                btn = discord.ui.Button(
                                    label=panel.get("button_label", "チケット作成"),
                                    emoji=emoji_str if emoji_str else None,
                                    custom_id=cid,
                                    style=discord.ButtonStyle.primary
                                )
                                view.add_item(btn)
                    elif panel_type == "inn":
                        from cogs.rooms import RoomView
                        embed = discord.Embed(title="🏨 一般宿", description="一般宿の作成はこちらのボタンからどうぞ。", color=discord.Color.green())
                        view = RoomView()
                    elif panel_type == "luxury_inn":
                        from cogs.rooms import LuxuryRoomView
                        embed = discord.Embed(title="👑 高級宿", description="高級宿の作成はこちらのボタンからどうぞ。", color=discord.Color.purple())
                        view = LuxuryRoomView()
                    elif panel_type == "game_vc":
                        from cogs.rooms import GameRoomPanelView
                        embed = discord.Embed(title="🎮 ゲームVC", description="ゲームVCの作成はこちらから。", color=discord.Color.green())
                        view = GameRoomPanelView()
                    elif panel_type == "gamble_vc":
                        from cogs.rooms import GambleRoomPanelView
                        embed = discord.Embed(title="🎲 賭博VC", description="賭博VCの作成はこちらから。", color=discord.Color.orange())
                        view = GambleRoomPanelView()
                    elif panel_type == "custom_vc":
                        from cogs.rooms import CustomRoomView
                        embed = discord.Embed(title="✨ カスタムVC", description="任意の名前・人数のカスタムVCを作成できます。", color=discord.Color.teal())
                        view = CustomRoomView()
                    elif panel_type == "inn_combined":
                        from cogs.rooms import InnCombinedView
                        embed = discord.Embed(title="🏨 宿・高級宿", description="宿の作成はこちらからどうぞ。", color=discord.Color.blurple())
                        view = InnCombinedView()
                    elif panel_type == "main_inn":
                        from cogs.rooms import MainInnPanelView
                        embed = discord.Embed(title="🛖 一般宿 (本/準メン専用)", description="本/準メン専用の一般宿(無料・無制限)の作成はこちらのボタンからどうぞ。", color=discord.Color.green())
                        view = MainInnPanelView()
                    elif panel_type == "main_luxury_inn":
                        from cogs.rooms import MainLuxuryInnPanelView
                        embed = discord.Embed(title="🏰 高級宿 (本/準メン専用)", description="本/準メン専用の高級宿の作成はこちらのボタンからどうぞ。", color=discord.Color.purple())
                        view = MainLuxuryInnPanelView()
                    elif panel_type == "luxury_inn_single":
                        from cogs.rooms import LuxuryInnPanelView
                        embed = discord.Embed(title="🏰 高級宿", description="高級宿の作成はこちらのボタンからどうぞ。", color=discord.Color.purple())
                        view = LuxuryInnPanelView()
                    elif panel_type == "vc_size_panel":
                        from cogs.rooms import VCSizePanelView, build_vc_size_panel_embed
                        try:
                            self.bot.bot_settings = await database.load_settings()
                        except Exception as e:
                            print(f"[IPC] Failed to refresh bot_settings before vc_size_panel: {e}")
                        embed = build_vc_size_panel_embed(self.bot, guild_id, guild)
                        view = VCSizePanelView.for_guild(self.bot, guild_id)
                    elif panel_type == "call_board":
                        from cogs.call_board import CallBoardPanelView
                        embed = discord.Embed(
                            title="📞 通話募集掲示板",
                            description="通話の参加者を募集できます！\n下のボタンを押して「目的」や「一言」を入力してください。",
                            color=discord.Color.blurple()
                        )
                        view = CallBoardPanelView()
                    elif panel_type == "othello":
                        from cogs.othello import OthelloPanelView
                        from helpers import get_setting
                        show_stats = get_setting(self.bot, "OTHELLO_SHOW_STATS", guild_id)
                        embed = discord.Embed(
                            title="🎯 オセロ対戦",
                            description="オセロで対戦しましょう！\n「PvP対戦」でプレイヤーと、「AI対戦」でAIと対戦できます。",
                            color=discord.Color.green()
                        )
                        view = OthelloPanelView(show_stats=(show_stats is not False))
                    elif panel_type == "poker":
                        from cogs.poker import PokerPanelView, panel_embed as poker_panel_embed
                        from helpers import get_setting
                        show_stats = get_setting(self.bot, "POKER_SHOW_STATS", guild_id)
                        embed = poker_panel_embed()
                        view = PokerPanelView(show_stats=(show_stats is not False))
                    elif panel_type in ("chess", "shogi"):
                        from cogs.board_games import make_panel_view, panel_embed
                        from helpers import get_setting
                        show_stats = get_setting(self.bot, f"{panel_type.upper()}_SHOW_STATS", guild_id)
                        embed = panel_embed(panel_type)
                        view = make_panel_view(panel_type, show_stats=(show_stats is not False))
                    elif panel_type == "gacha":
                        from cogs.gacha import GachaPanelView, create_gacha_panel_embed
                        embed = await create_gacha_panel_embed(self.bot, guild_id)
                        view = GachaPanelView()
                    elif panel_type in ["invite_link", "invite_panel"]:
                        from cogs.invite_link import InviteLinkPanelView
                        embed = discord.Embed(
                            title="🔗 サーバー招待リンク発行",
                            description="下のボタンを押すと、あなた専用のサーバー招待リンクがDMに送られます。\nお友達をサーバーに招待する際にご利用ください！",
                            color=discord.Color.blue()
                        )
                        embed.set_footer(text=f"{guild.name} 公式")
                        view = InviteLinkPanelView()

                    if embed and view:
                        try:
                            if isinstance(channel, discord.ForumChannel):
                                # フォーラムには新規投稿(スレッド)を作り、その最初のメッセージにパネルを付ける
                                forum_title = ((panel or {}).get("forum_post_title") or "").strip() or embed.title or "チケット"
                                forum_content = ((panel or {}).get("forum_post_content") or "").strip() or None
                                tags = []
                                if channel.flags.require_tag and channel.available_tags:
                                    tags = [channel.available_tags[0]]
                                created = await channel.create_thread(
                                    name=forum_title[:100],
                                    content=forum_content,
                                    embed=embed,
                                    view=view,
                                    applied_tags=tags,
                                )
                                sent_msg = created.message
                                channel = created.thread
                            else:
                                sent_msg = await channel.send(embed=embed, view=view)
                            if panel_type in ["inn", "luxury_inn", "game_vc", "gamble_vc", "custom_vc", "inn_combined", "main_inn", "main_luxury_inn", "luxury_inn_single"]:
                                try:
                                    await database.save_room_panel(guild_id, channel.id, sent_msg.id, panel_type)
                                except Exception as dbe:
                                    print(f"[IPC ERROR] Failed to save room panel to DB: {dbe}")
                        except discord.Forbidden:
                            print(f"[IPC ERROR] Failed to send panel {panel_type} to {channel_id}: Forbidden (No permissions)")
                    
                    # リクエストを処理したら削除
                    await database.delete_panel_request(req_id, guild_id)
                except Exception as ex:
                    print(f"[IPC ERROR] Failed to process request {req}: {ex}")
                    # Even if it errors out (e.g. invalid emoji), delete it so it doesn't block the queue
                    await database.delete_panel_request(req["id"], req["guild_id"])

        except Exception as e:
            print(f"Error in IPC task: {e}")

    @check_panel_requests.before_loop
    async def before_check(self):
        await self.bot.wait_until_ready()
        # ダッシュボード「サーバー作成」のテンプレート一覧を最新のテンプレートで書き直す
        import server_template
        for guild in self.bot.guilds:
            try:
                await server_template.publish_catalog(guild.id)
            except Exception as e:
                print(f"[IPC] Failed to publish server template catalog for guild {guild.id}: {e}")

    @tasks.loop(seconds=30.0)
    async def heartbeat(self):
        """30秒ごとに各サーバーのBot生存時刻をDBに記録する。"""
        try:
            for guild in self.bot.guilds:
                try:
                    await database.update_heartbeat(guild.id)
                except Exception as e:
                    print(f"[IPC] Heartbeat update error for guild {guild.id}: {e}")
        except Exception as e:
            print(f"[IPC] Heartbeat task error: {e}")

    @heartbeat.before_loop
    async def before_heartbeat(self):
        await self.bot.wait_until_ready()


async def setup(bot):
    await bot.add_cog(IPC(bot))
