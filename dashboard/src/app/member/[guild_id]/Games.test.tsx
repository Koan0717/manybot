/**
 * メンバー画面「ゲーム」タブ（オセロ・チェス・将棋・ポーカー）のテスト。一覧・届いた招待・ゲームの切り替え・
 * AI対戦と対人戦の申し込み・対局画面（手を指す・受ける/断る/取り消す・投了・結果と精算・自動更新）を確かめる。
 * ファイルを分けるなどのリファクタリングの前後で、描画と送る内容が変わらないことを見る。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, toastCalls } from '@/test/mocks';

const ctx = vi.hoisted(() => ({ channelId: null as string | null }));
vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('@/lib/memberClient', () => ({
  memberFetch: (path: string, init?: RequestInit) => fetch(path, init),
  getActivityContext: () => (ctx.channelId ? { guildId: '55', channelId: ctx.channelId } : null),
}));
vi.mock('./Boards', () => {
  const board = (name: string) => ({ onMove, ...props }: any) => (
    <div data-board={name} data-props={JSON.stringify(props)}>
      <button onClick={() => onMove('m1')}>指す</button>
    </div>
  );
  return { OthelloBoardView: board('othello'), ChessBoardView: board('chess'), ShogiBoardView: board('shogi') };
});
vi.mock('./Poker', () => ({
  default: ({ onLock, onBalance, onFinished, ...props }: any) => (
    <div data-poker={JSON.stringify(props)}>
      <button onClick={() => onLock(true)}>卓につく</button>
      <button onClick={() => onLock(false)}>卓を離れる</button>
      <button onClick={() => onBalance(9)}>残高</button>
    </div>
  ),
}));

import Games, { BoardGameView, GamesInfo } from './Games';

const B = '/api/member/guilds/55/boardgames';
const ME = { id: '1', name: '自分', avatar_url: 'me.png' };
const TARO = { id: '2', name: 'たろう', avatar_url: '' };
function bg(over: Partial<BoardGameView> = {}): BoardGameView {
  return {
    id: 'g1', game: 'othello', mode: 'ai', status: 'active', ai_level: 5, bet: 0, you: 1, first: ME, second: null,
    inviter_id: null, state: { b: 1 }, turn: 1, my_turn: true, legal: ['d3'], history: ['d3', 'c5'], last_move: null,
    notes: [], winner: null, reason: null, settlement: null, ...over,
  };
}
const GAMES: GamesInfo['games'] = [
  { key: 'othello', label: 'オセロ', bet_enabled: true, ai_mult: { '4': 2, '5': 3, '6': 6 }, ai_max_bet: { '5': 1000 } },
  { key: 'chess', label: 'チェス', bet_enabled: false },
  { key: 'shogi', label: '将棋', bet_enabled: true },
];
const MINE = [
  bg({ id: 'inv', mode: 'pvp', status: 'invited', first: TARO, second: ME, you: 2, inviter_id: '2', game: 'chess', bet: 500 }),
  bg({ id: 'wait', mode: 'pvp', status: 'invited', first: ME, second: TARO, inviter_id: '1' }),
  bg({ id: 'act', mode: 'ai', ai_level: 3 }),
  bg({ id: 'opp', mode: 'pvp', status: 'active', my_turn: false, second: TARO, game: 'shogi', bet: 1200 }),
  bg({ id: 'win', status: 'finished', winner: 1 }),
  bg({ id: 'lose', status: 'finished', winner: 2, mode: 'pvp', second: TARO }),
  bg({ id: 'draw', status: 'finished', winner: 0 }),
  bg({ id: 'dec', status: 'declined', mode: 'pvp', second: null }),
  bg({ id: 'can', status: 'cancelled', mode: 'pvp', second: TARO }),
];
function info(over: Partial<GamesInfo> = {}): GamesInfo {
  return { enabled: true, currency_name: 'コイン', games: GAMES, mine: MINE, voice_peers: [], poker: null, ...over };
}

let calls: ReturnType<typeof mockFetch>;
function routes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  calls = mockFetch({
    [`GET ${B}`]: () => ({ json: { enabled: true, mine: MINE, voice_peers: [] } }),
    [`POST ${B}`]: (b) => ({ json: { game: bg({ id: 'new', mode: b.action === 'ai' ? 'ai' : 'pvp', game: b.game, status: b.action === 'ai' ? 'active' : 'invited', inviter_id: '1', second: TARO }) } }),
    ...over,
  });
}
const posts = () => calls.filter((c) => c.method === 'POST').map((c) => ({ url: c.url, body: c.body }));
const gets = (url: string) => calls.filter((c) => c.method === 'GET' && c.url === url).length;

let changed = 0;
let opened = 0;
function renderGames(i: GamesInfo = info(), extra: { openGameId?: string | null } = {}) {
  return render(<Games guildId="55" info={i} onChanged={() => changed++} openGameId={extra.openGameId} onOpened={() => opened++} />);
}
const flush = async () => { await act(async () => {}); await act(async () => {}); };
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
const btn = (text: string) => screen.getByText(text, { exact: false, selector: 'button, button *' }).closest('button')!;
const tick = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); await flush(); };
const myGame = (opp: string, n = 0) => screen.getAllByText(`vs ${opp}`)[n].closest('button')!;

beforeEach(() => {
  toastCalls.length = 0;
  changed = 0;
  opened = 0;
  ctx.channelId = null;
  routes();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ゲーム一覧', () => {
  it('届いた招待・ゲームの選択・AI対戦・対人戦・自分の対局を表示する', () => {
    const { container } = renderGames(info({ poker: { info: { min_bet: 1 } as any, active: null, balance: 50 } }));
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('ゲームが1つだけなら選択を出さず、ポーカーが対戦中ならポーカーから始める', () => {
    const { container } = renderGames(info({ games: [GAMES[1]], mine: [] }));
    expect(container.querySelectorAll('.grid.gap-2').length).toBe(0);
    expect(screen.getByText('AIと対戦')).toBeTruthy();
    cleanup();
    const active = { id: 'p1' } as any;
    renderGames(info({ games: GAMES.slice(0, 3), mine: [], poker: { info: {} as any, active, balance: 70 } }));
    expect(JSON.parse(document.querySelector('[data-poker]')!.getAttribute('data-poker')!)).toEqual({ guildId: '55', info: {}, initial: active, cur: 'コイン', balance: 70 });
    expect(document.querySelector('.grid-cols-4')).toBeTruthy();
    cleanup();
    renderGames(info({ games: [], mine: [], poker: { info: {} as any, active: null, balance: 0 } }));
    expect(document.querySelector('[data-poker]')).toBeTruthy();
  });

  it('ポーカーの対戦中は他のゲームに切り替えられない。終わると古い卓を消す', async () => {
    renderGames(info({ mine: [], poker: { info: {} as any, active: { id: 'p1' } as any, balance: 70 } }));
    await click(btn('卓につく'));
    await click(btn('オセロ'));
    expect(document.querySelector('[data-poker]')).toBeTruthy();
    await click(btn('残高'));
    await click(btn('卓を離れる'));
    expect(JSON.parse(document.querySelector('[data-poker]')!.getAttribute('data-poker')!)).toMatchObject({ initial: null, balance: 9 });
    await click(btn('チェス'));
    expect(document.querySelector('[data-poker]')).toBe(null);
    expect(screen.queryByText('賭け金（各自）')).toBe(null);
    await click(btn('ポーカー'));
    expect(document.querySelector('[data-poker]')).toBeTruthy();
  });

  it('AI対戦: レベル4以上で賭けられ、上限・倍率を出して申し込む', async () => {
    const { container } = renderGames(info({ mine: [] }));
    expect(screen.getByText('AI対戦で賭けられるのはレベル4以上です（Lv4 ×2・Lv5 ×3・Lv6 ×6）')).toBeTruthy();
    await click(btn('Lv5'));
    const bet = screen.getByPlaceholderText('賭け金（上限 1,000・空欄で賭けなし）');
    await change(bet, '1a2b00');
    expect((bet as HTMLInputElement).value).toBe('1200');
    expect(screen.getByText('レベル5の賭け金の上限は 1,000 です')).toBeTruthy();
    await change(bet, '333');
    expect(screen.getByText('勝つと 999（賭け金の3倍）、引き分けは返金、負けると没収です')).toBeTruthy();
    await click(btn('Lv6'));
    expect(screen.getByPlaceholderText('賭け金（空欄・0 で賭けなし）')).toBeTruthy();
    expect(screen.getByText('勝つと 1,998（賭け金の6倍）', { exact: false })).toBeTruthy();
    await click(btn('Lv4'));
    expect(screen.getByText('勝つと 666（賭け金の2倍）', { exact: false })).toBeTruthy();
    await click(btn('AI対戦を始める'));
    expect(posts()).toEqual([{ url: B, body: { game: 'othello', action: 'ai', level: 4, bet: 333 } }]);
    expect(changed).toBe(1);
    expect(gets(B)).toBe(1);
    expect(container.textContent).toContain('ゲーム一覧へ');
  });

  it('AI対戦: 賭けられないレベル・ゲームでは賭け金 0。切り替えると賭け金の入力を空に戻す', async () => {
    renderGames(info({ mine: [] }));
    await click(btn('Lv5'));
    await change(screen.getByPlaceholderText('賭け金（上限 1,000・空欄で賭けなし）'), '50');
    await click(btn('将棋'));
    await click(btn('オセロ'));
    expect((screen.getByPlaceholderText('賭け金（上限 1,000・空欄で賭けなし）') as HTMLInputElement).value).toBe('');
    await change(screen.getByPlaceholderText('賭け金（上限 1,000・空欄で賭けなし）'), '50');
    await click(btn('Lv2'));
    expect(screen.queryByPlaceholderText('賭け金（上限 1,000・空欄で賭けなし）')).toBe(null);
    await click(btn('AI対戦を始める'));
    expect(posts()[0].body).toEqual({ game: 'othello', action: 'ai', level: 2, bet: 0 });
  });

  it('申し込みに失敗したらエラーを出す', async () => {
    routes({ [`POST ${B}`]: () => ({ status: 400, json: { error: '所持金が足りません' } }) });
    renderGames(info({ mine: [] }));
    await click(btn('AI対戦を始める'));
    expect(toastCalls).toEqual(['error:所持金が足りません']);
    expect(changed).toBe(0);
    expect(btn('AI対戦を始める').hasAttribute('disabled')).toBe(false);
    routes({ [`POST ${B}`]: () => ({ json: { error: '対局の上限です' } }) });
    await click(btn('AI対戦を始める'));
    expect(toastCalls).toEqual(['error:所持金が足りません', 'error:対局の上限です']);
    expect(changed).toBe(0);
  });

  it('AI対戦: 倍率の設定が無いゲームは2倍', async () => {
    renderGames(info({ mine: [] }));
    await click(btn('将棋'));
    await click(btn('Lv4'));
    await change(screen.getByPlaceholderText('賭け金（空欄・0 で賭けなし）'), '10');
    expect(screen.getByText('勝つと 20（賭け金の2倍）', { exact: false })).toBeTruthy();
  });

  it('対人戦: 通話にいる人・名前で検索した人に賭け金つきで申し込む', async () => {
    routes({
      [`GET /api/member/guilds/55/members?q=${encodeURIComponent('た ろ')}`]: () => ({ json: { members: [
        { id: '2', display_name: 'たろう', avatar_url: 't.png', is_bot: false },
        { id: '9', display_name: 'たろBot', avatar_url: 'b.png', is_bot: true },
      ] } }),
    });
    const { container } = renderGames(info({ mine: [], voice_peers: [{ id: '3', name: 'はなこ', avatar_url: 'h.png' }, { id: '4', name: 'じろう', avatar_url: '' }] }));
    await change(screen.getByPlaceholderText('金額を入力（空欄・0 で賭けなし）'), '2x50');
    expect(screen.getByText('賭け金は各自 250 コイン（相手も同じ額を賭けます。勝った人が 500 を受け取ります）。', { exact: false })).toBeTruthy();
    expect(container.querySelector('.bg-indigo-950\\/40')!.innerHTML).toMatchSnapshot();
    await click(screen.getAllByText('オセロを申し込む')[0]);
    expect(posts()).toEqual([{ url: B, body: { game: 'othello', action: 'invite', opponent_id: '3', bet: 250 } }]);
    await click(btn('ゲーム一覧へ'));
    const search = screen.getByPlaceholderText('名前で検索して申し込む');
    await change(search, ' た ろ ');
    await tick(299);
    expect(calls.some((c) => c.url.includes('/members'))).toBe(false);
    await tick(1);
    expect(screen.getByText('たろう')).toBeTruthy();
    expect(screen.queryByText('たろBot')).toBe(null);
    await click(screen.getByText('申し込む'));
    expect(posts()[1]).toEqual({ url: B, body: { game: 'othello', action: 'invite', opponent_id: '2', bet: 250 } });
    await click(btn('ゲーム一覧へ'));
    expect((screen.getByPlaceholderText('名前で検索して申し込む') as HTMLInputElement).value).toBe('');
  });

  it('対人戦: 検索語を消したら結果を消し、打ち直したら前の検索は捨てる', async () => {
    routes({
      'GET /api/member/guilds/55/members?q=a': () => ({ json: { members: [{ id: '5', display_name: 'あ', avatar_url: '', is_bot: false }] } }),
      'GET /api/member/guilds/55/members?q=ab': () => ({ json: { members: [] } }),
    });
    renderGames(info({ mine: [] }));
    const search = screen.getByPlaceholderText('名前で検索して申し込む');
    await change(search, 'a');
    await tick(300);
    expect(screen.getByText('あ')).toBeTruthy();
    await change(search, '  ');
    expect(screen.queryByText('あ')).toBe(null);
    await change(search, 'a');
    await tick(100);
    await change(search, 'ab');
    await tick(300);
    expect(calls.filter((c) => c.url.includes('/members')).map((c) => c.url)).toEqual(['/api/member/guilds/55/members?q=a', '/api/member/guilds/55/members?q=ab']);
    expect(screen.queryByText('あ')).toBe(null);
  });

  it('一覧を開いているあいだは6秒ごとに取り直す（通話中はそのチャンネルで）', async () => {
    ctx.channelId = 'c9';
    routes({ [`GET ${B}?channel_id=c9`]: () => ({ json: { enabled: true, mine: [bg({ id: 'z', status: 'finished', winner: 1, mode: 'pvp', second: TARO })], voice_peers: [{ id: '3', name: 'はなこ', avatar_url: '' }] } }) });
    const { unmount } = renderGames();
    await tick(5999);
    expect(calls.length).toBe(0);
    await tick(1);
    expect(calls.map((c) => c.url)).toEqual([`${B}?channel_id=c9`]);
    expect(screen.getAllByText('vs たろう').length).toBe(1);
    expect(screen.getByText('はなこ')).toBeTruthy();
    unmount();
    await tick(60_000);
    expect(calls.length).toBe(1);
  });

  it('取り直しで無効になっていたら一覧を変えない', async () => {
    routes({ [`GET ${B}`]: () => ({ json: { enabled: false } }) });
    renderGames();
    await tick(6000);
    expect(screen.getAllByText('vs たろう').length).toBe(4);
  });

  it('対人戦: 前の検索の結果が後から届いても使わない', async () => {
    let late!: (v: any) => void;
    const base = (globalThis as any).fetch;
    renderGames(info({ mine: [] }));
    (globalThis as any).fetch = (url: string, init?: RequestInit) =>
      url.endsWith('?q=a')
        ? new Promise((r) => { late = r; })
        : url.endsWith('?q=ab')
          ? Promise.resolve({ ok: true, status: 200, json: async () => ({ members: [{ id: '6', display_name: 'あぶ', avatar_url: '', is_bot: false }] }) })
          : base(url, init);
    const search = screen.getByPlaceholderText('名前で検索して申し込む');
    await change(search, 'a');
    await tick(300);
    await change(search, 'ab');
    await tick(300);
    expect(screen.getByText('あぶ')).toBeTruthy();
    await act(async () => { late({ ok: true, status: 200, json: async () => ({ members: [{ id: '5', display_name: 'あ', avatar_url: '', is_bot: false }] }) }); });
    await flush();
    expect(screen.getByText('あぶ')).toBeTruthy();
    expect(screen.queryByText('あ')).toBe(null);
  });
});

describe('対局画面', () => {
  it('AI対戦を開いて手を指し、勝って精算を出す', async () => {
    routes({
      [`POST ${B}/act`]: (b) => ({ json: { game: bg({ id: 'act', ai_level: 3, status: 'finished', winner: 1, reason: '石の数 40-24', history: ['d3', 'c5', 'm1'], settlement: { bet: 300, payout: 900, balance: 5000 }, notes: ['AIがパスしました'], last_move: b.move }) } }),
    });
    const { container } = renderGames();
    await click(myGame('AI Lv3'));
    expect(container.innerHTML).toMatchSnapshot();
    await click(btn('指す'));
    expect(posts()).toEqual([{ url: `${B}/act`, body: { action: 'move', move: 'm1' } }]);
    expect(container.innerHTML).toMatchSnapshot();
    expect(changed).toBe(1);
    await click(btn('ゲーム一覧へ'));
    expect(gets(B)).toBe(1);
    expect(screen.getByText('AIと対戦')).toBeTruthy();
  });

  it.each([
    ['引き分け・返金', { winner: 0, settlement: { bet: 300, payout: 300, balance: 10 } }, '🤝 引き分け', '💰 元金 300 は返金されました'],
    ['AIの勝ち・没収', { winner: 2, settlement: { bet: 300, payout: 0, balance: 10 } }, '🤖 AIの勝ち…', '💸 元金 300 → 0（-300）'],
    ['相手の勝ち', { winner: 2, mode: 'pvp' as const, second: TARO }, '💀 たろう の勝ち', null],
  ])('結果の表示: %s', async (_, over, title, money) => {
    renderGames(info({ mine: [bg({ id: 'f', status: 'finished', reason: '投了', ...over })] }));
    await click(screen.getAllByText(/^vs /)[0].closest('button')!);
    expect(screen.getByText(title)).toBeTruthy();
    if (money) expect(document.body.textContent!.replace(/\s/g, '')).toContain(money.replace(/\s/g, ''));
    else expect(screen.queryByText('元金', { exact: false })).toBe(null);
    expect(screen.queryByText('投了する')).toBe(null);
    expect(changed).toBe(0);
  });

  it('届いた招待を開いて受ける', async () => {
    routes({ [`POST ${B}/inv`]: () => ({ json: { game: bg({ id: 'inv', mode: 'pvp', game: 'chess', first: TARO, second: ME, you: 2, turn: 1, my_turn: false, bet: 500 }) } }) });
    const { container } = renderGames();
    await click(screen.getByText('たろう さんから チェス の申し込み！').closest('button')!);
    expect(container.innerHTML).toMatchSnapshot();
    await click(btn('受ける'));
    expect(posts()).toEqual([{ url: `${B}/inv`, body: { action: 'accept' } }]);
    expect(screen.getByText('たろう さんの番です', { exact: false })).toBeTruthy();
    expect(JSON.parse(document.querySelector('[data-board=chess]')!.getAttribute('data-props')!)).toEqual({ state: { b: 1 }, you: 2, legal: ['d3'], lastMove: null, disabled: true });
  });

  it('届いた招待を断る', async () => {
    routes({ [`POST ${B}/inv`]: () => ({ json: { game: bg({ id: 'inv', status: 'declined' }) } }) });
    renderGames();
    await click(screen.getByText('たろう さんから チェス の申し込み！').closest('button')!);
    await click(btn('断る'));
    expect(posts()[0].body).toEqual({ action: 'decline' });
  });

  it('自分の申し込みは返事を待ちながら2.5秒ごとに取り直し、取り消せる', async () => {
    let n = 0;
    routes({
      [`GET ${B}/wait`]: () => ({ json: { game: bg({ id: 'wait', mode: 'pvp', status: 'invited', first: ME, second: TARO, inviter_id: '1', history: [`${++n}`] }) } }),
      [`POST ${B}/wait`]: () => ({ json: { game: bg({ id: 'wait', mode: 'pvp', status: 'cancelled', first: ME, second: TARO }) } }),
    });
    renderGames();
    await click(myGame('たろう', 0));
    expect(screen.getByText('たろう さんの返事を待っています…')).toBeTruthy();
    await tick(2499);
    expect(gets(`${B}/wait`)).toBe(0);
    await tick(1);
    await tick(2500);
    expect(gets(`${B}/wait`)).toBe(2);
    await click(btn('申し込みを取り消す'));
    expect(posts()[0].body).toEqual({ action: 'cancel' });
    await tick(10_000);
    expect(gets(`${B}/wait`)).toBe(2);
  });

  it('相手の番は取り直し、終わったら一度だけ知らせる', async () => {
    let finished = false;
    routes({ [`GET ${B}/opp`]: () => ({ json: { game: bg({ id: 'opp', mode: 'pvp', game: 'shogi', second: TARO, bet: 1200, ...(finished ? { status: 'finished', winner: 1, my_turn: false } : { my_turn: false }) }) } }) });
    renderGames();
    await click(myGame('たろう', 1));
    expect(screen.getByText('☗ 将棋 対局')).toBeTruthy();
    expect(screen.getByText('💰 賭け金 1,200')).toBeTruthy();
    await tick(2500);
    expect(changed).toBe(0);
    finished = true;
    await tick(2500);
    expect(screen.getByText('🏆 あなたの勝ち！')).toBeTruthy();
    expect(changed).toBe(1);
    await tick(10_000);
    expect(gets(`${B}/opp`)).toBe(2);
  });

  it('自分の番は将棋・チェスなら動かし方を出す。投了は確かめてから送る', async () => {
    routes({ [`POST ${B}/s`]: () => ({ json: { game: bg({ id: 's', game: 'shogi', status: 'finished', winner: 2, reason: '投了' }) } }) });
    renderGames(info({ mine: [bg({ id: 's', game: 'shogi' })] }));
    await click(myGame('AI Lv5'));
    expect(screen.getByText('あなたの番です（駒をタップ → 移動先をタップ）')).toBeTruthy();
    await click(btn('投了する'));
    await click(btn('やめる'));
    expect(posts()).toEqual([]);
    await click(btn('投了する'));
    await click(btn('本当に投了する'));
    expect(posts()).toEqual([{ url: `${B}/s`, body: { action: 'resign' } }]);
    expect(screen.getByText('🤖 AIの勝ち…')).toBeTruthy();
  });

  it('手が通らなかったらエラーを出して最新を取り直す', async () => {
    routes({
      [`POST ${B}/act`]: () => ({ status: 409, json: { error: 'その手は指せません' } }),
      [`GET ${B}/act`]: () => ({ json: { game: bg({ id: 'act', legal: ['e6'], history: ['x'] }) } }),
    });
    renderGames();
    await click(myGame('AI Lv3'));
    await click(btn('指す'));
    expect(toastCalls).toEqual(['error:その手は指せません']);
    expect(JSON.parse(document.querySelector('[data-board=othello]')!.getAttribute('data-props')!)).toMatchObject({ legal: ['e6'], disabled: false });
  });

  it('招待やお知らせから来たときはその対局をすぐ開く', async () => {
    routes({ [`GET ${B}/x1`]: () => ({ json: { game: bg({ id: 'x1', game: 'chess', mode: 'pvp', second: TARO, my_turn: false }) } }) });
    renderGames(info(), { openGameId: 'x1' });
    await flush();
    expect(screen.getByText('♟️ チェス 対局')).toBeTruthy();
    expect(opened).toBe(1);
    cleanup();
    routes({ [`GET ${B}/x2`]: () => ({ status: 404, json: { error: '対局が見つかりません' } }) });
    renderGames(info(), { openGameId: 'x2' });
    await flush();
    expect(toastCalls).toEqual(['error:対局が見つかりません']);
    expect(opened).toBe(2);
    expect(screen.getByText('AIと対戦')).toBeTruthy();
  });
});
