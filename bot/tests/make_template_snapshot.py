"""サーバー構築テンプレートの中身（ダッシュボードに見せる要約）を JSON に書き出す（リファクタリング前に一度だけ）。
    python -m tests.make_template_snapshot
"""
import json
import os

import server_template as t

SNAPSHOT = os.path.join(os.path.dirname(__file__), "server_template_snapshot.json")
SAMPLE_CUSTOM = {"name": "自作", "roles": {k: f"ロール{i % 7}" for i, k in enumerate(t.CUSTOM_ROLE_KEYS)}}


def describe():
    custom = t.custom_template(SAMPLE_CUSTOM)
    return json.loads(json.dumps({
        "builtin": {k: t.preview(v) for k, v in t.TEMPLATES.items()},
        "custom": {"preview": t.preview(custom), "groups": custom["groups"],
                   "role_settings": [[r["name"], r.get("settings", [])] for r in custom["roles"]]},
    }, ensure_ascii=False, default=str))


if __name__ == "__main__":
    with open(SNAPSHOT, "w", encoding="utf-8") as f:
        json.dump(describe(), f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    print("wrote", SNAPSHOT)
