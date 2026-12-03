'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { ClipboardList, Plus, Save, ArrowLeft } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { useSyncStatus, SyncBadge, SyncStatusCards } from '@/lib/useSyncStatus';
import { answerText, emptySurvey, formatDate, type DiscordChannel, type Survey, type SurveyResponse } from './surveyUtils';
import SurveyList from './SurveyList';
import SurveyEditor from './SurveyEditor';
import SurveyDetail from './SurveyDetail';

export default function SurveysPage() {
  const params = useParams();
  const guildId = params.guild_id as string;
  const sync = useSyncStatus(guildId);

  const [view, setView] = useState<'list' | 'edit' | 'detail'>('list');
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [channels, setChannels] = useState<DiscordChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Survey>(emptySurvey());
  const [detail, setDetail] = useState<{ survey: Survey; responses: SurveyResponse[] } | null>(null);
  const [postChannel, setPostChannel] = useState('');
  const [posting, setPosting] = useState(false);

  const loadList = useCallback(async () => {
    const res = await fetch(`/api/guilds/${guildId}/surveys`);
    const data = await res.json();
    if (Array.isArray(data)) setSurveys(data);
    else toast.error(data.error || 'アンケートの取得に失敗しました');
  }, [guildId]);

  useEffect(() => {
    Promise.all([
      loadList(),
      fetch(`/api/guilds/${guildId}/channels`).then(res => (res.ok ? res.json() : [])).then(d => setChannels(Array.isArray(d) ? d : [])),
    ]).finally(() => setLoading(false));
  }, [guildId, loadList]);

  const openDetail = async (id: number) => {
    const res = await fetch(`/api/guilds/${guildId}/surveys/${id}`);
    const data = await res.json();
    if (!res.ok || data.error) {
      toast.error(data.error || '取得に失敗しました');
      return;
    }
    setDetail(data);
    setPostChannel(data.survey.channel_id || '');
    setView('detail');
  };

  const openEditor = (survey?: Survey) => {
    setDraft(survey ? JSON.parse(JSON.stringify(survey)) : emptySurvey());
    sync.reset();
    setView('edit');
  };

  const handleSave = async () => {
    setSaving(true);
    sync.reset();
    try {
      const res = await fetch(`/api/guilds/${guildId}/surveys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        toast.error(data.error || '保存に失敗しました');
        return;
      }
      toast.success(draft.id ? 'アンケートを更新しました' : 'アンケートを作成しました');
      if (data.sync_request_id) sync.startPolling(data.sync_request_id);
      await loadList();
      await openDetail(data.survey.id);
    } catch (err: any) {
      toast.error(`保存に失敗しました: ${err?.message || err}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (s: Survey) => {
    if (!s.id || !confirm(`「${s.title}」を削除しますか？\n回答もすべて削除されます。`)) return;
    const res = await fetch(`/api/guilds/${guildId}/surveys/${s.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok || data.error) {
      toast.error(data.error || '削除に失敗しました');
      return;
    }
    toast.success('削除しました');
    setView('list');
    loadList();
  };

  const toggleOpen = async (s: Survey) => {
    const res = await fetch(`/api/guilds/${guildId}/surveys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...s, is_open: !s.is_open }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      toast.error(data.error || '更新に失敗しました');
      return;
    }
    toast.success(s.is_open ? '受付を終了しました' : '受付を再開しました');
    if (data.sync_request_id) sync.startPolling(data.sync_request_id);
    loadList();
    if (s.id) openDetail(s.id);
  };

  const postToDiscord = async (action: 'post_panel' | 'post_results') => {
    if (!detail?.survey.id) return;
    if (!postChannel) {
      toast.error('送信先チャンネルを選択してください');
      return;
    }
    setPosting(true);
    sync.reset();
    try {
      const res = await fetch(`/api/guilds/${guildId}/surveys/${detail.survey.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, channel_id: postChannel }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        toast.error(data.error || '送信に失敗しました');
        return;
      }
      toast.success(action === 'post_panel' ? '回答パネルの投稿をBotに依頼しました' : '集計結果の投稿をBotに依頼しました');
      sync.startPolling(data.sync_request_id ?? null);
    } finally {
      setPosting(false);
    }
  };

  const clearResponses = async () => {
    if (!detail?.survey.id || !confirm('このアンケートの回答をすべて削除しますか？（元に戻せません）')) return;
    const res = await fetch(`/api/guilds/${guildId}/surveys/${detail.survey.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'clear_responses' }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      toast.error(data.error || '削除に失敗しました');
      return;
    }
    toast.success('回答を削除しました');
    openDetail(detail.survey.id);
    loadList();
  };

  const downloadCsv = () => {
    if (!detail) return;
    const { survey, responses } = detail;
    const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
    const header = ['回答者', ...(survey.is_anonymous ? [] : ['ユーザーID']), '回答日時', ...survey.questions.map(q => q.title)];
    const rows = responses.map(r => [
      r.user_name,
      ...(survey.is_anonymous ? [] : [r.user_id || '']),
      formatDate(r.updated_at || r.created_at),
      ...survey.questions.map(q => answerText(r.answers[q.id])),
    ]);
    const csv = '﻿' + [header, ...rows].map(row => row.map(esc).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `survey_${survey.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const postableChannels = channels.filter(c => c.type === 0 || c.type === 5 || c.type === 15);

  if (loading) {
    return <div className="flex justify-center items-center h-64 text-teal-400">Loading...</div>;
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 bg-gray-900/80 p-6 rounded-2xl border border-teal-500/20 backdrop-blur-sm sticky top-0 z-10 shadow-2xl">
        <div>
          <h1 className="text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-teal-300 to-cyan-500 flex items-center gap-3">
            <ClipboardList className="text-teal-400" size={32} />
            アンケート
          </h1>
          <p className="text-gray-400 mt-2 text-sm">アンケートを作成してDiscordに投稿し、メンバーの回答を集計できます。</p>
        </div>
        <div className="flex items-center gap-3">
          <SyncBadge state={sync.state} botOnline={sync.botOnline} />
          {view === 'list' && (
            <button
              onClick={() => openEditor()}
              className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-500 hover:to-cyan-500 text-white rounded-xl font-bold transition-all"
            >
              <Plus size={20} />
              新規作成
            </button>
          )}
          {view === 'edit' && (
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-500 hover:to-cyan-500 text-white rounded-xl font-bold transition-all disabled:opacity-50"
            >
              <Save size={20} />
              {saving ? '保存中...' : '保存'}
            </button>
          )}
        </div>
      </div>

      <SyncStatusCards sync={sync} />

      {view !== 'list' && (
        <button onClick={() => { setView('list'); loadList(); }} className="flex items-center gap-2 text-gray-400 hover:text-white text-sm">
          <ArrowLeft size={16} /> 一覧に戻る
        </button>
      )}

      {/* ===== 一覧 ===== */}
      {view === 'list' && (
        <SurveyList surveys={surveys} openDetail={openDetail} openEditor={openEditor} handleDelete={handleDelete} />
      )}

      {/* ===== 作成・編集 ===== */}
      {view === 'edit' && (
        <SurveyEditor draft={draft} setDraft={setDraft} surveys={surveys} />
      )}

      {/* ===== 結果・投稿 ===== */}
      {view === 'detail' && detail && (
        <SurveyDetail
          detail={detail} postableChannels={postableChannels} postChannel={postChannel} setPostChannel={setPostChannel}
          posting={posting} postToDiscord={postToDiscord} toggleOpen={toggleOpen} openEditor={openEditor}
          downloadCsv={downloadCsv} clearResponses={clearResponses} handleDelete={handleDelete}
        />
      )}
    </div>
  );
}
