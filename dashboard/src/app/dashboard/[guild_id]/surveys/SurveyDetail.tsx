import { BarChart3, Download, Lock, Pencil, Send, Trash2, Unlock } from 'lucide-react';
import ChannelSelect from '@/components/ChannelSelect';
import { TYPE_LABELS, answerText, formatDate, isAccepting, type DiscordChannel, type Survey, type SurveyResponse } from './surveyUtils';

/** アンケートの結果（集計・回答一覧・CSV）と、Discord への投稿・受付の切り替え・削除。 */
export default function SurveyDetail({ detail, postableChannels, postChannel, setPostChannel, posting, postToDiscord, toggleOpen, openEditor, downloadCsv, clearResponses, handleDelete }: {
  detail: { survey: Survey; responses: SurveyResponse[] };
  postableChannels: DiscordChannel[];
  postChannel: string;
  setPostChannel: (id: string) => void;
  posting: boolean;
  postToDiscord: (action: 'post_panel' | 'post_results') => void;
  toggleOpen: (s: Survey) => void;
  openEditor: (survey?: Survey) => void;
  downloadCsv: () => void;
  clearResponses: () => void;
  handleDelete: (s: Survey) => void;
}) {
  return (
    <div className="space-y-6">
      <div className="bg-gray-800/50 border border-teal-500/20 p-6 rounded-xl space-y-3">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-white">{detail.survey.title}</h2>
            {detail.survey.description && <p className="text-gray-400 text-sm mt-1 whitespace-pre-wrap">{detail.survey.description}</p>}
            <p className="text-sm text-gray-400 mt-2">
              回答 <span className="text-teal-300 font-bold text-lg">{detail.responses.length}</span>件
              ・ {isAccepting(detail.survey) ? '受付中' : '受付終了'}
              {detail.survey.closes_at && <> ・ 締切 {formatDate(detail.survey.closes_at)}</>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 flex-shrink-0">
            <button onClick={() => toggleOpen(detail.survey)} className="flex items-center gap-1 px-3 py-2 bg-gray-700 hover:bg-gray-600 text-white text-sm rounded-lg">
              {detail.survey.is_open ? <><Lock size={16} /> 受付を終了</> : <><Unlock size={16} /> 受付を再開</>}
            </button>
            <button onClick={() => openEditor(detail.survey)} className="flex items-center gap-1 px-3 py-2 bg-gray-700 hover:bg-gray-600 text-white text-sm rounded-lg">
              <Pencil size={16} /> 編集
            </button>
          </div>
        </div>
      </div>

      <div className="bg-gray-800/50 border border-blue-500/20 p-6 rounded-xl space-y-4">
        <h2 className="text-xl font-semibold text-blue-300 flex items-center gap-2"><Send size={20} /> Discordに投稿</h2>
        <ChannelSelect
          label="送信先チャンネル"
          placeholder="チャンネルを選択..."
          channels={postableChannels}
          value={postChannel}
          onChange={(id: any) => setPostChannel(id)}
        />
        <div className="flex flex-wrap gap-3">
          <button onClick={() => postToDiscord('post_panel')} disabled={posting}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold rounded-lg disabled:opacity-50">
            <Send size={16} /> 回答パネルを投稿
          </button>
          <button onClick={() => postToDiscord('post_results')} disabled={posting}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold rounded-lg disabled:opacity-50">
            <BarChart3 size={16} /> 集計結果を投稿
          </button>
        </div>
        <p className="text-xs text-gray-500">
          回答パネルの「{detail.survey.button_label}」ボタンを押すと、本人にだけ見えるメッセージで1問ずつ回答できます。
          集計結果の投稿では選択式の質問の集計が表示されます（自由記述の内容は投稿されません）。
        </p>
      </div>

      <div className="bg-gray-800/50 border border-cyan-500/20 p-6 rounded-xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-500/20 pb-3">
          <h2 className="text-xl font-semibold text-cyan-300 flex items-center gap-2"><BarChart3 size={20} /> 集計</h2>
          <div className="flex gap-2">
            <button onClick={downloadCsv} disabled={detail.responses.length === 0}
              className="flex items-center gap-1 px-3 py-2 bg-gray-700 hover:bg-gray-600 text-white text-sm rounded-lg disabled:opacity-40">
              <Download size={16} /> CSVダウンロード
            </button>
            <button onClick={clearResponses} disabled={detail.responses.length === 0}
              className="flex items-center gap-1 px-3 py-2 text-red-400 hover:bg-red-400/10 border border-red-500/30 text-sm rounded-lg disabled:opacity-40">
              <Trash2 size={16} /> 回答をリセット
            </button>
          </div>
        </div>

        {detail.survey.questions.map((q, qi) => {
          const total = detail.responses.length;
          return (
            <div key={q.id} className="space-y-2">
              <h3 className="font-semibold text-white">
                Q{qi + 1}. {q.title}
                <span className="ml-2 text-xs text-gray-500">{TYPE_LABELS[q.type]}</span>
              </h3>
              {q.type !== 'text' ? (
                <div className="space-y-1.5">
                  {(q.options || []).map(opt => {
                    const count = detail.responses.filter(r => {
                      const v = r.answers[q.id];
                      return Array.isArray(v) ? v.includes(opt) : v === opt;
                    }).length;
                    const pct = total ? (count / total) * 100 : 0;
                    return (
                      <div key={opt} className="flex items-center gap-3 text-sm">
                        <span className="w-40 md:w-56 truncate text-gray-300" title={opt}>{opt}</span>
                        <div className="flex-1 h-5 bg-gray-900 rounded overflow-hidden">
                          <div className="h-full bg-gradient-to-r from-teal-500 to-cyan-500 transition-all" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="w-24 text-right text-gray-300">{count}票 ({pct.toFixed(0)}%)</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="max-h-64 overflow-y-auto space-y-1.5">
                  {detail.responses.filter(r => answerText(r.answers[q.id]).trim()).length === 0 && (
                    <p className="text-sm text-gray-500">まだ回答がありません。</p>
                  )}
                  {detail.responses.filter(r => answerText(r.answers[q.id]).trim()).map(r => (
                    <div key={r.id} className="bg-gray-900/60 rounded-lg px-3 py-2 text-sm">
                      <span className="text-gray-500 text-xs mr-2">{r.user_name}</span>
                      <span className="text-gray-200 whitespace-pre-wrap">{answerText(r.answers[q.id])}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="bg-gray-800/50 border border-gray-700/60 p-6 rounded-xl space-y-3">
        <h2 className="text-xl font-semibold text-gray-200">回答一覧</h2>
        {detail.responses.length === 0 ? (
          <p className="text-sm text-gray-500">まだ回答がありません。</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-400 border-b border-gray-700">
                  <th className="py-2 pr-4 whitespace-nowrap">回答者</th>
                  <th className="py-2 pr-4 whitespace-nowrap">回答日時</th>
                  {detail.survey.questions.map((q, i) => <th key={q.id} className="py-2 pr-4 whitespace-nowrap" title={q.title}>Q{i + 1}</th>)}
                </tr>
              </thead>
              <tbody>
                {detail.responses.map(r => (
                  <tr key={r.id} className="border-b border-gray-800 text-gray-200 align-top">
                    <td className="py-2 pr-4 whitespace-nowrap">{r.user_name}</td>
                    <td className="py-2 pr-4 whitespace-nowrap text-gray-400">{formatDate(r.updated_at || r.created_at)}</td>
                    {detail.survey.questions.map(q => (
                      <td key={q.id} className="py-2 pr-4 max-w-xs break-words">{answerText(r.answers[q.id]) || <span className="text-gray-600">—</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <button onClick={() => handleDelete(detail.survey)} className="flex items-center gap-1 px-3 py-2 text-red-400 hover:bg-red-400/10 text-sm rounded-lg">
          <Trash2 size={16} /> このアンケートを削除
        </button>
      </div>
    </div>
  );
}
