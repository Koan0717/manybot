"""cogs.gambling の外から見える形（名前・メソッドの引数・永続パネルのボタン ID）を取り出す。"""
import asyncio

from tests.api_surface import describe_module

PERSISTENT_VIEWS = ["ChinchiroView", "CoinflipView", "SlotView", "BlackjackView",
                    "RouletteView", "HorseRacingView", "HighLowView"]


def persistent_view_items(mod) -> dict:
    """Bot 再起動後も押せるパネルのボタン。custom_id が変わると設置済みパネルが反応しなくなる。"""
    async def build():
        out = {}
        for name in PERSISTENT_VIEWS:
            view = getattr(mod, name)()
            out[name] = [[type(i).__name__, getattr(i, "custom_id", None), getattr(i, "label", None)]
                         for i in view.children]
        return out
    return asyncio.new_event_loop().run_until_complete(build())


def describe_gambling(mod) -> dict:
    return {
        "names": describe_module(mod, package="cogs.gambling", with_methods=True),
        "persistent_views": persistent_view_items(mod),
    }
