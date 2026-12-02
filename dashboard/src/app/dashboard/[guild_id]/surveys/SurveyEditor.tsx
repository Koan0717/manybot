import type { Dispatch, SetStateAction } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import Toggle from './Toggle';
import {
  TYPE_LABELS, detailResponsesCount, inputClass, newQuestion, toLocalInput, type Question, type QuestionType, type Survey,
} from './surveyUtils';

/** アンケートの作成・編集（基本設定と質問の並べ替え・選択肢の編集）。 */
export default function SurveyEditor({ draft, setDraft, surveys }: {
  draft: Survey;
  setDraft: Dispatch<SetStateAction<Survey>>;
  surveys: Survey[];
}) {
  const updateQuestion = (index: number, patch: Partial<Question>) =>
    setDraft(prev => {
      const questions = [...prev.questions];
      questions[index] = { ...questions[index], ...patch };
      return { ...prev, questions };
    });
  const moveQuestion = (index: number, dir: -1 | 1) =>
    setDraft(prev => {
      const questions = [...prev.questions];
      const target = index + dir;
      if (target < 0 || target >= questions.length) return prev;
      [questions[index], questions[target]] = [questions[target], questions[index]];
      return { ...prev, questions };
    });
  const removeQuestion = (index: number) =>
    setDraft(prev => ({ ...prev, questions: prev.questions.filter((_, i) => i !== index) }));
  const addQuestion = (type: QuestionType) =>
    setDraft(prev => ({ ...prev, questions: [...prev.questions, newQuestion(type)] }));
  const changeType = (index: number, type: QuestionType) => {
    const q = draft.questions[index];
    updateQuestion(index, { type, options: type === 'text' ? undefined : (q.options?.length ? q.options : ['', '']) });
  };


  return (
    <div className="space-y-6">
      <div className="bg-gray-800/50 border border-teal-500/20 p-6 rounded-xl space-y-5">
        <h2 className="text-xl font-semibold text-teal-300 border-b border-teal-500/20 pb-3">基本設定</h2>
        <div className="space-y-1">
          <label className="text-sm font-medium text-gray-400">タイトル</label>
          <input type="text" maxLength={200} value={draft.title} placeholder="例: 次のイベントについてのアンケート"
            onChange={(e) => setDraft(p => ({ ...p, title: e.target.value }))} className={inputClass} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium text-gray-400">説明（パネルに表示されます）</label>
          <textarea rows={3} maxLength={2000} value={draft.description} placeholder="例: ご意見をお聞かせください。所要時間は1分ほどです。"
            onChange={(e) => setDraft(p => ({ ...p, description: e.target.value }))} className={inputClass} />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1">
            <label className="text-sm font-medium text-gray-400">ボタンの文字</label>
            <input type="text" maxLength={80} value={draft.button_label}
              onChange={(e) => setDraft(p => ({ ...p, button_label: e.target.value }))} className={inputClass} />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-gray-400">締切（任意）</label>
            <div className="flex gap-2">
              <input type="datetime-local" value={toLocalInput(draft.closes_at)}
                onChange={(e) => setDraft(p => ({ ...p, closes_at: e.target.value ? new Date(e.target.value).toISOString() : null }))}
                className={inputClass} />
              {draft.closes_at && (
                <button type="button" onClick={() => setDraft(p => ({ ...p, closes_at: null }))} className="px-2 text-gray-400 hover:text-white" title="締切をなくす">
                  <X size={18} />
                </button>
              )}
            </div>
          </div>
        </div>
        {[
          { key: 'is_open' as const, title: '回答を受け付ける', desc: 'OFFにすると回答ボタンが押せなくなります（投稿済みのパネルにも反映されます）。' },
          { key: 'is_anonymous' as const, title: '匿名アンケート', desc: 'ONにすると、ダッシュボードの結果でも回答者が誰かは表示されません（1人1回の判定にのみ使います）。' },
          { key: 'allow_edit' as const, title: '回答の修正を許可する', desc: 'ONにすると、回答済みの人がもう一度ボタンを押して回答を修正できます。OFFなら1人1回のみです。' },
        ].map(opt => (
          <div key={opt.key} className="flex items-center justify-between bg-gray-900/40 border border-gray-700/60 rounded-lg p-4">
            <div className="pr-4">
              <h3 className="text-sm font-semibold text-gray-200">{opt.title}</h3>
              <p className="text-xs text-gray-400 mt-1">{opt.desc}</p>
            </div>
            <Toggle checked={draft[opt.key]} onChange={(v) => setDraft(p => ({ ...p, [opt.key]: v }))} />
          </div>
        ))}
      </div>

      <div className="bg-gray-800/50 border border-cyan-500/20 p-6 rounded-xl space-y-4">
        <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3">
          <h2 className="text-xl font-semibold text-cyan-300">質問（{draft.questions.length} / 25）</h2>
        </div>
        {draft.id && (detailResponsesCount(surveys, draft.id) > 0) && (
          <p className="text-xs text-yellow-400">※ すでに回答があります。選択肢の文字を変えると、変更前の選択肢への回答は集計に含まれなくなります。</p>
        )}

        {draft.questions.map((q, index) => (
          <div key={q.id} className="bg-gray-900/50 border border-gray-700/60 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-cyan-300 font-bold">Q{index + 1}</span>
              <select value={q.type} onChange={(e) => changeType(index, e.target.value as QuestionType)}
                className="bg-[#111827] border border-gray-600 rounded px-3 py-1.5 text-white text-sm focus:outline-none focus:border-cyan-500">
                {(Object.keys(TYPE_LABELS) as QuestionType[]).map(t => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
              </select>
              <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
                <input type="checkbox" checked={q.required} onChange={(e) => updateQuestion(index, { required: e.target.checked })} />
                必須
              </label>
              <div className="ml-auto flex gap-1">
                <button type="button" onClick={() => moveQuestion(index, -1)} disabled={index === 0} className="p-1.5 text-gray-400 hover:text-white disabled:opacity-30" title="上へ"><ArrowUp size={16} /></button>
                <button type="button" onClick={() => moveQuestion(index, 1)} disabled={index === draft.questions.length - 1} className="p-1.5 text-gray-400 hover:text-white disabled:opacity-30" title="下へ"><ArrowDown size={16} /></button>
                <button type="button" onClick={() => removeQuestion(index)} className="p-1.5 text-gray-500 hover:text-red-400" title="削除"><Trash2 size={16} /></button>
              </div>
            </div>
            <input type="text" maxLength={200} value={q.title} placeholder="質問文"
              onChange={(e) => updateQuestion(index, { title: e.target.value })} className={inputClass} />
            <input type="text" maxLength={500} value={q.description} placeholder="補足説明（任意）"
              onChange={(e) => updateQuestion(index, { description: e.target.value })} className={`${inputClass} text-sm`} />
            {q.type !== 'text' && (
              <div className="space-y-2 pl-2 border-l-2 border-cyan-500/30">
                {(q.options || []).map((opt, oi) => (
                  <div key={oi} className="flex gap-2 items-center">
                    <span className="text-gray-500 text-sm w-5">{q.type === 'single' ? '○' : '□'}</span>
                    <input type="text" maxLength={100} value={opt} placeholder={`選択肢${oi + 1}`}
                      onChange={(e) => {
                        const options = [...(q.options || [])];
                        options[oi] = e.target.value;
                        updateQuestion(index, { options });
                      }}
                      className={`${inputClass} text-sm py-1.5`} />
                    <button type="button" onClick={() => updateQuestion(index, { options: (q.options || []).filter((_, i) => i !== oi) })}
                      className="p-1 text-gray-500 hover:text-red-400" title="選択肢を削除"><X size={16} /></button>
                  </div>
                ))}
                {(q.options?.length ?? 0) < 25 && (
                  <button type="button" onClick={() => updateQuestion(index, { options: [...(q.options || []), ''] })}
                    className="flex items-center gap-1 text-sm text-cyan-400 hover:text-cyan-300">
                    <Plus size={14} /> 選択肢を追加
                  </button>
                )}
              </div>
            )}
          </div>
        ))}

        {draft.questions.length < 25 && (
          <div className="flex flex-wrap gap-3">
            {(Object.keys(TYPE_LABELS) as QuestionType[]).map(t => (
              <button key={t} type="button" onClick={() => addQuestion(t)}
                className="flex items-center gap-2 px-4 py-2 bg-cyan-700 hover:bg-cyan-600 text-white text-sm font-bold rounded-lg">
                <Plus size={16} /> {TYPE_LABELS[t]}を追加
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
