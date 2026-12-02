"""cogs.gambling の外から見える形を JSON に書き出す（分割などのリファクタリング前に一度だけ実行）。
    python -m tests.make_gambling_snapshot
"""
import json
import os

import cogs.gambling as gambling
from tests.gambling_surface import describe_gambling

path = os.path.join(os.path.dirname(__file__), "gambling_api_snapshot.json")
with open(path, "w", encoding="utf-8") as f:
    json.dump(describe_gambling(gambling), f, ensure_ascii=False, indent=1, sort_keys=True)
    f.write("\n")
print(f"wrote {path}")
