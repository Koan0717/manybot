"""評価落ちの処理。"""
import discord
from helpers import get_setting, get_role_by_setting, get_new_member_roles, send_log


# 注意: bot.pyの245行目あたりにあった bot_settings や triggers のキャッシュは bot 側にある。
# 他のUIインポートや定義
async def trigger_evaluation_failure(guild, target, reason, executor, bot):
    is_minus_trigger = (reason == "通貨マイナスになったため")
    if is_minus_trigger:
        enable_penalty = str(get_setting(bot, "ENABLE_MINUS_PENALTY", guild.id)).lower() == "true"
        if not enable_penalty:
            return

    # 通貨マイナス落ち対象ロールを剥奪
    minus_target_ids = get_setting(bot, "MINUS_TARGET_ROLE_IDS") or []
    roles_to_remove = [r for r in target.roles if r.id in minus_target_ids]
    if roles_to_remove:
        try:
            await target.remove_roles(*roles_to_remove, reason=reason)
        except Exception as e:
            print(f"[Evaluation] Failed to remove minus target roles: {e}")

    punish_type = get_setting(bot, "MINUS_PUNISHMENT_TYPE") or "evaluation_failure"
    is_minus_trigger = (reason == "通貨マイナスになったため")
    
    if is_minus_trigger and punish_type == "violator":
        # 違反者ロールを付与(複数設定されている場合は全て付与)
        from helpers import get_violator_role_ids
        violator_role_ids = get_violator_role_ids(bot, guild.id)
        roles_to_add = [guild.get_role(rid) for rid in violator_role_ids]
        roles_to_add = [r for r in roles_to_add if r and r not in target.roles]
        if not roles_to_add:
            # 未設定の場合は名前フォールバック
            fallback_role = get_role_by_setting(bot, guild, "GAMBLE_VIOLATOR_ROLE_ID", "違反者")
            if fallback_role and fallback_role not in target.roles:
                roles_to_add = [fallback_role]
        if roles_to_add:
            try:
                await target.add_roles(*roles_to_add, reason=reason)
            except Exception as e:
                print(f"[Evaluation] Failed to add violator role: {e}")
                
        dm_msg = "通貨がマイナスになった為、違反者になりました。"
        try:
            await target.send(dm_msg)
        except Exception:
            pass
            
        embed = discord.Embed(
            title="🚨 違反者登録",
            description=f"{target.mention} が違反者に登録されました。",
            color=discord.Color.red()
        )
        embed.add_field(name="理由", value=reason, inline=False)
        embed.add_field(name="実行者", value=executor.mention if executor else "システム", inline=False)
        await send_log(bot, guild, "evaluation_failure", embed)
    else:
        # 評価落ちロールを付与
        role = get_role_by_setting(bot, guild, "DOWNGRADE_ROLE_ID", "評価落ち")
        if role and role not in target.roles:
            try:
                await target.add_roles(role, reason=reason)
            except Exception as e:
                print(f"[Evaluation] Failed to add role: {e}")
                
        # 評価落ち時に元の仮メンロールを外す
        temp_member_roles = get_new_member_roles(bot, guild)
        roles_to_remove = [r for r in temp_member_roles if r in target.roles]
        if roles_to_remove:
            try:
                await target.remove_roles(*roles_to_remove, reason=reason)
            except Exception as e:
                print(f"[Evaluation] Failed to remove temp member role: {e}")
                
        dm_msg = "審査の結果評価落ちになりました。" if reason != "通貨マイナスになったため" else "通貨がマイナスになった為、評価落ちしました。"
        try:
            await target.send(dm_msg)
        except Exception:
            pass
            
        embed = discord.Embed(
            title="📉 評価落ち",
            description=f"{target.mention} が評価落ちしました。",
            color=discord.Color.red()
        )
        embed.add_field(name="理由", value=reason, inline=False)
        embed.add_field(name="実行者", value=executor.mention if executor else "システム", inline=False)
        await send_log(bot, guild, "evaluation_failure", embed)
