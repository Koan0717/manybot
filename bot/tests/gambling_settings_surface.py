"""カジノ設定画面（管理者・賭博従業員向け）の見た目を JSON にできる形で書き出す。

設定パネル・ゲームごとの設定画面・入力画面・パネル設置ボタンが出す埋め込みと部品を並べる。
分割などのリファクタリングの前後でこれが一致すれば、画面の文言・ボタン・設定キーは変わっていない。
"""
import types

import discord

import cogs.gambling as gambling
from tests.conftest import run
from tests.fakes import FakeBot, FakeChannel, fake_interaction

GID = 515151
GAME_KEYS = ["chinchiro", "coinflip", "slot", "blackjack", "roulette", "horse", "common"]

# 既定値と違う値をいくつか入れて、設定が画面に反映されることも記録する
SETTINGS = {
    "CURRENCY_NAME": "ゴールド",
    "GAMBLE_CHINCHIRO_MUL_PINZORO": 7.0,
    "GAMBLE_COINFLIP_RATE_WIN": 0.4,
    "GAMBLE_SLOT_RATE_7": 0.01,
    "GAMBLE_BLACKJACK_RATE_DRAW": 0.1,
    "GAMBLE_ROULETTE_MUL_36X": 30.0,
    "GAMBLE_HORSE_MUL_TAN": 5.0,
    "GAMBLE_MAX_PLAYS": 0,
    "GAMBLE_TAX_ENABLED": True,
    "GAMBLE_SLOT_SHOW_STATS": False,
}


def describe_item(item):
    d = {"type": type(item).__name__, "row": item.row}
    # custom_id を指定していない部品は毎回ランダムな ID になるので記録しない
    if getattr(item, "_provided_custom_id", False):
        d["custom_id"] = item.custom_id
    for attr in ("label", "placeholder", "disabled", "min_values", "max_values"):
        if hasattr(item, attr):
            d[attr] = getattr(item, attr)
    if hasattr(item, "style"):
        d["style"] = str(item.style)
    if getattr(item, "emoji", None) is not None:
        d["emoji"] = str(item.emoji)
    if hasattr(item, "options"):
        d["options"] = [[o.label, o.value, o.description, str(o.emoji) if o.emoji else None] for o in item.options]
    return d


def describe_view(view):
    return {"type": type(view).__name__, "timeout": view.timeout,
            "items": [describe_item(i) for i in view.children]}


def describe_modal(modal):
    # TextInput.label は読むたびに非推奨の警告を出すので、中身の値を直接読む
    inputs = [[i._underlying.label, i.placeholder, i.max_length, i.required] for i in modal.children]
    return {"type": type(modal).__name__, "title": modal.title, "inputs": inputs}


def describe_embed(embed):
    return embed.to_dict()


def _bot():
    return FakeBot({GID: dict(SETTINGS)})


def _settings_view_embed(bot, back_to):
    guild = types.SimpleNamespace(id=GID)  # noqa: F841  get_setting はここからサーバーを探す
    view = gambling.GambleSettingsView(object(), back_to=back_to)
    return view, run(view.build_embed(bot))


def _place_panel(bot, game_key):
    user = object()
    button = gambling.GamblePanelSetupButton(game_key)
    view = types.SimpleNamespace(user=user)
    button._view = view
    inter = fake_interaction(bot, GID)
    inter.user = user
    inter.channel = FakeChannel()
    run(button.callback(inter))
    (content, kwargs), = inter.channel.sent
    return {
        "embed": describe_embed(kwargs["embed"]),
        "view": type(kwargs["view"]).__name__,
        "buttons": [i.custom_id for i in kwargs["view"].children],
        "reply": inter.response.sent[0][0],
    }


def describe_settings_ui():
    bot = _bot()
    out = {"settings_view": {}, "game_views": {}, "modals": {}, "panels": {}}
    for back_to in ("admin", "employee"):
        view, embed = _settings_view_embed(bot, back_to)
        out["settings_view"][back_to] = {"view": describe_view(view), "embed": describe_embed(embed)}

    for key in GAME_KEYS:
        guild = types.SimpleNamespace(id=GID)  # noqa: F841
        view = gambling.GambleGameSettingsView(object(), key, bot)
        embed = run(view.build_embed(GID))
        out["game_views"][key] = {"view": describe_view(view), "embed": describe_embed(embed)}

    for key in GAME_KEYS[:-1]:
        out["modals"][f"auto:{key}"] = describe_modal(gambling.GambleAutoExpectationModal(key))
    setting_keys = []
    for key in GAME_KEYS[:-1]:
        setting_keys += [o.value for o in gambling.GambleRateSelect(key).options]
        setting_keys += [o.value for o in gambling.GambleMultiplierSelect(key).options]
    setting_keys += [o.value for o in gambling.GambleCommonSelect().options]
    for k in setting_keys:
        out["modals"][f"detail:{k}"] = describe_modal(gambling.GambleDetailSettingsModal(k, "x"))

    for key in GAME_KEYS[:-1]:
        out["panels"][key] = _place_panel(bot, key)

    out["employee_panel"] = {
        "view": describe_view(gambling.GambleEmployeePanelView(object(), bot)),
        "embed": describe_embed(gambling.GambleEmployeePanelView(object(), bot).build_embed()),
    }
    out["limit_reset_view"] = describe_view(gambling.GambleLimitResetView(object(), bot))
    group = gambling.GambleEmployeeGroup(bot)
    out["employee_group"] = {"name": group.name, "description": group.description,
                             "commands": [[c.name, c.description] for c in group.commands]}
    return out


def auto_expectation_settings(game_key, expectation, base=None):
    """期待値からの一括設定で、Bot のキャッシュに書かれる設定を返す（DB にも書く）。"""
    bot = FakeBot({GID: dict(base or {})})
    inter = fake_interaction(bot, GID)
    run(gambling.save_auto_expectation_rates(bot, inter, game_key, expectation))
    return bot.bot_settings[GID]


def describe_auto_expectation():
    out = {}
    for key in GAME_KEYS[:-1]:
        for e in (0.5, 0.95, 1.2):
            out[f"{key}:{e}"] = auto_expectation_settings(key, e)
    out["horse:0.95:custom_mul"] = auto_expectation_settings(
        "horse", 0.95, {"GAMBLE_HORSE_MUL_TAN": 3.0, "GAMBLE_HORSE_MUL_FUKU": 1.2})
    return out


__all__ = ["describe_settings_ui", "describe_auto_expectation", "describe_view", "describe_embed",
           "auto_expectation_settings", "GID", "discord"]
