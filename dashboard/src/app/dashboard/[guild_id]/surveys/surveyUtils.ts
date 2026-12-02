// アンケートページで使う型と小さな関数。

export type QuestionType = 'single' | 'multi' | 'text';

export interface Question {
  id: string;
  type: QuestionType;
  title: string;
  description: string;
  required: boolean;
  options?: string[];
}

export interface Survey {
  id?: number;
  title: string;
  description: string;
  questions: Question[];
  is_anonymous: boolean;
  allow_edit: boolean;
  is_open: boolean;
  closes_at: string | null;
  button_label: string;
  channel_id?: string | null;
  message_id?: string | null;
  created_at?: string | null;
  response_count?: number;
}

export interface SurveyResponse {
  id: number;
  user_id: string | null;
  user_name: string;
  answers: Record<string, string | string[]>;
  created_at: string | null;
  updated_at: string | null;
}

export interface DiscordChannel {
  id: string;
  name: string;
  type: number;
  parent_id?: string | null;
}

export const TYPE_LABELS: Record<QuestionType, string> = {
  single: '単一選択',
  multi: '複数選択',
  text: '自由記述',
};

export const newId = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const newQuestion = (type: QuestionType): Question => ({
  id: newId(),
  type,
  title: '',
  description: '',
  required: true,
  options: type === 'text' ? undefined : ['', ''],
});

export const emptySurvey = (): Survey => ({
  title: '',
  description: '',
  questions: [newQuestion('single')],
  is_anonymous: false,
  allow_edit: true,
  is_open: true,
  closes_at: null,
  button_label: '回答する',
});

/** ISO文字列 → datetime-local 入力用の値（ブラウザのローカル時刻） */
export const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const formatDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('ja-JP') : '—');

export const isAccepting = (s: Survey) => s.is_open && (!s.closes_at || new Date(s.closes_at) > new Date());

export const answerText = (val: string | string[] | undefined) =>
  Array.isArray(val) ? val.join('、') : (val ?? '');

export const inputClass = 'w-full bg-[#111827] border border-gray-600 rounded px-3 py-2 text-white focus:outline-none focus:border-teal-500 transition-colors';

export function detailResponsesCount(surveys: Survey[], id: number) {
  return surveys.find(s => s.id === id)?.response_count ?? 0;
}
