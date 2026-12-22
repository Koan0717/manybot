import * as O from './othello';
import * as C from './chess';
import * as S from './shogi';

export interface PreviewBoardGame {
  game: 'othello' | 'chess' | 'shogi';
  status: 'invited' | 'active' | 'finished' | 'declined' | 'cancelled';
  state: any;
  turn: 1 | 2;
  my_turn: boolean;
  legal: string[];
  last_move: any;
}

/**
 * 自分の手をサーバー応答前に盤面へ先行反映するための純粋関数。
 * 不正手やモック state など適用できない場合は null を返す。
 */
export function previewBoardMove<T extends PreviewBoardGame>(g: T, move: string): T | null {
  if (g.status !== 'active' || !g.my_turn) return null;
  try {
    if (g.game === 'othello') {
      if (!Array.isArray(g.state?.board) || !/^[0-7],[0-7]$/.test(move)) return null;
      const [r, c] = move.split(',').map(Number);
      const res = O.applyMove(g.state.board, r, c, g.turn);
      if (!res) return null;
      let nextTurn: 1 | 2 = g.turn === 1 ? 2 : 1;
      if (!O.validMoves(res.board, nextTurn).length && O.validMoves(res.board, g.turn).length) {
        nextTurn = g.turn;
      }
      return {
        ...g,
        state: { board: res.board, turn: nextTurn },
        turn: nextTurn,
        my_turn: false,
        legal: [],
        last_move: { at: [r, c], flipped: res.flipped },
      };
    }
    if (g.game === 'chess') {
      if (typeof g.state?.fen !== 'string') return null;
      const st = C.fromFen(g.state.fen);
      const m = C.legalMoves(st).find((x) => C.moveToUci(x) === move);
      if (!m) return null;
      const next = C.applyMove(st, m);
      return {
        ...g,
        state: { fen: C.toFen(next) },
        turn: next.turn === 'w' ? 1 : 2,
        my_turn: false,
        legal: [],
        last_move: { from: m[0], to: m[1] },
      };
    }
    if (g.game === 'shogi') {
      if (typeof g.state?.sfen !== 'string') return null;
      const st = S.fromSfen(g.state.sfen);
      const m = S.legalMoves(st).find((x) => S.moveToUsi(x) === move);
      if (!m) return null;
      const next = S.applyMove(st, m);
      return {
        ...g,
        state: { sfen: S.toSfen(next) },
        turn: next.turn === 'b' ? 1 : 2,
        my_turn: false,
        legal: [],
        last_move: { from: m[0], to: m[1] },
      };
    }
  } catch {
    return null;
  }
  return null;
}
