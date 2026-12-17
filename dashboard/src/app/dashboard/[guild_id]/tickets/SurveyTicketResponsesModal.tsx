'use client';

import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { Download, ExternalLink, RefreshCw, Trash2, X } from 'lucide-react';
import {
  formatSurveyAnswer,
  type SurveyTicketQuestion,
  type SurveyTicketQuestionSnapshot,
  type SurveyTicketResponse,
} from '@/lib/tickets';

interface SurveyTicketResponsesModalProps {
  guildId: string;
  panel: any;
  channels: any[];
  onClose: () => void;
  onResponseCountChange: (panelId: number, count: number) => void;
}

const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('ja-JP') : '—';

export default function SurveyTicketResponsesModal({
  guildId,
  panel,
  channels,
  onClose,
  onResponseCountChange,
}: SurveyTicketResponsesModalProps) {
  const [loading, setLoading] = useState(true);
  const [panelInfo, setPanelInfo] = useState<any>(panel);
  const [responses, setResponses] = useState<SurveyTicketResponse[]>([]);
  const [busy, setBusy] = useState(false);

  const loadResponses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/tickets/${panel.id}/responses`);
      const data = await res.json();
      if (!res.ok || data.error) {
        toast.error(data.error || '回答履歴の取得に失敗しました');
        return;
      }
      setPanelInfo(data.panel || panel);
      const list = Array.isArray(data.responses) ? data.responses : [];
      setResponses(list);
      onResponseCountChange(panel.id, list.length);
    } catch {
      toast.error('回答履歴の取得に失敗しました');
    } finally {
      setLoading(false);
    }
  }, [guildId, panel, onResponseCountChange]);

  useEffect(() => {
    loadResponses();
  }, [loadResponses]);

  const currentQuestions: SurveyTicketQuestion[] = Array.isArray(panelInfo?.survey_questions)
    ? panelInfo.survey_questions
    : Array.isArray(panel?.survey_questions)
    ? panel.survey_questions
    : [];

  // 現在の質問に加え、過去の回答スナップショットにだけ残っている質問もCSV列に含める
  const allQuestionsForCsv = (() => {
    const map = new Map<string, { id: string; title: string }>();
    for (const q of currentQuestions) {
      map.set(q.id, { id: q.id, title: q.title });
    }
    for (const r of responses) {
      for (const sq of r.questions_snapshot || []) {
        if (!map.has(sq.id)) {
          map.set(sq.id, { id: sq.id, title: sq.title || sq.id });
        }
      }
    }
    return Array.from(map.values());
  })();

  const handleDeleteOne = async (responseId: number) => {
    if (!confirm('この回答記録を削除しますか？')) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/guilds/${guildId}/tickets/${panel.id}/responses?response_id=${responseId}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok || data.error) {
        toast.error(data.error || '削除に失敗しました');
        return;
      }
      const next = responses.filter((r) => r.id !== responseId);
      setResponses(next);
      onResponseCountChange(panel.id, next.length);
      toast.success('回答を削除しました');
    } catch {
      toast.error('削除に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleClearAll = async () => {
    if (!confirm('このパネルの回答記録をすべて削除しますか？（元に戻せません）')) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/guilds/${guildId}/tickets/${panel.id}/responses?all=true`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok || data.error) {
        toast.error(data.error || '削除に失敗しました');
        return;
      }
      setResponses([]);
      onResponseCountChange(panel.id, 0);
      toast.success('すべての回答を削除しました');
    } catch {
      toast.error('削除に失敗しました');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadCsv = () => {
    const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
    const header = [
      '回答日時',
      '表示名',
      'ユーザー名',
      'ユーザーID',
      ...allQuestionsForCsv.map((q) => q.title),
    ];
    const rows = responses.map((r) => [
      formatDate(r.submitted_at),
      r.user_display_name,
      r.user_name,
      r.user_id,
      ...allQuestionsForCsv.map((q) => formatSurveyAnswer(r.answers?.[q.id])),
    ]);
    const csv = '\ufeff' + [header, ...rows].map((row) => row.map(esc).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `survey_ticket_${panel.id}_responses.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const outChannel = channels.find((c) => c.id === String(panelInfo?.output_channel_id || panel.output_channel_id || ''));
  const choiceQuestions = currentQuestions.filter((q) => q.type !== 'text' && (q.options?.length ?? 0) > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-zinc-900 rounded-xl shadow-2xl border border-zinc-700 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3 bg-zinc-900/95">
          <div>
            <h2 className="text-xl font-bold text-white font-mecha">
              📊 {panelInfo?.panel_title || panel.panel_title || 'アンケート'} — 回答一覧
            </h2>
            <p className="text-xs text-zinc-400 mt-1 font-tech">
              回答件数: <strong className="text-sky-300">{responses.length}</strong>件
              {outChannel && <> ・ 送信先: #{outChannel.name}</>}
              {(panelInfo?.single_response_only ?? panel.single_response_only) && (
                <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-700/60 text-amber-300">
                  1人1回のみ
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadResponses}
              disabled={loading || busy}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-bold rounded-lg disabled:opacity-50 font-tech"
            >
              <RefreshCw className="w-3.5 h-3.5" /> 更新
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={responses.length === 0 || busy}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-bold rounded-lg disabled:opacity-40 font-tech"
            >
              <Download className="w-3.5 h-3.5" /> CSVダウンロード
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              disabled={responses.length === 0 || busy}
              className="flex items-center gap-1.5 px-3 py-1.5 text-red-400 hover:bg-red-500/10 border border-red-500/30 text-xs font-bold rounded-lg disabled:opacity-40 font-tech"
            >
              <Trash2 className="w-3.5 h-3.5" /> すべて削除
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="p-1.5 text-zinc-400 hover:text-white bg-zinc-800 hover:bg-zinc-700 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {loading ? (
            <div className="text-center py-12 text-zinc-400 font-tech">読み込み中...</div>
          ) : responses.length === 0 ? (
            <div className="text-center py-12 text-zinc-500 font-tech">
              まだ回答がありません。
            </div>
          ) : (
            <>
              {/* Quick choice aggregation */}
              {choiceQuestions.length > 0 && (
                <div className="bg-zinc-950/50 border border-zinc-800 rounded-lg p-4 space-y-4">
                  <h3 className="text-sm font-bold text-sky-300 font-tech">選択式質問の集計</h3>
                  <div className="space-y-4">
                    {choiceQuestions.map((q, qi) => {
                      const total = responses.length;
                      return (
                        <div key={q.id} className="space-y-1.5">
                          <p className="text-xs font-bold text-white font-tech">
                            Q{qi + 1}. {q.title}
                          </p>
                          <div className="space-y-1">
                            {(q.options || []).map((opt) => {
                              const count = responses.filter((r) => {
                                const v = r.answers?.[q.id];
                                return Array.isArray(v) ? v.includes(opt) : v === opt;
                              }).length;
                              const pct = total ? (count / total) * 100 : 0;
                              return (
                                <div key={opt} className="flex items-center gap-3 text-xs font-tech">
                                  <span className="w-40 truncate text-zinc-300" title={opt}>
                                    {opt}
                                  </span>
                                  <div className="flex-1 h-4 bg-zinc-900 rounded overflow-hidden border border-zinc-800">
                                    <div
                                      className="h-full bg-gradient-to-r from-sky-600 to-teal-500 transition-all"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span className="w-20 text-right text-zinc-300">
                                    {count}票 ({pct.toFixed(0)}%)
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Chronological response cards */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-zinc-300 font-tech">回答ログ（新しい順）</h3>
                {responses.map((r) => {
                  const currentIds = new Set(currentQuestions.map((q) => q.id));
                  const extraSnapshots: SurveyTicketQuestionSnapshot[] = (
                    r.questions_snapshot || []
                  ).filter((sq) => !currentIds.has(sq.id));

                  return (
                    <div
                      key={r.id}
                      className="bg-zinc-950/60 border border-zinc-800 rounded-lg p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                        <div className="text-sm font-tech">
                          <span className="font-bold text-white">{r.user_display_name}</span>
                          {r.user_name && (
                            <span className="text-zinc-400 text-xs ml-1.5">@{r.user_name}</span>
                          )}
                          <span className="text-zinc-500 text-xs ml-2 font-mono">ID: {r.user_id}</span>
                        </div>
                        <div className="flex items-center gap-3 text-xs font-tech">
                          <span className="text-zinc-400">{formatDate(r.submitted_at)}</span>
                          {r.output_channel_id && r.output_message_id && (
                            <a
                              href={`https://discord.com/channels/${guildId}/${r.output_channel_id}/${r.output_message_id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 text-sky-400 hover:text-sky-300"
                            >
                              Discordで見る <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteOne(r.id)}
                            disabled={busy}
                            className="text-red-400 hover:text-red-300 disabled:opacity-40"
                          >
                            削除
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2">
                        {currentQuestions.map((q, qi) => (
                          <div key={q.id} className="bg-zinc-900/70 rounded p-2.5 text-xs font-tech">
                            <p className="text-zinc-400 font-bold mb-1">
                              Q{qi + 1}. {q.title}
                            </p>
                            <p className="text-zinc-100 whitespace-pre-wrap break-words">
                              {formatSurveyAnswer(r.answers?.[q.id]) || (
                                <span className="text-zinc-500">（未回答）</span>
                              )}
                            </p>
                          </div>
                        ))}
                        {extraSnapshots.map((sq) => (
                          <div key={sq.id} className="bg-zinc-900/40 rounded p-2.5 text-xs font-tech border border-zinc-800/60">
                            <p className="text-zinc-500 font-bold mb-1">
                              {sq.title} <span className="text-[10px]">(過去の質問)</span>
                            </p>
                            <p className="text-zinc-200 whitespace-pre-wrap break-words">
                              {formatSurveyAnswer(r.answers?.[sq.id]) || (
                                <span className="text-zinc-500">（未回答）</span>
                              )}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
