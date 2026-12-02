"""bot.py が読み込む全 Cog について、登録されるもの（コマンド・リスナー・パネルのボタン）が変わっていないことを確かめる。"""
import json

import pytest

from tests.extensions import SNAPSHOT, bot_extensions, describe_all
from tests.conftest import requires_db

pytestmark = requires_db  # Cog によっては読み込み時に DB を使う


@pytest.fixture(scope="module")
def actual():
    return json.loads(json.dumps(describe_all(), ensure_ascii=False))


@pytest.fixture(scope="module")
def expected():
    with open(SNAPSHOT, encoding="utf-8") as f:
        return json.load(f)


def test_bot_loads_the_same_extensions(expected):
    assert sorted(bot_extensions()) == sorted(expected)


@pytest.mark.parametrize("ext", bot_extensions())
def test_extension_registers_the_same_things(ext, actual, expected):
    assert actual[ext] == expected[ext]
