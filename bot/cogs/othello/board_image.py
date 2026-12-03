"""盤面画像の生成。"""
import discord
import io
from PIL import Image, ImageDraw, ImageFont

from .engine import OthelloBoard


def generate_board_image(board: OthelloBoard, valid_moves: list) -> discord.File:
    """
    Pillowを使って8×8の盤面画像を生成し、discord.File として返す。
    valid_moves: [(row, col), ...] 左上から右下の順に番号付け
    """
    CELL = 60          # 1マスのピクセル数
    MARGIN = 30        # 行・列ラベル用のマージン
    SIZE = CELL * 8 + MARGIN  # 画像サイズ (510px)

    COLOR_BG = (45, 125, 70)       # 盤面の緑
    COLOR_GRID = (0, 0, 0)         # グリッド線
    COLOR_BLACK = (26, 26, 26)     # 黒石
    COLOR_WHITE = (245, 245, 245)  # 白石
    COLOR_HINT = (255, 215, 0)     # 設置可能マスの番号色
    COLOR_LABEL = (255, 255, 255)  # ラベル文字色

    img = Image.new("RGB", (SIZE, SIZE), COLOR_BG)
    draw = ImageDraw.Draw(img)

    # フォントの取得
    try:
        font = ImageFont.truetype("arial.ttf", 16)
        font_large = ImageFont.truetype("arial.ttf", 18)
    except Exception:
        try:
            font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 16)
            font_large = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 18)
        except Exception:
            font = ImageFont.load_default()
            font_large = font

    # 列ラベル (1-8)
    for c in range(8):
        x = MARGIN + c * CELL + CELL // 2
        try:
            draw.text((x, 8), str(c + 1), fill=COLOR_LABEL, font=font, anchor="mm")
        except Exception:
            draw.text((x - 4, 2), str(c + 1), fill=COLOR_LABEL, font=font)

    # 行ラベル (A-H)
    for r in range(8):
        y = MARGIN + r * CELL + CELL // 2
        try:
            draw.text((10, y), chr(ord('A') + r), fill=COLOR_LABEL, font=font, anchor="mm")
        except Exception:
            draw.text((2, y - 8), chr(ord('A') + r), fill=COLOR_LABEL, font=font)

    # グリッド線
    for i in range(9):
        x = MARGIN + i * CELL
        draw.line([(x, MARGIN), (x, SIZE)], fill=COLOR_GRID, width=1)
        y = MARGIN + i * CELL
        draw.line([(MARGIN, y), (SIZE, y)], fill=COLOR_GRID, width=1)

    # 設置可能マスを番号でインデックス付け (左上→右下順)
    hint_map = {}
    for idx, (r, c) in enumerate(valid_moves):
        hint_map[(r, c)] = idx + 1

    # 各マスを描画
    PAD = 5  # 石の余白
    for r in range(8):
        for c in range(8):
            x0 = MARGIN + c * CELL + PAD
            y0 = MARGIN + r * CELL + PAD
            x1 = MARGIN + (c + 1) * CELL - PAD
            y1 = MARGIN + (r + 1) * CELL - PAD
            cx = MARGIN + c * CELL + CELL // 2
            cy = MARGIN + r * CELL + CELL // 2

            cell_val = board.board[r][c]
            if cell_val == 1:
                draw.ellipse([x0, y0, x1, y1], fill=COLOR_BLACK)
            elif cell_val == 2:
                draw.ellipse([x0, y0, x1, y1], fill=COLOR_WHITE)
            elif (r, c) in hint_map:
                num = hint_map[(r, c)]
                try:
                    draw.text((cx, cy), str(num), fill=COLOR_HINT, font=font_large, anchor="mm")
                except Exception:
                    draw.text((cx - 6, cy - 9), str(num), fill=COLOR_HINT, font=font_large)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return discord.File(buf, filename="othello_board.png")
