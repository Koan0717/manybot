import { describe, expect, it } from 'vitest';
import {
  MAX_SURVEY_OPTIONS,
  MAX_SURVEY_QUESTIONS,
  cleanSurveyQuestions,
  formatSurveyAnswer,
  normalizeSurveyQuestions,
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
