/**
 * メンバー画面「カジノ」タブのテスト。ゲームごとの画面、賭け金の入力、遊んだときの送信内容・結果表示・戦績を確かめる。
 * 待ち時間（演出）はタイマーを進めて飛ばす。ルーレット盤・お椀・競馬・High & Low は別ファイルの部品なので、
 * 受け取った値が分かる簡単な部品に差し替えている。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toastCalls } from '@/test/mocks';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());

const state = { routes: {} as Record<string, (body: any) => { status?: number; json: any }>, calls: [] as any[] };
vi.mock('@/lib/memberClient', () => ({
  memberFetch: async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    state.calls.push({ method, path, body });
    const handler = state.routes[`${method} ${path}`];
    const { status = 200, json } = handler ? handler(body) : { status: 404, json: {} };
    return { ok: status < 400, status, json: async () => json } as Response;
  },
}));

const { plain } = vi.hoisted(() => ({
  plain: (props: any) => JSON.stringify(props, (k, v) => (typeof v === 'function' ? undefined : v)),
}));
vi.mock('./RouletteWheel', async () => {
  const React = await import('react');
  return {
    default: React.forwardRef((_props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({ startSpin: () => {}, stop: () => {}, spinTo: async () => {} }));
      return <div data-stub="RouletteWheel" />;
    }),
  };
});
vi.mock('./DiceBowl', () => ({ default: (props: any) => <div data-stub="DiceBowl" data-props={plain(props)} /> }));
vi.mock('./HorseRace', async () => {
  const React = await import('react');
  return {
    default: (props: any) => {
      React.useEffect(() => { setTimeout(() => props.onFinish?.(), 3000); }, []);
      return <div data-stub="HorseRace" data-props={plain(props)} />;
    },
  };
});
vi.mock('./HighLow', () => ({
  default: (props: any) => (
    <div data-stub="HighLow" data-props={plain(props)}>
      <button onClick={props.onStart}>hl-start</button>
      <button onClick={async () => { const d = await props.onAction('guess', 'high'); if (d?.finished) props.onFinished(d); }}>hl-guess</button>
    </div>
  ),
}));

import Casino, { CasinoInfo } from './Casino';

const G = '/api/member/guilds/55/casino';
const INFO: CasinoInfo = {
  currency_name: 'ゴールド',
  games: [
    { key: 'coinflip', label: 'コイントス' }, { key: 'slot', label: 'スロット' }, { key: 'roulette', label: 'ルーレット' },
    { key: 'blackjack', label: 'ブラックジャック' }, { key: 'chinchiro', label: 'チンチロ' }, { key: 'horse', label: '競馬' },
    { key: 'highlow', label: 'ハイ＆ロー' },
  ],
  limits: { max_bet: 5000, max_plays: 10, daily_limit: 20000, tax_rate: 0.05 },
  status: { balance: 8000, plays_today: 3, bet_today: 1000 },
  multipliers: {
    coinflip: 1.9,
    slot: { seven: 50, star: 20, three: 5, two: 1.5 },
    roulette: { two: 2, three: 3, number: 36 },
    blackjack: { normal: 2, bj: 2.5 },
    horse: { tan: 5, fuku: 1.8 },
    highlow: { mul: 1.8, max_streak: 5, muls: [1.8, 3.2] },
  },
  horses: [{ num: 1, name: 'サクラ', emoji: '🐎' }, { num: 2, name: 'ハヤテ', emoji: '🏇' }],
  active_blackjack: null,
  active_highlow: null,
};
const STAT = (extra: Record<string, number>) => ({
  plays: 12, wins: 5, losses: 6, draws: 1, total_bet: 3400, total_payout: 2900, net_profit: -500, max_win: 900, extra,
});
const STATS = {
  coinflip: STAT({}),
  slot: { ...STAT({ slot_7: 1, slot_two: 4 }), net_profit: 1200 },
  chinchiro: STAT({ pinzoro: 1, hifumi: 2 }),
  highlow: { ...STAT({ cashout: 3 }), draws: 0, net_profit: 0 },
};

let onPlayed: ReturnType<typeof vi.fn>;

function routes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  state.routes = { [`GET ${G}/stats`]: () => ({ json: { stats: STATS } }), ...over };
}

const flush = (ms = 10000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function renderCasino(info: Partial<CasinoInfo> = {}) {
  const view = render(<Casino guildId="55" info={{ ...INFO, ...info }} onPlayed={onPlayed} />);
  await flush(0);
  return view;
}
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const clickText = (text: string | RegExp) => click(screen.getByText(text).closest('button')!);
const gameTab = (label: string) => click(screen.getByRole('button', { name: new RegExp(`^\\S+ ${label}$`) }));
const setBet = async (v: string) => {
  await act(async () => { fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: v } }); });
};
const posts = () => state.calls.filter((c) => c.method === 'POST').map((c) => [c.path.slice(G.length + 1), c.body]);
const statFetches = () => state.calls.filter((c) => c.path.endsWith('/stats')).length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  toastCalls.length = 0;
  state.calls = [];
  onPlayed = vi.fn();
  routes();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('カジノ', () => {
  it('ゲームごとの画面と戦績', async () => {
    const { container } = await renderCasino();
    const shots: Record<string, string> = {};
    for (const g of INFO.games) {
      await gameTab(g.label);
      shots[g.key] = container.innerHTML;
    }
    expect(shots).toMatchSnapshot();
  });

  it('進行中のブラックジャックがあればそこから始める', async () => {
    const bj = { id: 'b1', bet: 300, finished: false, player: [{ suit: '♥️', value: 'A' }, { suit: '♠️', value: '9' }], player_score: 20,
                 dealer: [{ suit: '♦️', value: 'K' }, null], dealer_score: 10 };
    const { container } = await renderCasino({ active_blackjack: bj });
    expect(container.innerHTML).toMatchSnapshot();
    // 勝負の途中はほかのゲームに切り替えられない
    await gameTab('コイントス');
    expect(screen.getByText('🃏 カードを引く')).toBeTruthy();
  });

  it('進行中の High & Low があればそこから始める', async () => {
    const { container } = await renderCasino({ active_highlow: { id: 'h1', finished: false } as any });
    expect(container.querySelector('[data-stub=HighLow]')).toBeTruthy();
  });

  it('賭け金の入力', async () => {
    await renderCasino();
    await setBet('12a3');
    expect((screen.getByPlaceholderText('0') as HTMLInputElement).value).toBe('123');
    await clickText('+1,000');
    expect((screen.getByPlaceholderText('0') as HTMLInputElement).value).toBe('1123');
    await clickText('最大');
    expect((screen.getByPlaceholderText('0') as HTMLInputElement).value).toBe('5000');
    await setBet('5001');
    expect(screen.getByText('1〜5,000 の整数で入力してください')).toBeTruthy();
    expect((screen.getByText('⚪ 表').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('上限は残高・1日の上限・回数で決まる', async () => {
    await renderCasino({ status: { balance: 8000, plays_today: 10, bet_today: 18500 } });
    await clickText('最大');
    expect((screen.getByPlaceholderText('0') as HTMLInputElement).value).toBe('1500');
    expect(screen.getByText('本日のプレイ上限に達しました')).toBeTruthy();
    expect((screen.getByText('⚪ 表').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('コイントス: 当たり', async () => {
    routes({ [`POST ${G}/coinflip`]: () => ({ json: { success: true, result: 'tails', win: true, payout: 950, bet: 500, tax: 25, balance: 8450, playNumber: 4 } }) });
    const { container } = await renderCasino();
    await setBet('500');
    const before = statFetches();
    await clickText('⚫ 裏');
    await flush();
    expect(posts()).toEqual([['coinflip', { bet: 500, choice: 'tails' }]]);
    expect(onPlayed.mock.calls).toEqual([[{ balance: 8450, plays_today: 4, bet_delta: 500 }]]);
    expect(statFetches()).toBe(before + 1);
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('コイントス: 外れ', async () => {
    routes({ [`POST ${G}/coinflip`]: () => ({ json: { success: true, result: 'heads', win: false, bet: 500, balance: 7500, playNumber: 4 } }) });
    const { container } = await renderCasino();
    await setBet('500');
    await clickText('⚫ 裏');
    await flush();
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('始められなかったらエラーを出す', async () => {
    routes({ [`POST ${G}/coinflip`]: () => ({ status: 400, json: { error: '残高が足りません' } }) });
    await renderCasino();
    await setBet('500');
    await clickText('⚪ 表');
    await flush();
    expect(toastCalls).toEqual(['error:残高が足りません']);
    expect(onPlayed).not.toHaveBeenCalled();
    expect(screen.getByText('?')).toBeTruthy();
  });

  it('スロット', async () => {
    routes({ [`POST ${G}/slot`]: () => ({ json: { success: true, reels: ['7️⃣', '7️⃣', '7️⃣'], win: true, payout: 5000, mul: 50, bet: 100, balance: 12900, playNumber: 4 } }) });
    const { container } = await renderCasino();
    await gameTab('スロット');
    await setBet('100');
    await clickText('🎰 スピン');
    await flush();
    expect(posts()).toEqual([['slot', { bet: 100 }]]);
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('ルーレット: 色と数字', async () => {
    routes({ [`POST ${G}/roulette`]: (b) => ({ json: { success: true, number: 7, win: b.bet_type === 'number', payout: 3600, mul: 36, bet: 100, balance: 9000, playNumber: 4 } }) });
    const { container } = await renderCasino();
    await gameTab('ルーレット');
    await setBet('100');
    await clickText('🎡 スピン');
    await flush();
    expect(container.innerHTML).toMatchSnapshot('赤に賭けて外れ');
    await click(screen.getByText(/13-24/).closest('button')!);
    await clickText('🎡 スピン');
    await flush();
    await act(async () => { fireEvent.change(screen.getByRole('combobox'), { target: { value: '7' } }); });
    await clickText('🎡 スピン');
    await flush();
    expect(posts()).toEqual([
      ['roulette', { bet: 100, bet_type: 'red' }],
      ['roulette', { bet: 100, bet_type: 'dozen2' }],
      ['roulette', { bet: 100, bet_type: 'number', number: 7 }],
    ]);
    expect(container.innerHTML).toMatchSnapshot('数字が当たり');
  });

  it('ブラックジャック: 配る・引く・勝負', async () => {
    const hand = { id: 'b1', bet: 200, player: [{ suit: '♣️', value: '5' }, { suit: '♥️', value: '6' }], player_score: 11,
                   dealer: [{ suit: '♠️', value: '9' }, null], dealer_score: 9 };
    routes({
      [`POST ${G}/blackjack`]: (b) => ({
        json: b.action === 'start' ? { success: true, ...hand, finished: false, balance: 7800, playNumber: 4 }
          : b.action === 'hit' ? { success: true, ...hand, player: [...hand.player, { suit: '♦️', value: 'K' }], player_score: 21, finished: false, balance: 7800 }
          : { success: true, ...hand, dealer: [{ suit: '♠️', value: '9' }, { suit: '♠️', value: '8' }], dealer_score: 17, finished: true, outcome: 'win', payout: 400, tax: 20, balance: 8180 },
      }),
    });
    const { container } = await renderCasino();
    await gameTab('ブラックジャック');
    await setBet('200');
    await clickText('🃏 カードを配る');
    await clickText('🃏 カードを引く');
    expect(container.innerHTML).toMatchSnapshot('途中');
    await clickText('🛑 勝負する');
    expect(posts()).toEqual([['blackjack', { action: 'start', bet: 200 }], ['blackjack', { action: 'hit', id: 'b1' }], ['blackjack', { action: 'stand', id: 'b1' }]]);
    expect(onPlayed.mock.calls).toEqual([[{ balance: 7800, plays_today: 4, bet_delta: 200 }], [{ balance: 7800 }], [{ balance: 8180 }]]);
    expect(container.innerHTML).toMatchSnapshot('勝ち');
  });

  it('ブラックジャック: 結果ごとの表示', async () => {
    const out: Record<string, string> = {};
    for (const outcome of ['bj', 'push', 'bust', 'dealer_bust', 'lose', 'draw']) {
      routes({ [`POST ${G}/blackjack`]: () => ({ json: { success: true, id: 'x', bet: 100, player: [], player_score: 0, dealer: [], dealer_score: 0, finished: true, outcome, payout: 250, balance: 1, resumed: outcome === 'push' } }) });
      const { container, unmount } = await renderCasino();
      await gameTab('ブラックジャック');
      await setBet('100');
      await clickText('🃏 カードを配る');
      out[outcome] = container.querySelector('.font-bold.text-base')?.parentElement?.textContent ?? '';
      unmount();
    }
    expect(out).toMatchSnapshot();
    expect(toastCalls).toEqual(['toast:進行中のゲームの続きです']);
  });

  it('チンチロ: 3回振って Bot と勝負', async () => {
    const roll = (dice: number[], name: string) => ({ dice, name });
    routes({
      [`POST ${G}/chinchiro`]: () => ({
        json: { success: true, bet: 300, player: [roll([1, 2, 4], '目なし'), roll([2, 2, 5], '5の目')], npc: [roll([3, 3, 1], '1の目')],
                playerHand: { name: '5の目' }, npcHand: { name: '1の目' }, status: 'player_win', winAmount: 300, tax: 15, balance: 8285, playNumber: 4 },
      }),
    });
    const { container } = await renderCasino();
    await gameTab('チンチロ');
    await setBet('300');
    await clickText('🎲 チンチロリンを始める');
    expect(container.innerHTML).toMatchSnapshot('開始');
    await clickText(/サイコロを振る/);
    await flush(1000);
    expect(container.querySelector('[data-stub=DiceBowl]')!.getAttribute('data-props')).toMatchSnapshot('転がっている途中');
    await flush();
    expect(onPlayed).not.toHaveBeenCalled();
    await clickText(/サイコロを振る/);
    await flush();
    expect(onPlayed.mock.calls).toEqual([[{ balance: 8285, plays_today: 4, bet_delta: 300 }]]);
    expect(container.innerHTML).toMatchSnapshot('結果');
  });

  it('チンチロ: 引き分けと負け', async () => {
    const out: Record<string, string> = {};
    for (const status of ['draw', 'npc_win']) {
      routes({ [`POST ${G}/chinchiro`]: () => ({ json: { success: true, bet: 300, player: [{ dice: [1, 2, 3], name: 'ヒフミ' }], npc: [],
        playerHand: { name: 'ヒフミ' }, npcHand: { name: '-' }, status, loss: 600, balance: 7400, playNumber: 4 } }) });
      const { container, unmount } = await renderCasino();
      await gameTab('チンチロ');
      await setBet('300');
      await clickText('🎲 チンチロリンを始める');
      await clickText(/サイコロを振る/);
      await flush();
      out[status] = container.innerHTML;
      unmount();
    }
    expect(out).toMatchSnapshot();
  });

  it('競馬', async () => {
    routes({ [`POST ${G}/horse`]: () => ({ json: { success: true, win: true, rank: 2, mul: 1.8, payout: 180, bet: 100, balance: 8080, playNumber: 4, frames: [] } }) });
    const { container } = await renderCasino();
    await gameTab('競馬');
    await clickText(/ハヤテ/);
    await clickText(/複勝/);
    await setBet('100');
    await clickText('🏇 レース開始');
    expect(onPlayed).not.toHaveBeenCalled();
    await flush();
    expect(posts()).toEqual([['horse', { bet: 100, horse: 2, bet_type: 'fuku' }]]);
    expect(onPlayed).toHaveBeenCalledTimes(1);
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('High & Low: 始めて当てて受け取る', async () => {
    routes({
      [`POST ${G}/highlow`]: (b) => ({
        json: b.action === 'start'
          ? { success: true, id: 'h1', bet: 100, streak: 0, finished: false, balance: 7900, playNumber: 4 }
          : { success: true, id: 'h1', bet: 100, streak: 5, finished: true, balance: 8500, result: { isWin: true, payout: 600, reason: 'max', tax: 30 } },
      }),
    });
    const { container } = await renderCasino();
    await gameTab('ハイ＆ロー');
    await setBet('100');
    await clickText('hl-start');
    await clickText('hl-guess');
    expect(posts()).toEqual([['highlow', { action: 'start', bet: 100 }], ['highlow', { action: 'guess', guess: 'high', id: 'h1' }]]);
    expect(onPlayed.mock.calls).toEqual([[{ balance: 7900, plays_today: 4, bet_delta: 100 }], [{ balance: 8500 }]]);
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('High & Low: 引き分け・ハズレ', async () => {
    const out: Record<string, string> = {};
    for (const [name, result, streak] of [['draw', { isWin: false, isDraw: true, payout: 100 }, 0], ['miss', { isWin: false, isDraw: false, payout: 0 }, 2]] as const) {
      routes({ [`POST ${G}/highlow`]: () => ({ json: { success: true, id: 'h1', bet: 100, streak, finished: true, balance: 1, result } }) });
      const { container, unmount } = await renderCasino({ active_highlow: { id: 'h1', finished: false } as any });
      await clickText('hl-guess');
      out[name] = container.querySelector('.font-bold.text-base')?.parentElement?.textContent ?? container.innerHTML;
      unmount();
    }
    expect(out).toMatchSnapshot();
  });
});
