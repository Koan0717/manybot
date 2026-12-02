"""ログに載せる日時の書き方（〇分前・曜日つき・今日/昨日）。"""
import datetime
import config


class TimeFormatting:
    """ログに載せる日時の書き方（〇分前・曜日つき・今日/昨日）。"""

    def format_relative_time(self, dt: datetime.datetime) -> str:
        now = datetime.datetime.now(datetime.timezone.utc)
        # 未来の日時（例: タイムアウト解除予定）は「後」、過去は「前」で表現する
        if dt > now:
            diff = dt - now
            earlier, later = now, dt
            suffix = "後"
        else:
            diff = now - dt
            earlier, later = dt, now
            suffix = "前"

        years = later.year - earlier.year
        months = later.month - earlier.month
        if months < 0:
            years -= 1
            months += 12

        if years > 0:
            return f"{years}年{suffix}"
        if months > 0:
            return f"{months}ヶ月{suffix}"

        days = diff.days
        if days > 0:
            return f"{days}日{suffix}"

        hours = diff.seconds // 3600
        if hours > 0:
            return f"{hours}時間{suffix}"

        minutes = (diff.seconds % 3600) // 60
        if minutes > 0:
            return f"{minutes}分{suffix}"

        return f"{diff.seconds}秒{suffix}"

    def format_absolute_time(self, dt: datetime.datetime) -> str:
        dt_jst = dt.astimezone(config.JST)
        weekday_ja = ["月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日", "日曜日"][dt_jst.weekday()]
        return f"{dt_jst.year}年{dt_jst.month}月{dt_jst.day}日 {weekday_ja} {dt_jst.hour}:{dt_jst.minute:02d}"

    def format_footer_time(self, dt: datetime.datetime) -> str:
        dt_jst = dt.astimezone(config.JST)
        now_jst = datetime.datetime.now(config.JST)
        if dt_jst.date() == now_jst.date():
            return f"今日 {dt_jst.strftime('%H:%M')}"
        elif (now_jst.date() - dt_jst.date()).days == 1:
            return f"昨日 {dt_jst.strftime('%H:%M')}"
        else:
            return dt_jst.strftime("%Y/%m/%d %H:%M")
