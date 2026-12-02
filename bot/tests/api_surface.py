import inspect
import types

# 状態を持つため、パッケージ直下から再エクスポートしない名前（値がコピーされて食い違うので）
STATEFUL_NAMES = {"master_pool"}


def describe_module(mod) -> dict:
    """モジュール直下の名前ごとに、種類と引数を文字列で返す。import したライブラリは除く。"""
    out = {}
    for name, obj in vars(mod).items():
        if name.startswith("__") or name in STATEFUL_NAMES:
            continue
        if isinstance(obj, types.ModuleType):
            continue
        if inspect.isclass(obj):
            if obj.__module__.split(".")[0] != "database":
                continue
            out[name] = "class"
        elif inspect.isfunction(obj):
            if obj.__module__.split(".")[0] != "database":
                continue
            kind = "async def" if inspect.iscoroutinefunction(obj) else "def"
            out[name] = f"{kind}{inspect.signature(obj)}"
        else:
            out[name] = "value"
    return out
