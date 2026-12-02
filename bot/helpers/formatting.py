"""日付・設定状態・丸数字・倍率の表示。"""
import datetime

from .settings import JST, get_setting


def format_evaluation_datetime(dt) -> str:
    if not dt:
        return "データなし"
    if isinstance(dt, str):
        try:
            dt = datetime.datetime.fromisoformat(dt.replace("Z", "+00:00"))
        except Exception:
            try:
                dt = datetime.datetime.strptime(dt[:19], "%Y-%m-%d %H:%M:%S")
            except Exception:
                return str(dt)
    if hasattr(dt, "tzinfo") and dt.tzinfo is not None:
        dt = dt.astimezone(JST)
    try:
        weekday_ja = ["月", "火", "水", "木", "金", "土", "日"][dt.weekday()]
        return dt.strftime(f"%Y年%m月%d日({weekday_ja}) %H:%M")
    except Exception:
        return str(dt)


def format_mult(v: float) -> str:
    return f"{v:g}"


def circled_to_int(s: str):
    circled = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
    if s in circled:
        return circled.index(s) + 1
    return None


def get_circled_number(n: int) -> str:
    circled = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
    if 1 <= n <= 20:
        return circled[n-1]
    return f"({n})"


def format_setting_status(bot, guild, key):
    val = get_setting(bot, key)
    is_unset = False
    if val is None:
        is_unset = True
    elif isinstance(val, list) and not val:
        is_unset = True
    elif isinstance(val, int) and (val == 123456789012345678 or val == 0):
        is_unset = True
    
    if is_unset:
        return "❌ 未設定"
        
    if isinstance(val, bool):
        return "🟢 有効" if val else "🔴 無効"
    if "ROLE" in key:
        if isinstance(val, list):
            roles = [guild.get_role(rid) for rid in val]
            mentions = [role.mention for role in roles if role]
            return ", ".join(mentions) if mentions else "❌ 未設定 (ロールが見つかりません)"
        else:
            role = guild.get_role(val)
            return role.mention if role else "❌ 未設定 (ロールが見つかりません)"
            
    if "CHANNEL" in key or "FORUM" in key:
        if isinstance(val, list):
            channels = [guild.get_channel(cid) for cid in val]
            mentions = [chan.mention for chan in channels if chan]
            return ", ".join(mentions) if mentions else "❌ 未設定 (チャンネルが見つかりません)"
        else:
            chan = guild.get_channel(val)
            return chan.mention if chan else "❌ 未設定 (チャンネルが見つかりません)"
            
    if "CATEGORY" in key:
        chan = guild.get_channel(val)
        return chan.name if chan else "❌ 未設定 (カテゴリーが見つかりません)"
        
    return str(val)
