"""カジノ設定画面の見た目と、期待値からの一括設定の結果を JSON に書き出す（分割などのリファクタリング前に一度だけ実行）。
期待値の一括設定は DB に書くので TEST_DATABASE_URL が必要。
    TEST_DATABASE_URL=... python -m tests.make_gambling_settings_snapshot
"""
import json
import os

import tests.conftest  # noqa: F401  DB の接続先を差し替える
from tests.conftest import run
import database
from tests.gambling_settings_surface import describe_auto_expectation, describe_settings_ui

run(database.setup_db())
path = os.path.join(os.path.dirname(__file__), "gambling_settings_snapshot.json")
with open(path, "w", encoding="utf-8") as f:
    json.dump({"ui": describe_settings_ui(), "auto_expectation": describe_auto_expectation()},
              f, ensure_ascii=False, indent=1, sort_keys=True)
    f.write("\n")
print(f"wrote {path}")
