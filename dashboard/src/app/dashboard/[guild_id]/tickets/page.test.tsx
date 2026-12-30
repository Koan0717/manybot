/**
 * チケット設定ページのアンケートチケット機能のテスト。
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, toastCalls } from '@/test/mocks';

vi.mock('react-hot-toast', async () => (await import('@/test/mocks')).hotToast());
vi.mock('@/components/PageHeader', () => ({
  default: ({ title }: any) => <h1>{title}</h1>,
}));
vi.mock('@/components/ChannelSelect', () => ({
  default: ({ label, value, onChange, channels }: any) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">-</option>
      {channels.map((c: any) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  ),
}));
vi.mock('@/components/RoleSelect', () => ({
  default: ({ label, value, onChange, roles }: any) => (
    <select
      aria-label={label}
      multiple
      value={value}
      onChange={(e) => onChange(Array.from(e.target.selectedOptions).map((o) => o.value))}
    >
      {roles.map((r: any) => (
        <option key={r.id} value={r.id}>
          {r.name}
        </option>
      ))}
    </select>
  ),
}));

import TicketsSettingsPage from './page';

const CHANNELS = [
  { id: 'c0', name: '窓口チャンネル', type: 0 },
  { id: 'c5', name: 'アナウンス結果', type: 5 },
  { id: 'c15', name: 'フォーラム結果', type: 15 },
];
const ROLES = [
  { id: '42', name: '@everyone' },
  { id: 'r1', name: '運営ロール' },
  { id: 'r2', name: 'メンバー' },
];
const EXISTING_SURVEY_PANEL = {
  id: 10,
  channel_id: 'c0',
  panel_title: '参加希望アンケート',
  panel_description: '回答お願いします',
  button_label: 'アンケートに回答する',
  button_emoji: '📋',
  mention_role_ids: ['r1'],
  target_role_ids: [],
  staff_role_ids: [],
  ticket_prefix: 'survey',
  panel_type: 'survey_ticket',
  forum_post_title: '',
  forum_post_content: '',
  output_channel_id: 'c5',
  single_response_only: true,
  response_count: 2,
  survey_questions: [
    { id: 'q1', type: 'single', title: '好きな色', description: '', required: true, options: ['赤', '青'] },
    { id: 'q2', type: 'text', title: 'ひとこと', description: '', required: false },
  ],
};
const RESPONSES = [
  {
    id: 101,
    panel_id: 10,
    user_id: '700',
    user_name: 'taro',
    user_display_name: 'たろう',
    answers: { q1: '赤', q2: 'よろしくお願いします' },
    questions_snapshot: [
      { id: 'q1', type: 'single', title: '好きな色' },
      { id: 'q2', type: 'text', title: 'ひとこと' },
    ],
    output_channel_id: 'c5',
    output_message_id: 'm101',
    submitted_at: '2026-05-01T01:02:03.000Z',
  },
  {
    id: 102,
    panel_id: 10,
    user_id: '701',
    user_name: 'hanako',
    user_display_name: 'はなこ',
    answers: { q1: '青' },
    questions_snapshot: [
      { id: 'q1', type: 'single', title: '好きな色' },
      { id: 'q2', type: 'text', title: 'ひとこと' },
    ],
    output_channel_id: null,
    output_message_id: null,
    submitted_at: '2026-05-01T02:00:00.000Z',
  },
];

let calls: ReturnType<typeof mockFetch>;
function setupRoutes(over: Record<string, (body: any) => { status?: number; json: any }> = {}) {
  calls = mockFetch({
    'GET /api/guilds/42/tickets': () => ({ json: [EXISTING_SURVEY_PANEL] }),
    'GET /api/guilds/42/channels': () => ({ json: CHANNELS }),
    'GET /api/guilds/42/roles': () => ({ json: ROLES }),
    'POST /api/guilds/42/tickets': (b) => ({
      json: {
        success: true,
        id: b.panel_id ?? 20,
        updated: Boolean(b.panel_id),
        output_channel_id: b.output_channel_id ?? '',
        survey_questions: b.survey_questions ?? [],
        single_response_only: Boolean(b.single_response_only),
      },
    }),
    'GET /api/guilds/42/tickets/10/responses': () => ({
      json: { panel: EXISTING_SURVEY_PANEL, responses: RESPONSES },
    }),
    'DELETE /api/guilds/42/tickets/10/responses?response_id=101': () => ({
      json: { success: true, deleted_count: 1 },
    }),
    'DELETE /api/guilds/42/tickets/10/responses?all=true': () => ({
      json: { success: true, deleted_count: 1 },
    }),
    ...over,
  });
}

const click = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const change = async (el: Element, value: string) => {
  await act(async () => {
    fireEvent.change(el, { target: { value } });
  });
};

beforeEach(() => {
  toastCalls.length = 0;
  (window as any).confirm = vi.fn(() => true);
  let n = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => 1_700_000_000_000 + n++);
  vi.spyOn(Math, 'random').mockImplementation(() => 0.5);
  setupRoutes();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('カスタムチケット設定ページのアンケートチケット', () => {
  it('既存のアンケートチケットカードに送信先・質問数・回答制限・件数を表示し、接頭辞を隠す', async () => {
    render(<TicketsSettingsPage params={{ guild_id: '42' }} />);
    await screen.findByText('参加希望アンケート');

    expect(screen.getByText('#アナウンス結果')).toBeTruthy();
    expect(screen.getByText('2 問')).toBeTruthy();
    expect(screen.getByText('1人1回のみ')).toBeTruthy();
    expect(screen.getByText('2 件')).toBeTruthy();
    expect(screen.queryByText(/チケットの接頭辞/)).toBeNull();
    expect(screen.getByRole('button', { name: /回答一覧を見る \(2件\)/ })).toBeTruthy();
  });

  it('新規作成でアンケートチケットを選び、質問設定と送信先を検証・保存できる', async () => {
    setupRoutes({ 'GET /api/guilds/42/tickets': () => ({ json: [] }) });
    render(<TicketsSettingsPage params={{ guild_id: '42' }} />);
    await screen.findByText('設定されているチケットパネルはありません。');

    await click(screen.getByRole('button', { name: /パネルを新規作成/ }));
    await change(screen.getByRole('combobox', { name: '設置先チャンネル' }), 'c0');

    // パネル種類をアンケートチケットに切り替え
    const selects = screen.getAllByRole('combobox');
    const typeSelect = selects.find((s) =>
      Array.from((s as HTMLSelectElement).options).some((o) => o.value === 'survey_ticket')
    )!;
    await change(typeSelect, 'survey_ticket');

    // チケットチャンネル接頭辞は非表示になる
    expect(screen.queryByText('チケットチャンネルの接頭辞')).toBeNull();
    expect(screen.getByText('回答投稿時にメンションするロール')).toBeTruthy();

    // 送信先未選択のまま保存するとエラー
    await click(screen.getByRole('button', { name: '設定を保存' }));
    expect(toastCalls).toEqual(['error:送信先チャンネルを選択してください']);

    // 送信先と質問・選択肢を入力し、自由記述質問も追加して保存
    await change(screen.getByRole('combobox', { name: '送信先チャンネル' }), 'c15');
    await change(screen.getByPlaceholderText('質問文'), '参加しますか？');
    await change(screen.getByPlaceholderText('選択肢1'), 'はい');
    await change(screen.getByPlaceholderText('選択肢2'), 'いいえ');
    await click(screen.getByRole('button', { name: /自由記述を追加/ }));
    await change(screen.getAllByPlaceholderText('質問文')[1], '備考');

    // 1人1回のみをON
    const singleOnlyCheckbox = screen.getByText('1人1回のみ回答可能にする').closest('label')!.querySelector('input')!;
    await click(singleOnlyCheckbox);

    await click(screen.getByRole('button', { name: '設定を保存' }));

    const postCall = calls.find((c) => c.method === 'POST' && c.url === '/api/guilds/42/tickets')!;
    expect(postCall.body.panel_type).toBe('survey_ticket');
    expect(postCall.body.output_channel_id).toBe('c15');
    expect(postCall.body.single_response_only).toBe(true);
    expect(postCall.body.survey_questions).toHaveLength(2);
    expect(postCall.body.survey_questions[0].options).toEqual(['はい', 'いいえ']);
    expect(toastCalls.at(-1)).toBe('success:チケットパネル設定を保存しました');
  });

  it('回答一覧モーダルで集計・ログ・CSV・個別削除・全削除ができる', async () => {
    const blobs: Blob[] = [];
    (URL as any).createObjectURL = (b: Blob) => {
      blobs.push(b);
      return 'blob:survey';
    };
    (URL as any).revokeObjectURL = () => {};
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });

    render(<TicketsSettingsPage params={{ guild_id: '42' }} />);
    await screen.findByText('参加希望アンケート');

    await click(screen.getByRole('button', { name: /回答一覧を見る/ }));
    await screen.findByText('選択式質問の集計');
    expect(screen.getByText('たろう')).toBeTruthy();
    expect(screen.getByText('はなこ')).toBeTruthy();
    expect(screen.getAllByText('1票 (50%)')).toHaveLength(2);
    expect(screen.getByRole('link', { name: /Discordで見る/ }).getAttribute('href')).toBe(
      'https://discord.com/channels/42/c5/m101'
    );

    // CSVダウンロード（UTF-8 BOM確認）
    await click(screen.getByRole('button', { name: /CSVダウンロード/ }));
    expect(downloads).toEqual(['survey_ticket_10_responses.csv']);
    const csvText = await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(new TextDecoder('utf-8', { ignoreBOM: true }).decode(fr.result as ArrayBuffer));
      fr.readAsArrayBuffer(blobs[0]);
    });
    expect(csvText.startsWith('\ufeff')).toBe(true);
    expect(csvText).toContain('たろう');
    expect(csvText).toContain('よろしくお願いします');

    // 個別削除
    const deleteButtons = screen.getAllByRole('button', { name: '削除' });
    await click(deleteButtons[1]); // 0番目はパネルカード上の削除ボタン、1番目以降がモーダル内
    expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('response_id=101'))).toBe(true);
    expect(screen.queryByText('たろう')).toBeNull();

    // すべて削除
    await click(screen.getByRole('button', { name: /すべて削除/ }));
    expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('all=true'))).toBe(true);
    expect(screen.getByText('まだ回答がありません。')).toBeTruthy();
  });
});

describe('カスタムチケット設定ページのスタンプチケット項目別価格', () => {
  const STAMP_PANEL = {
    id: 30,
    channel_id: 'c0',
    panel_title: '制作依頼窓口',
    panel_description: '制作の依頼はこちら',
    button_label: '依頼する',
    button_emoji: '🎨',
    mention_role_ids: [],
    target_role_ids: [],
    staff_role_ids: [],
    ticket_prefix: 'stamp',
    panel_type: 'stamp',
    forum_post_title: '',
    forum_post_content: '',
    stamp_payment_enabled: true,
    stamp_first_free_enabled: true,
    stamp_price_mode: 'per_staff',
    stamp_default_price: 500,
    stamp_staff_prices: {},
    stamp_price_items: [
      { id: 'stamp', name: 'スタンプ', price: 500, first_free_eligible: true },
      { id: 'poster', name: 'ポスター', price: 1000, first_free_eligible: false },
    ],
    stamp_staff_item_prices: {
      u1: { poster: 1500 },
    },
  };

  it('カード上に項目数・モード・初回無料・価格プレビューを表示する', async () => {
    setupRoutes({
      'GET /api/guilds/42/tickets': () => ({ json: [STAMP_PANEL] }),
      'GET /api/guilds/42/member-list': () => ({
        json: {
          currency_name: 'コイン',
          members: [{ id: 'u1', display_name: '絵師A', username: 'artist_a', roles: [{ id: 'r_staff' }] }],
        },
      }),
      'GET /api/guilds/42/settings': () => ({
        json: { CURRENCY_NAME: 'コイン', EMBLEM_MASTER_ROLE_IDS: ['r_staff'] },
      }),
    });

    render(<TicketsSettingsPage params={{ guild_id: '42' }} />);
    await screen.findByText('制作依頼窓口');

    expect(screen.getByText('ON・項目別 2件（担当者別上書き可）・初回無料あり')).toBeTruthy();
    expect(screen.getByText('スタンプ: 500コイン / ポスター: 1,000コイン(初回対象外)')).toBeTruthy();
  });

  it('新規作成でプリセット・自由追加・初回無料対象外・担当者×項目個別料金・空名検証ができる', async () => {
    setupRoutes({
      'GET /api/guilds/42/tickets': () => ({ json: [] }),
      'GET /api/guilds/42/member-list': () => ({
        json: {
          currency_name: 'コイン',
          members: [
            { id: '101', display_name: '絵師A', username: 'artist_a', roles: [{ id: 'r_staff' }] },
            { id: '102', display_name: '絵師B', username: 'artist_b', roles: [] },
          ],
        },
      }),
      'GET /api/guilds/42/settings': () => ({
        json: { CURRENCY_NAME: 'コイン', EMBLEM_MASTER_ROLE_IDS: ['r_staff'] },
      }),
      'POST /api/guilds/42/tickets': (b) => ({
        json: {
          success: true,
          id: b.panel_id ?? 40,
          updated: Boolean(b.panel_id),
          stamp_payment_enabled: b.stamp_payment_enabled,
          stamp_first_free_enabled: b.stamp_first_free_enabled,
          stamp_price_mode: b.stamp_price_mode,
          stamp_default_price: b.stamp_default_price,
          stamp_staff_prices: b.stamp_staff_prices,
          stamp_price_items: b.stamp_price_items,
          stamp_staff_item_prices: b.stamp_staff_item_prices,
        },
      }),
    });

    render(<TicketsSettingsPage params={{ guild_id: '42' }} />);
    await screen.findByText('設定されているチケットパネルはありません。');

    await click(screen.getByRole('button', { name: /パネルを新規作成/ }));
    await change(screen.getByRole('combobox', { name: '設置先チャンネル' }), 'c0');

    const typeSelect = screen.getAllByRole('combobox').find((s) =>
      Array.from((s as HTMLSelectElement).options).some((o) => o.value === 'stamp')
    )!;
    await change(typeSelect, 'stamp');

    // 支払い ON & 初回無料 ON
    const switches = screen.getAllByRole('switch');
    await click(switches[0]);
    const switchesAfter = screen.getAllByRole('switch');
    await click(switchesAfter[1]);

    // プリセット「ポスター」追加 + 自由項目追加
    await click(screen.getByRole('button', { name: 'ポスター' }));
    await click(screen.getByRole('button', { name: '項目を追加' }));

    // 空名で保存するとエラー
    await click(screen.getByRole('button', { name: '設定を保存' }));
    expect(toastCalls.at(-1)).toBe('error:項目2 の名前を入力してください');

    // 項目2の名前・料金を入力し、ポスターを初回無料対象外にする
    await change(screen.getByLabelText('項目2の名前'), 'ロゴ');
    await change(screen.getByLabelText('項目2の基本料金'), '1500');
    const freeCheckboxes = screen.getAllByRole('checkbox', { name: '初回無料の対象にする' });
    await click(freeCheckboxes[0]);
    expect(screen.getByText('初回無料対象外')).toBeTruthy();

    // 担当者ごとに設定へ切り替え、絵師Aと追加した絵師Bの個別金額を入力
    await click(screen.getByRole('button', { name: '担当者ごとに設定' }));
    await change(screen.getByLabelText('絵師Aのポスター料金'), '2000');
    await change(screen.getByLabelText('追加する担当者'), '102');
    await click(screen.getByRole('button', { name: '追加' }));
    await change(screen.getByLabelText('絵師Bのロゴ料金'), '0');

    await click(screen.getByRole('button', { name: '設定を保存' }));

    const postCall = calls.find((c) => c.method === 'POST' && c.url === '/api/guilds/42/tickets')!;
    expect(postCall.body.panel_type).toBe('stamp');
    expect(postCall.body.stamp_payment_enabled).toBe(true);
    expect(postCall.body.stamp_first_free_enabled).toBe(true);
    expect(postCall.body.stamp_price_mode).toBe('per_staff');
    expect(postCall.body.stamp_price_items).toHaveLength(2);
    expect(postCall.body.stamp_price_items[0]).toMatchObject({
      name: 'ポスター',
      price: 1000,
      first_free_eligible: false,
    });
    expect(postCall.body.stamp_price_items[1]).toMatchObject({
      name: 'ロゴ',
      price: 1500,
      first_free_eligible: true,
    });
    const posterId = postCall.body.stamp_price_items[0].id;
    const logoId = postCall.body.stamp_price_items[1].id;
    expect(postCall.body.stamp_staff_item_prices).toEqual({
      '101': { [posterId]: 2000 },
      '102': { [logoId]: 0 },
    });
    expect(toastCalls.at(-1)).toBe('success:チケットパネル設定を保存しました');
  });
});
