import { describe, expect, it } from 'vitest';
import * as O from './othello';
import * as C from './chess';
import * as S from './shogi';
import { previewBoardMove, type PreviewBoardGame } from './preview';

describe('previewBoardMove', () => {
  it('オセロの合法手を先行反映して手番を相手へ移す', () => {
    const g: PreviewBoardGame = {
      game: 'othello',
      status: 'active',
      state: { board: O.newBoard(), turn: 1 },
      turn: 1,
      my_turn: true,
      legal: ['2,3'],
      last_move: null,
    };
    const next = previewBoardMove(g, '2,3');
    expect(next).not.toBeNull();
    expect(next!.my_turn).toBe(false);
    expect(next!.legal).toEqual([]);
    expect(next!.turn).toBe(2);
    expect(next!.state.board[2][3]).toBe(1);
    expect(next!.last_move.at).toEqual([2, 3]);
    expect(next!.last_move.flipped.length).toBeGreaterThan(0);
  });

  it('チェスの合法手を先行反映してFENとlast_moveを更新する', () => {
    const g: PreviewBoardGame = {
      game: 'chess',
      status: 'active',
      state: { fen: C.START_FEN },
      turn: 1,
      my_turn: true,
      legal: ['e2e4'],
      last_move: null,
    };
    const next = previewBoardMove(g, 'e2e4');
    expect(next).not.toBeNull();
    expect(next!.my_turn).toBe(false);
    expect(next!.turn).toBe(2);
    expect(next!.state.fen).not.toBe(C.START_FEN);
    expect(next!.last_move).toBeTruthy();
  });

  it('将棋の合法手を先行反映してSFENとlast_moveを更新する', () => {
    const g: PreviewBoardGame = {
      game: 'shogi',
      status: 'active',
      state: { sfen: S.START_SFEN },
      turn: 1,
      my_turn: true,
      legal: ['7g7f'],
      last_move: null,
    };
    const next = previewBoardMove(g, '7g7f');
    expect(next).not.toBeNull();
    expect(next!.my_turn).toBe(false);
    expect(next!.turn).toBe(2);
    expect(next!.state.sfen).not.toBe(S.START_SFEN);
    expect(next!.last_move).toBeTruthy();
  });

  it('不正手・相手の手番・モックstateではnullを返す', () => {
    const mock: PreviewBoardGame = {
      game: 'othello',
      status: 'active',
      state: { b: 1 },
      turn: 1,
      my_turn: true,
      legal: ['m1'],
      last_move: null,
    };
    expect(previewBoardMove(mock, 'm1')).toBeNull();

    const notMyTurn: PreviewBoardGame = {
      game: 'othello',
      status: 'active',
      state: { board: O.newBoard(), turn: 1 },
      turn: 1,
      my_turn: false,
      legal: ['2,3'],
      last_move: null,
    };
    expect(previewBoardMove(notMyTurn, '2,3')).toBeNull();

    const illegal: PreviewBoardGame = { ...notMyTurn, my_turn: true };
    expect(previewBoardMove(illegal, '0,0')).toBeNull();
    expect(previewBoardMove(illegal, 'bad')).toBeNull();
  });
});
