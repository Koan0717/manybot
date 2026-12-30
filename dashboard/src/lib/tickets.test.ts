import { describe, expect, it } from 'vitest';
import {
  MAX_STAMP_PRICE_ITEMS,
  MAX_SURVEY_OPTIONS,
  MAX_SURVEY_QUESTIONS,
  cleanStampPriceItems,
  cleanSurveyQuestions,
  formatSurveyAnswer,
  normalizeStampPrice,
  normalizeStampPriceItems,
  normalizeStampPriceMode,
  normalizeStampStaffItemPrices,
  normalizeStampStaffPrices,
  normalizeSurveyQuestions,
  resolveEffectiveStampItemPrice,
  resolveEffectiveStampPrice,
  resolveStampItemPrice,
  resolveStampPrice,
} from './tickets';

describe('tickets survey helpers', () => {
  it('cleanSurveyQuestions は有効な single / multi / text を整形し、重複選択肢とIDを防ぐ', () => {
    const { questions, error } = cleanSurveyQuestions([
      {
        id: 'q1',
        type: 'single',
        title: '  好きな色  ',
        description: '  補足  ',
        required: true,
        options: [' 赤 ', '青', '赤', '', '  '],
      },
      {
        id: 'q1',
        type: 'multi',
        title: '参加曜日',
        description: '',
        required: false,
        options: ['土', '日'],
      },
      {
        id: 'bad id!',
        type: 'text',
        title: '自由記述',
        description: '',
        required: false,
        options: ['ignored'],
      },
    ]);

    expect(error).toBeUndefined();
    expect(questions).toHaveLength(3);
    expect(questions[0]).toEqual({
      id: 'q1',
      type: 'single',
      title: '好きな色',
      description: '補足',
      required: true,
      options: ['赤', '青'],
    });
    expect(questions[1].id).toBe('q1_1');
    expect(questions[1].required).toBe(false);
    expect(questions[2].type).toBe('text');
    expect(questions[2].options).toBeUndefined();
    expect(questions[2].id).toMatch(/^[A-Za-z0-9_-]{1,40}$/);
  });

  it('質問文が空・選択式の選択肢が2件未満のときエラーを返す', () => {
    const emptyTitle = cleanSurveyQuestions([
      { id: 'q1', type: 'text', title: '   ', description: '', required: true },
    ]);
    expect(emptyTitle.error).toBe('Q1 の質問文を入力してください');

    const fewOptions = cleanSurveyQuestions([
      { id: 'q1', type: 'single', title: '色', description: '', required: true, options: ['赤', '赤', ''] },
    ]);
    expect(fewOptions.error).toBe('Q1 の選択肢を2つ以上入力してください');
  });

  it('質問数25問・選択肢25個の上限を適用する', () => {
    const raw = Array.from({ length: 30 }, (_, i) => ({
      id: `q${i}`,
      type: 'multi',
      title: `質問${i + 1}`,
      description: '',
      required: true,
      options: Array.from({ length: 30 }, (_, j) => `選択肢${j + 1}`),
    }));
    const { questions, error } = cleanSurveyQuestions(raw);
    expect(error).toBeUndefined();
    expect(questions).toHaveLength(MAX_SURVEY_QUESTIONS);
    expect(questions[0].options).toHaveLength(MAX_SURVEY_OPTIONS);
  });

  it('normalizeSurveyQuestions は JSON 文字列と配列の両方を正規化する', () => {
    const jsonStr = JSON.stringify([
      { id: 'q1', type: 'single', title: '質問A', options: ['はい', 'いいえ'] },
      { id: 'invalid', type: 'unknown', title: '無視' },
    ]);
    expect(normalizeSurveyQuestions(jsonStr)).toEqual([
      {
        id: 'q1',
        type: 'single',
        title: '質問A',
        description: '',
        required: true,
        options: ['はい', 'いいえ'],
      },
    ]);
    expect(normalizeSurveyQuestions('not json')).toEqual([]);
  });

  it('formatSurveyAnswer は配列と文字列を正しく整形する', () => {
    expect(formatSurveyAnswer(['土', '日'])).toBe('土、日');
    expect(formatSurveyAnswer('回答テキスト')).toBe('回答テキスト');
    expect(formatSurveyAnswer(undefined)).toBe('');
  });
});

describe('stamp ticket pricing helpers', () => {
  it('normalizeStampPriceMode は per_staff のみ維持し、それ以外は uniform にする', () => {
    expect(normalizeStampPriceMode('per_staff')).toBe('per_staff');
    expect(normalizeStampPriceMode('uniform')).toBe('uniform');
    expect(normalizeStampPriceMode('invalid')).toBe('uniform');
  });

  it('normalizeStampPrice は負数・非数を0、小数を切り捨てにする', () => {
    expect(normalizeStampPrice(500)).toBe(500);
    expect(normalizeStampPrice('1200.9')).toBe(1200);
    expect(normalizeStampPrice(-100)).toBe(0);
    expect(normalizeStampPrice('abc')).toBe(0);
  });

  it('normalizeStampStaffPrices は不正キーと負数を除外する', () => {
    expect(
      normalizeStampStaffPrices(
        JSON.stringify({
          '123456789012345678': 800,
          '234567890123456789': -50,
          'not-a-id': 300,
        })
      )
    ).toEqual({
      '123456789012345678': 800,
    });
  });

  it('resolveStampPrice はモードに応じて個別料金または統一料金を返す', () => {
    const overrides = { '111': 1200, '222': 0 };
    expect(resolveStampPrice('uniform', 500, overrides, '111')).toBe(500);
    expect(resolveStampPrice('per_staff', 500, overrides, '111')).toBe(1200);
    expect(resolveStampPrice('per_staff', 500, overrides, '222')).toBe(0);
    expect(resolveStampPrice('per_staff', 500, overrides, '333')).toBe(500);
  });

  it('resolveEffectiveStampPrice は初回無料ON/OFF・初回/2回目・通常0円・per_staff を判定する', () => {
    const overrides = { '111': 1200, '222': 0 };
    expect(resolveEffectiveStampPrice('uniform', 500, overrides, '111', true, true)).toEqual({
      effectivePrice: 0,
      basePrice: 500,
      firstFreeApplied: true,
    });
    expect(resolveEffectiveStampPrice('uniform', 500, overrides, '111', true, false)).toEqual({
      effectivePrice: 500,
      basePrice: 500,
      firstFreeApplied: false,
    });
    expect(resolveEffectiveStampPrice('uniform', 500, overrides, '111', false, true)).toEqual({
      effectivePrice: 500,
      basePrice: 500,
      firstFreeApplied: false,
    });
    expect(resolveEffectiveStampPrice('per_staff', 500, overrides, '111', true, true)).toEqual({
      effectivePrice: 0,
      basePrice: 1200,
      firstFreeApplied: true,
    });
    expect(resolveEffectiveStampPrice('per_staff', 500, overrides, '222', true, true)).toEqual({
      effectivePrice: 0,
      basePrice: 0,
      firstFreeApplied: false,
    });
  });

  it('normalizeStampPriceItems / cleanStampPriceItems は正常値・デフォルト値・エラー・上限を処理する', () => {
    const normalized = normalizeStampPriceItems(
      JSON.stringify([
        { id: 'poster', name: ' ポスター ', price: '1000.9' },
        { id: 'bad id!', name: 'ヘッダー', price: -50, first_free_eligible: false },
        { id: 'empty', name: '   ', price: 300 },
        { id: 'poster', name: 'アイコン', price: 500 },
      ])
    );
    expect(normalized).toEqual([
      { id: 'poster', name: 'ポスター', price: 1000, first_free_eligible: true },
      { id: 'item_2', name: 'ヘッダー', price: 0, first_free_eligible: false },
      { id: 'poster_1', name: 'アイコン', price: 500, first_free_eligible: true },
    ]);

    expect(cleanStampPriceItems([{ id: 'a', name: '   ', price: 100 }]).error).toBe(
      '項目1 の名前を入力してください'
    );
    expect(
      cleanStampPriceItems([
        { id: 'a', name: 'ポスター', price: 1000 },
        { id: 'b', name: 'ポスター', price: 1200 },
      ]).error
    ).toBe('項目名「ポスター」が重複しています');

    const many = Array.from({ length: 30 }, (_, i) => ({
      id: `item_${i}`,
      name: `項目${i + 1}`,
      price: i * 100,
      first_free_eligible: true,
    }));
    const cleaned = cleanStampPriceItems(many);
    expect(cleaned.error).toBeUndefined();
    expect(cleaned.items).toHaveLength(MAX_STAMP_PRICE_ITEMS);
  });

  it('normalizeStampStaffItemPrices は不正キー・負数・許可外項目IDを除外し 0 円を保持する', () => {
    const allowed = new Set(['poster', 'header']);
    const result = normalizeStampStaffItemPrices(
      JSON.stringify({
        '111': { poster: 1500, header: 0, removed_item: 999, 'bad id!': 200 },
        '222': { poster: -10, header: '' },
        not_a_user: { poster: 500 },
      }),
      allowed
    );
    expect(result).toEqual({
      '111': { poster: 1500, header: 0 },
    });
  });

  it('resolveStampItemPrice / resolveEffectiveStampItemPrice は項目別・担当者×項目別・初回無料対象外・フォールバックを判定する', () => {
    const items = [
      { id: 'stamp', name: 'スタンプ', price: 500, first_free_eligible: true },
      { id: 'poster', name: 'ポスター', price: 1000, first_free_eligible: false },
    ];
    const staffItemPrices = {
      '111': { stamp: 700, poster: 0 },
    };
    const legacyOverrides = { '111': 1200 };

    // uniform モードでは項目基本料金
    expect(resolveStampItemPrice('uniform', 300, legacyOverrides, items, staffItemPrices, '111', 'poster')).toBe(1000);
    // per_staff モードでは個別上書き（0円含む）、未設定は項目基本料金
    expect(resolveStampItemPrice('per_staff', 300, legacyOverrides, items, staffItemPrices, '111', 'stamp')).toBe(700);
    expect(resolveStampItemPrice('per_staff', 300, legacyOverrides, items, staffItemPrices, '111', 'poster')).toBe(0);
    expect(resolveStampItemPrice('per_staff', 300, legacyOverrides, items, staffItemPrices, '222', 'poster')).toBe(1000);
    // itemId 未指定時は従来ロジックへフォールバック
    expect(resolveStampItemPrice('per_staff', 300, legacyOverrides, items, staffItemPrices, '111', undefined)).toBe(1200);

    // 初回無料判定
    expect(
      resolveEffectiveStampItemPrice('per_staff', 300, legacyOverrides, items, staffItemPrices, '111', true, true, 'stamp')
    ).toEqual({ effectivePrice: 0, basePrice: 700, firstFreeApplied: true });
    expect(
      resolveEffectiveStampItemPrice('uniform', 300, legacyOverrides, items, staffItemPrices, '111', true, true, 'poster')
    ).toEqual({ effectivePrice: 1000, basePrice: 1000, firstFreeApplied: false });
    expect(
      resolveEffectiveStampItemPrice('per_staff', 300, legacyOverrides, items, staffItemPrices, '111', true, true, 'poster')
    ).toEqual({ effectivePrice: 0, basePrice: 0, firstFreeApplied: false });
    expect(
      resolveEffectiveStampItemPrice('per_staff', 300, legacyOverrides, items, staffItemPrices, '111', true, true, null)
    ).toEqual({ effectivePrice: 0, basePrice: 1200, firstFreeApplied: true });
  });
});
