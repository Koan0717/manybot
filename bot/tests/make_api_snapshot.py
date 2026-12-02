"""database モジュールが外に見せている名前と引数を JSON に書き出す。

分割などのリファクタリング前に一度だけ実行し、test_api_surface.py がその内容と比べる。
    python -m tests.make_api_snapshot
"""
import json
import os

from tests.api_surface import describe_module

import database

path = os.path.join(os.path.dirname(__file__), "database_api_snapshot.json")
with open(path, "w", encoding="utf-8") as f:
    json.dump(describe_module(database), f, ensure_ascii=False, indent=1, sort_keys=True)
    f.write("\n")
print(f"wrote {path}")
