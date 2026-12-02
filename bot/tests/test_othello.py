"""cogs.othello（オセロ）のテスト。分割などのリファクタリングの前後で同じ結果になることを確かめる。"""
import random

import discord
import pytest

import cogs.othello as othello
from tests.conftest import run
from tests.fakes import FakeBot, FakeChannel
from tests.surface import assert_same_as_snapshot, names_imported_from

GID = 999


def test_names_methods_and_panel_buttons_are_unchanged():
    assert_same_as_snapshot("cogs.othello")


def test_every_name_imported_by_the_bot_exists():
    assert all(hasattr(othello, n) for n in names_imported_from("cogs.othello"))


def test_cog_registers_panel():
    bot = FakeBot()
    run(othello.OthelloCog(bot).cog_load())
    assert [type(v).__name__ for v in bot.views] == ["OthelloPanelView"]


# --- ルール -------------------------------------------------------------------

def test_initial_board():
    b = othello.OthelloBoard()
    assert b.count_stones() == (2, 2)
    assert sorted(b.get_valid_moves(1)) == [(2, 3), (3, 2), (4, 5), (5, 4)]
    assert b.is_game_over() is False


def test_apply_move_flips_and_rejects_illegal():
    b = othello.OthelloBoard()
    assert b.apply_move(0, 0, 1) is False
    assert b.apply_move(2, 3, 1) is True
    assert b.count_stones() == (4, 1)
    assert b.apply_move(2, 3, 2) is False  # 埋まっているマス


def test_copy_is_independent():
    b = othello.OthelloBoard()
    c = b.copy()
    c.apply_move(2, 3, 1)
    assert b.count_stones() == (2, 2)


def test_winner_when_board_is_full_of_black():
    b = othello.OthelloBoard()
    b.board = [[1] * 8 for _ in range(8)]
    assert b.is_game_over() is True and b.get_winner() == 1 and b.count_stones() == (64, 0)


@pytest.mark.parametrize("level", [1, 2, 3, 4])
def test_ai_plays_a_full_legal_game(level):
    random.seed(level)
    b = othello.OthelloBoard()
    ai = othello.OthelloAI(level)
    color = 1
    for _ in range(100):
        if b.is_game_over():
            break
        moves = b.get_valid_moves(color)
        if moves:
            move = ai.get_move(b, color)
            assert move in moves
            assert b.apply_move(*move, color)
        color = 3 - color
    assert b.is_game_over()
    assert sum(b.count_stones()) <= 64


def test_board_image_is_png():
    b = othello.OthelloBoard()
    f = othello.generate_board_image(b, b.get_valid_moves(1))
    assert isinstance(f, discord.File) and f.filename == "othello_board.png"
    assert f.fp.read(8) == b"\x89PNG\r\n\x1a\n"


# --- サーバーごとの設定が対局画面に効くこと -----------------------------------
# 盤面の表示は Cog 起動時に覚えた Bot から通貨名を読む。分割でここが切れると表示から賭け金が消える。

def test_board_shows_bet_with_server_currency_name():
    othello.OthelloCog(FakeBot({GID: {"CURRENCY_NAME": "ゴールド"}}))
    session = othello.OthelloSession(black_id=1, white_id=None, channel_id=5, guild_id=GID,
                                     bet=300, is_ai=True, ai_level=2, ai_mult=2.5)
    channel = FakeChannel(5)
    run(othello.show_game_board(channel, session))
    [(_, kwargs)] = channel.sent
    fields = {f.name: f.value for f in kwargs["embed"].fields}
    assert fields["💰 賭け金"] == "300 ゴールド（勝つと ×2.5）"
    assert isinstance(kwargs["view"], othello.MoveRequestView)
