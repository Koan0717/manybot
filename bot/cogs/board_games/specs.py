"""チェス・将棋それぞれのルールの窓口。"""
import discord
import chess_engine as ce
import shogi_engine as se
import board_images


CHESS_NAMES = {"k": "キング", "q": "クイーン", "r": "ルーク", "b": "ビショップ", "n": "ナイト", "p": "ポーン"}


CHESS_PROMO = {"q": "クイーン", "r": "ルーク", "b": "ビショップ", "n": "ナイト"}


class ChessSpec:
    key = "chess"
    name = "チェス"
    emoji = "♟️"
    prefix = "CHESS"
    color = discord.Color.dark_gold()
    side_names = ("⚪ 白", "⚫ 黒")
    filename = "chess_board.png"

    def new_state(self):
        return ce.ChessState.from_fen()

    def first_to_move(self, state) -> bool:
        return state.turn == ce.WHITE

    def legal(self, state):
        return ce.legal_moves(state)

    def apply(self, state, move):
        return ce.apply_move(state, move)

    def result(self, state, legal):
        r = ce.game_result(state, legal)
        if r is None:
            return None
        winner, reason = r
        return (None if winner is None else (1 if winner == ce.WHITE else 2), reason)

    def move_text(self, state, move, legal):
        return ce.move_to_san(state, move, legal)

    def ai(self, state, level):
        return ce.ai_move(state, level)

    def render(self, state, last_move, flip=False):
        return board_images.render_chess(state, last_move, flip)

    def in_check(self, state):
        return ce.in_check(state)

    def reason_text(self, reason):
        return {"checkmate": "チェックメイト", "stalemate": "ステイルメイト（引き分け）", "fifty": "50手ルール（引き分け）",
                "material": "駒不足（引き分け）"}.get(reason, reason)

    # --- 手の選び方 ---
    def piece_options(self, state, legal):
        """[(key, label, description)] 動かせる駒"""
        by_from = {}
        for m in legal:
            by_from.setdefault(m[0], []).append(m)
        out = []
        for f in sorted(by_from, key=lambda x: (x // 8 * -1, x % 8)):
            p = state.board[f]
            out.append((f"m{f}", f"{ce.sq_name(f)} の{CHESS_NAMES[p.lower()]}", f"動ける場所: {len({m[1] for m in by_from[f]})}か所"))
        return out

    def dest_options(self, state, legal, piece_key):
        f = int(piece_key[1:])
        seen, out = set(), []
        for m in legal:
            if m[0] != f or m[1] in seen:
                continue
            seen.add(m[1])
            cap = state.board[m[1]]
            desc = f"{CHESS_NAMES[cap.lower()]}を取る" if cap != "." else ("アンパッサン" if state.board[f].lower() == "p" and m[1] == state.ep else "")
            if state.board[f].lower() == "k" and abs(m[1] - f) == 2:
                desc = "キャスリング"
            out.append((str(m[1]), f"{ce.sq_name(m[1])} へ", desc or None))
        return out

    def finish_options(self, state, legal, piece_key, dest_key):
        """同じ移動先で選択肢が複数ある（成り）ときの [(label, move)]。1つなら [(None, move)]"""
        f, t = int(piece_key[1:]), int(dest_key)
        moves = [m for m in legal if m[0] == f and m[1] == t]
        if len(moves) <= 1:
            return [(None, moves[0])] if moves else []
        return [(f"{CHESS_PROMO[m[2]]}に昇格", m) for m in moves]


SHOGI_NAMES = {**se.KANJI, "+S": "成銀", "+N": "成桂", "+L": "成香"}


class ShogiSpec:
    key = "shogi"
    name = "将棋"
    emoji = "☗"
    prefix = "SHOGI"
    color = discord.Color.from_rgb(222, 178, 108)
    side_names = ("☗ 先手", "☖ 後手")
    filename = "shogi_board.png"

    def new_state(self):
        return se.ShogiState.from_sfen()

    def first_to_move(self, state) -> bool:
        return state.turn == se.SENTE

    def legal(self, state):
        return se.legal_moves(state)

    def apply(self, state, move):
        return se.apply_move(state, move)

    def result(self, state, legal):
        r = se.game_result(state, legal)
        if r is None:
            return None
        winner, reason = r
        return (None if winner is None else (1 if winner == se.SENTE else 2), reason)

    def move_text(self, state, move, legal):
        return se.move_to_text(state, move)

    def ai(self, state, level):
        return se.ai_move(state, level)

    def render(self, state, last_move, flip=False):
        return board_images.render_shogi(state, last_move)

    def in_check(self, state):
        return se.in_check(state)

    def reason_text(self, reason):
        return {"checkmate": "詰み", "max_moves": f"{se.MAX_PLIES}手に達したため引き分け"}.get(reason, reason)

    def piece_options(self, state, legal):
        by_from, drops = {}, {}
        for m in legal:
            if m[3]:
                drops[m[3]] = drops.get(m[3], 0) + 1
            else:
                by_from.setdefault(m[0], set()).add(m[1])
        out = []
        for f in sorted(by_from, key=lambda x: (-(x // 9), -(x % 9)) if state.turn == se.SENTE else (x // 9, x % 9)):
            k = se.kind_of(state.board[f])
            out.append((f"m{f}", f"{se.square_name(f)} の{SHOGI_NAMES[k]}", f"動ける場所: {len(by_from[f])}か所"))
        for k in se.HAND_ORDER:
            if k in drops:
                out.append((f"d{k}", f"持ち駒の {se.KANJI[k]} を打つ", f"打てる場所: {drops[k]}か所"))
        return out

    def dest_options(self, state, legal, piece_key):
        seen, out = set(), []
        if piece_key[0] == "d":
            kind = piece_key[1:]
            for m in legal:
                if m[3] == kind and m[1] not in seen:
                    seen.add(m[1])
                    out.append((str(m[1]), f"{se.square_name(m[1])} に打つ", None))
            return out
        f = int(piece_key[1:])
        for m in legal:
            if m[3] or m[0] != f or m[1] in seen:
                continue
            seen.add(m[1])
            cap = state.board[m[1]]
            out.append((str(m[1]), f"{se.square_name(m[1])} へ", f"{SHOGI_NAMES[se.kind_of(cap)]}を取る" if cap else None))
        return out

    def finish_options(self, state, legal, piece_key, dest_key):
        t = int(dest_key)
        if piece_key[0] == "d":
            moves = [m for m in legal if m[3] == piece_key[1:] and m[1] == t]
        else:
            f = int(piece_key[1:])
            moves = [m for m in legal if not m[3] and m[0] == f and m[1] == t]
        if len(moves) <= 1:
            return [(None, moves[0])] if moves else []
        return [("成る" if m[2] else "成らない", m) for m in sorted(moves, key=lambda m: not m[2])]


SPECS = {"chess": ChessSpec(), "shogi": ShogiSpec()}
