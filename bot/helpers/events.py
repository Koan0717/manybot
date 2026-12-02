"""イベント情報（events.json）の読み書き。"""
import datetime
import os
import json


EVENTS_FILE = 'events.json'


def load_events():
    if not os.path.exists(EVENTS_FILE):
        return {}
    try:
        with open(EVENTS_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def save_events(data):
    with open(EVENTS_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=4, ensure_ascii=False)


def parse_date(date_str):
    if not date_str or date_str == "未定":
        return datetime.datetime.max
    
    formats = [
        "%Y/%m/%d %H:%M", "%Y-%m-%d %H:%M",
        "%m/%d %H:%M", "%m-%d %H:%M",
        "%Y/%m/%d", "%Y-%m-%d",
        "%m/%d", "%m-%d",
        "%Y年%m月%d日 %H:%M", "%m月%d日 %H:%M",
        "%Y年%m月%d日", "%m月%d日"
    ]
    for fmt in formats:
        try:
            parsed = datetime.datetime.strptime(date_str, fmt)
            if parsed.year == 1900:
                parsed = parsed.replace(year=datetime.datetime.now().year)
            return parsed
        except ValueError:
            pass
            
    return datetime.datetime.max
