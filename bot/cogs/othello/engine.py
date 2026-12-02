"""盤面のルールと AI。"""
import random
import othello_engine


WEIGHT_TABLE = [
    [120, -20,  20,  5,  5,  20, -20, 120],
    [-20, -40,  -5, -5, -5,  -5, -40, -20],
    [ 20,  -5,  15,  3,  3,  15,  -5,  20],
    [  5,  -5,   3,  3,  3,   3,  -5,   5],
    [  5,  -5,   3,  3,  3,   3,  -5,   5],
    [ 20,  -5,  15,  3,  3,  15,  -5,  20],
    [-20, -40,  -5, -5, -5,  -5, -40, -20],
    [120, -20,  20,  5,  5,  20, -20, 120],
]


# 8方向
LEVEL6_TIME_LIMIT = 5.0  # レベル6の1手あたりの思考時間（秒）


LEVEL_NAMES = {1: "簡単", 2: "普通", 3: "中級", 4: "難しい", 5: "最難関", 6: "超難関"}


DIRECTIONS = [(-1, -1), (-1, 0), (-1, 1),
              ( 0, -1),          ( 0, 1),
              ( 1, -1), ( 1, 0), ( 1, 1)]


class OthelloBoard:
    """8×8のオセロ盤面を管理するクラス。"""

    def __init__(self):
        # 0=空, 1=黒, 2=白
        self.board: list = [[0] * 8 for _ in range(8)]
        # 初期配置
        self.board[3][3] = 2  # 白
        self.board[3][4] = 1  # 黒
        self.board[4][3] = 1  # 黒
        self.board[4][4] = 2  # 白

    def get_valid_moves(self, color: int) -> list:
        """指定色が置ける全マスを返す。"""
        valid = []
        for r in range(8):
            for c in range(8):
                if self.board[r][c] == 0 and self._can_place(r, c, color):
                    valid.append((r, c))
        return valid

    def _can_place(self, row: int, col: int, color: int) -> bool:
        """指定マスに石を置いて相手石を1枚以上ひっくり返せるか判定。"""
        opponent = 3 - color
        for dr, dc in DIRECTIONS:
            r, c = row + dr, col + dc
            count = 0
            while 0 <= r < 8 and 0 <= c < 8 and self.board[r][c] == opponent:
                r += dr
                c += dc
                count += 1
            if count > 0 and 0 <= r < 8 and 0 <= c < 8 and self.board[r][c] == color:
                return True
        return False

    def apply_move(self, row: int, col: int, color: int) -> bool:
        """手を適用し、石をひっくり返す。成功した場合 True を返す。"""
        if self.board[row][col] != 0:
            return False
        if not self._can_place(row, col, color):
            return False
        self.board[row][col] = color
        self.flip_stones(row, col, color)
        return True

    def flip_stones(self, row: int, col: int, color: int):
        """指定位置に置いた色の石を基点に、挟まれた石をすべてひっくり返す。"""
        opponent = 3 - color
        for dr, dc in DIRECTIONS:
            r, c = row + dr, col + dc
            to_flip = []
            while 0 <= r < 8 and 0 <= c < 8 and self.board[r][c] == opponent:
                to_flip.append((r, c))
                r += dr
                c += dc
            if to_flip and 0 <= r < 8 and 0 <= c < 8 and self.board[r][c] == color:
                for fr, fc in to_flip:
                    self.board[fr][fc] = color

    def is_game_over(self) -> bool:
        """双方とも置ける場所がない場合にゲーム終了。"""
        return not self.get_valid_moves(1) and not self.get_valid_moves(2)

    def count_stones(self) -> tuple:
        """(黒の数, 白の数) を返す。"""
        black = sum(row.count(1) for row in self.board)
        white = sum(row.count(2) for row in self.board)
        return black, white

    def get_winner(self) -> int:
        """0=引き分け, 1=黒の勝ち, 2=白の勝ち。"""
        black, white = self.count_stones()
        if black > white:
            return 1
        elif white > black:
            return 2
        return 0

    def copy(self) -> "OthelloBoard":
        """盤面のディープコピーを返す。"""
        new_board = OthelloBoard.__new__(OthelloBoard)
        new_board.board = [row[:] for row in self.board]
        return new_board


class OthelloAI:
    """オセロAI (レベル1〜6)。"""

    def __init__(self, level: int):
        self.level = level

    def get_move(self, board: OthelloBoard, color: int):
        """AIの手を返す。置ける手がない場合は None。"""
        valid_moves = board.get_valid_moves(color)
        if not valid_moves:
            return None

        if self.level == 1:
            return self._random(valid_moves)
        elif self.level == 2:
            return self._greedy(board, color, valid_moves)
        elif self.level == 3:
            return self._minimax_move(board, color, depth=3, use_alpha_beta=False, use_weight=False)
        elif self.level == 4:
            # 以前は石の数だけで評価していて弱かった（隅を簡単に取られる）ため、位置の重みで評価する
            return self._minimax_move(board, color, depth=5, use_alpha_beta=True, use_weight=True)
        elif self.level == 5:
            return self._minimax_move(board, color, depth=7, use_alpha_beta=True, use_weight=True)
        else:  # level 6: ビットボードで時間いっぱい読み、終盤は読み切る
            return othello_engine.strong_move(board.board, color, LEVEL6_TIME_LIMIT)

    def _random(self, valid_moves: list) -> tuple:
        """Lv1: ランダムに手を選ぶ。"""
        return random.choice(valid_moves)

    def _greedy(self, board: OthelloBoard, color: int, valid_moves: list) -> tuple:
        """Lv2: 最も多くの石を獲得できる手を選ぶ。"""
        best_move = None
        best_count = -1
        for r, c in valid_moves:
            tmp = board.copy()
            tmp.apply_move(r, c, color)
            my_count = sum(row.count(color) for row in tmp.board)
            if my_count > best_count:
                best_count = my_count
                best_move = (r, c)
        return best_move or valid_moves[0]

    def _minimax_move(self, board: OthelloBoard, color: int, depth: int, use_alpha_beta: bool, use_weight: bool) -> tuple:
        """Lv3〜5: minimax (alpha-beta) で最善手を選ぶ。"""
        valid_moves = board.get_valid_moves(color)
        if not valid_moves:
            return None

        best_move = valid_moves[0]
        best_score = float('-inf')
        alpha = float('-inf')
        beta = float('inf')

        for r, c in valid_moves:
            tmp = board.copy()
            tmp.apply_move(r, c, color)
            score = self._minimax(tmp, 3 - color, color, depth - 1, alpha, beta, False, use_alpha_beta, use_weight)
            if score > best_score:
                best_score = score
                best_move = (r, c)
            if use_alpha_beta:
                alpha = max(alpha, best_score)

        return best_move

    def _minimax(self, board: OthelloBoard, current_color: int, ai_color: int, depth: int,
                 alpha: float, beta: float, is_maximizing: bool,
                 use_alpha_beta: bool, use_weight: bool) -> float:
        """ミニマックス探索 (再帰)。"""
        if depth == 0 or board.is_game_over():
            return self._evaluate(board, ai_color, use_weight)

        valid_moves = board.get_valid_moves(current_color)

        # パスの場合
        if not valid_moves:
            return self._minimax(board, 3 - current_color, ai_color, depth - 1,
                                 alpha, beta, not is_maximizing, use_alpha_beta, use_weight)

        if is_maximizing:
            best = float('-inf')
            for r, c in valid_moves:
                tmp = board.copy()
                tmp.apply_move(r, c, current_color)
                val = self._minimax(tmp, 3 - current_color, ai_color, depth - 1,
                                    alpha, beta, False, use_alpha_beta, use_weight)
                best = max(best, val)
                if use_alpha_beta:
                    alpha = max(alpha, best)
                    if beta <= alpha:
                        break
            return best
        else:
            best = float('inf')
            for r, c in valid_moves:
                tmp = board.copy()
                tmp.apply_move(r, c, current_color)
                val = self._minimax(tmp, 3 - current_color, ai_color, depth - 1,
                                    alpha, beta, True, use_alpha_beta, use_weight)
                best = min(best, val)
                if use_alpha_beta:
                    beta = min(beta, best)
                    if beta <= alpha:
                        break
            return best

    def _evaluate(self, board: OthelloBoard, ai_color: int, use_weight: bool) -> float:
        """盤面評価関数。"""
        opponent = 3 - ai_color
        if use_weight:
            score = 0
            for r in range(8):
                for c in range(8):
                    if board.board[r][c] == ai_color:
                        score += WEIGHT_TABLE[r][c]
                    elif board.board[r][c] == opponent:
                        score -= WEIGHT_TABLE[r][c]
            return score
        else:
            my = sum(row.count(ai_color) for row in board.board)
            op = sum(row.count(opponent) for row in board.board)
            return my - op
