import { BarChart3, Pencil, Trash2 } from 'lucide-react';
import { motion } from 'framer-motion';
import { formatDate, isAccepting, type Survey } from './surveyUtils';

/** アンケートの一覧（受付状況・回答数と、結果・編集・削除のボタン）。 */
export default function SurveyList({ surveys, openDetail, openEditor, handleDelete }: {
  surveys: Survey[];
  openDetail: (id: number) => void;
  openEditor: (survey?: Survey) => void;
  handleDelete: (s: Survey) => void;
}) {
  return (
    <div className="space-y-3">
      {surveys.length === 0 && (
        <div className="text-center text-gray-500 py-16 border border-dashed border-gray-700 rounded-xl">
          アンケートがありません。「新規作成」から作成してください。
        </div>
      )}
      {surveys.map((s, i) => (
        <motion.div
          key={s.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.03 }}
          className="bg-gray-800/50 border border-teal-500/20 p-5 rounded-xl flex flex-col md:flex-row md:items-center gap-4"
        >
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-semibold text-white truncate">{s.title}</h2>
              {isAccepting(s) ? (
                <span className="text-xs px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/30">受付中</span>
              ) : (
                <span className="text-xs px-2 py-0.5 rounded-full bg-gray-600/30 text-gray-400 border border-gray-600/50">受付終了</span>
              )}
              {s.is_anonymous && <span className="text-xs px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">匿名</span>}
              {s.message_id && <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">投稿済み</span>}
            </div>
            <p className="text-sm text-gray-400 mt-1">
              質問 {s.questions.length}問 ・ 回答 <span className="text-teal-300 font-bold">{s.response_count ?? 0}</span>件
              {s.closes_at && <> ・ 締切 {formatDate(s.closes_at)}</>}
            </p>
          </div>
          <div className="flex gap-2 flex-shrink-0">
            <button onClick={() => s.id && openDetail(s.id)} className="flex items-center gap-1 px-3 py-2 bg-teal-600 hover:bg-teal-500 text-white text-sm rounded-lg font-bold">
              <BarChart3 size={16} /> 結果・投稿
            </button>
            <button onClick={() => openEditor(s)} className="flex items-center gap-1 px-3 py-2 bg-gray-700 hover:bg-gray-600 text-white text-sm rounded-lg">
              <Pencil size={16} /> 編集
            </button>
            <button onClick={() => handleDelete(s)} className="p-2 text-gray-500 hover:text-red-400 hover:bg-red-400/10 rounded-lg" title="削除">
              <Trash2 size={18} />
            </button>
          </div>
        </motion.div>
      ))}
    </div>
  );
}
