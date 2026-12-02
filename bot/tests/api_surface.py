import inspect
import types

# 状態を持つため、パッケージ直下から再エクスポートしない名前（値がコピーされて食い違うので）
STATEFUL_NAMES = {"master_pool", "_bot_instance", "_bot"}


def describe_module(mod, package: str = "database", with_methods: bool = False) -> dict:
    """モジュール直下の名前ごとに、種類と引数を文字列で返す。import したライブラリは除く。

    package: この名前で始まるモジュールで定義されたものだけを対象にする
    with_methods: クラスについて、メソッド名と引数も記録する
    """
    out = {}
    for name, obj in vars(mod).items():
        if name.startswith("__") or name in STATEFUL_NAMES:
            continue
        if isinstance(obj, types.ModuleType):
            continue
        if inspect.isclass(obj):
            if not obj.__module__.startswith(package):
                continue
            if with_methods:
                bases = ", ".join(b.__name__ for b in obj.__bases__)
                methods = {k: f"{k}{inspect.signature(v)}" for k, v in vars(obj).items() if inspect.isfunction(v)}
                out[name] = {"bases": bases, "methods": methods}
            else:
                out[name] = "class"
        elif inspect.isfunction(obj):
            if not obj.__module__.startswith(package):
                continue
            kind = "async def" if inspect.iscoroutinefunction(obj) else "def"
            out[name] = f"{kind}{inspect.signature(obj)}"
        else:
            out[name] = "value"
    return out
