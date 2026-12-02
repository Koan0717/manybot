"""サーバー構築テンプレート（server_template）のテスト。"""
import json

import discord
import pytest

import server_template as t
from tests.make_template_snapshot import SNAPSHOT, describe
from tests.surface import assert_same_as_snapshot


def test_names_and_signatures_are_unchanged():
    assert_same_as_snapshot("server_template")


def test_templates_build_the_same_roles_categories_and_channels():
    with open(SNAPSHOT, encoding="utf-8") as f:
        assert describe() == json.load(f)


def test_plan_summary():
    assert t.plan_summary({"roles": [1, 2], "categories": [{"channels": [1, 2, 3]}, {"channels": []}]}) == \
        "ロール 2 個・カテゴリー 2 個・チャンネル 3 個"


def test_custom_template_merges_same_role_names_and_rejects_bad_input():
    tpl = t.custom_template({"roles": {"ADMIN_ROLE_IDS": "運営", "EVALUATOR_TIER3_ROLE_IDS": "運営"}})
    assert [r["name"] for r in tpl["roles"]] == ["運営"]
    with pytest.raises(ValueError):
        t.custom_template("not a dict")


@pytest.mark.parametrize("level, view, send, manage", [
    (t.MANAGE, True, True, True), (t.WRITE, True, True, None), (t.READ, True, False, None), (t.HIDDEN, False, None, None)])
def test_overwrite_levels(level, view, send, manage):
    ow = t._overwrite(level)
    assert isinstance(ow, discord.PermissionOverwrite)
    assert (ow.view_channel, ow.send_messages, ow.manage_channels) == (view, send, manage)


def test_result_summary_counts_and_caps_errors():
    r = {"created_roles": [1], "reused_roles": [], "created_channels": [1, 2], "reused_channels": [3],
         "synced": [], "settings": [1], "errors": [str(i) for i in range(40)]}
    s = t.result_summary(r)
    assert (s["created_roles"], s["created_channels"], s["reused_channels"], s["logs"]) == (1, 2, 1, 0)
    assert len(s["errors"]) == 30


def test_every_attribute_used_by_the_bot_exists():
    """admin.py・ipc.py は `server_template.build(...)` のように使っている。その名前がすべてあること。"""
    import os
    import re
    root = os.path.dirname(os.path.dirname(__file__))
    used = set()
    for fn in ["cogs/admin.py", "cogs/ipc.py"]:
        path = os.path.join(root, fn)
        if os.path.isdir(path[:-3]):
            files = [os.path.join(path[:-3], f) for f in os.listdir(path[:-3]) if f.endswith(".py")]
        else:
            files = [path]
        for p in files:
            with open(p, encoding="utf-8") as f:
                used |= set(re.findall(r"\bserver_template\.([A-Za-z_]\w*)", f.read()))
    assert used, "参照が1つも見つからない（探し方がおかしい）"
    assert sorted(n for n in used if not hasattr(t, n)) == []
