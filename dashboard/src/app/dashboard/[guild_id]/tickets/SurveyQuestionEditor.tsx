'use client';

import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import {
  MAX_SURVEY_OPTIONS,
  MAX_SURVEY_QUESTIONS,
  SURVEY_QUESTION_TYPE_LABELS,
  newSurveyQuestion,
  type SurveyQuestionType,
  type SurveyTicketQuestion,
} from '@/lib/tickets';

interface SurveyQuestionEditorProps {
  questions: SurveyTicketQuestion[];
  onChange: (questions: SurveyTicketQuestion[]) => void;
}

export default function SurveyQuestionEditor({ questions, onChange }: SurveyQuestionEditorProps) {
  const updateQuestion = (index: number, patch: Partial<SurveyTicketQuestion>) => {
    const next = [...questions];
    next[index] = { ...next[index], ...patch };
    onChange(next);
  };

  const moveQuestion = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= questions.length) return;
    const next = [...questions];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const removeQuestion = (index: number) => {
    onChange(questions.filter((_, i) => i !== index));
  };

  const addQuestion = (type: SurveyQuestionType) => {
    if (questions.length >= MAX_SURVEY_QUESTIONS) return;
    onChange([...questions, newSurveyQuestion(type)]);
  };

  const changeType = (index: number, type: SurveyQuestionType) => {
    const q = questions[index];
    updateQuestion(index, {
      type,
      options: type === 'text' ? undefined : q.options?.length ? q.options : ['', ''],
    });
  };

  return (
    <div className="space-y-4 border border-zinc-700/80 bg-zinc-950/40 rounded-lg p-4">
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
        <p className="text-sm font-bold text-white font-tech">
          質問と選択肢の設定（{questions.length} / {MAX_SURVEY_QUESTIONS}） <span className="text-red-500">*</span>
        </p>
      </div>

      {questions.length === 0 && (
        <p className="text-xs text-zinc-400 font-tech">
          下のボタンから質問を1つ以上追加してください。
        </p>
      )}

      <div className="space-y-3">
        {questions.map((q, index) => (
          <div key={q.id} className="bg-zinc-900 border border-zinc-700 rounded-lg p-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-sky-400 font-bold text-sm font-tech">Q{index + 1}</span>
              <select
                value={q.type}
                onChange={(e) => changeType(index, e.target.value as SurveyQuestionType)}
                className="bg-zinc-800 border border-zinc-700 rounded px-2.5 py-1 text-white text-xs focus:outline-none focus:border-red-500 font-tech"
              >
                {(Object.keys(SURVEY_QUESTION_TYPE_LABELS) as SurveyQuestionType[]).map((t) => (
                  <option key={t} value={t}>
                    {SURVEY_QUESTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer font-tech">
                <input
                  type="checkbox"
                  checked={q.required}
                  onChange={(e) => updateQuestion(index, { required: e.target.checked })}
                />
                必須
              </label>

              <div className="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => moveQuestion(index, -1)}
                  disabled={index === 0}
                  className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                  title="上へ"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => moveQuestion(index, 1)}
                  disabled={index === questions.length - 1}
                  className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                  title="下へ"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => removeQuestion(index)}
                  className="p-1 text-zinc-500 hover:text-red-400"
                  title="削除"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <input
              type="text"
              maxLength={200}
              value={q.title}
              placeholder="質問文"
              onChange={(e) => updateQuestion(index, { title: e.target.value })}
              className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-red-500 font-tech"
            />

            <input
              type="text"
              maxLength={500}
              value={q.description}
              placeholder="補足説明（任意）"
              onChange={(e) => updateQuestion(index, { description: e.target.value })}
              className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-red-500 font-tech"
            />

            {q.type !== 'text' && (
              <div className="space-y-2 pl-2.5 border-l-2 border-sky-500/40">
                {(q.options || []).map((opt, oi) => (
                  <div key={oi} className="flex gap-2 items-center">
                    <span className="text-zinc-500 text-xs w-4 text-center">
                      {q.type === 'single' ? '○' : '□'}
                    </span>
                    <input
                      type="text"
                      maxLength={100}
                      value={opt}
                      placeholder={`選択肢${oi + 1}`}
                      onChange={(e) => {
                        const options = [...(q.options || [])];
                        options[oi] = e.target.value;
                        updateQuestion(index, { options });
                      }}
                      className="flex-1 bg-zinc-800 border border-zinc-700 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-red-500 font-tech"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateQuestion(index, {
                          options: (q.options || []).filter((_, i) => i !== oi),
                        })
                      }
                      className="p-1 text-zinc-500 hover:text-red-400"
                      title="選択肢を削除"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}

                {(q.options?.length ?? 0) < MAX_SURVEY_OPTIONS && (
                  <button
                    type="button"
                    onClick={() =>
                      updateQuestion(index, { options: [...(q.options || []), ''] })
                    }
                    className="flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 font-tech"
                  >
                    <Plus className="w-3.5 h-3.5" /> 選択肢を追加
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {questions.length < MAX_SURVEY_QUESTIONS && (
        <div className="flex flex-wrap gap-2 pt-1">
          {(Object.keys(SURVEY_QUESTION_TYPE_LABELS) as SurveyQuestionType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => addQuestion(t)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-bold rounded transition-colors font-tech"
            >
              <Plus className="w-3.5 h-3.5 text-sky-400" /> {SURVEY_QUESTION_TYPE_LABELS[t]}を追加
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
