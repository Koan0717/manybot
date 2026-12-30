'use client';
import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import { Ticket } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import ChannelSelect from '@/components/ChannelSelect';
import RoleSelect from '@/components/RoleSelect';
import {
  cleanStampPriceItems,
  cleanSurveyQuestions,
  newSurveyQuestion,
  normalizeStampPrice,
  normalizeStampPriceItems,
  normalizeStampPriceMode,
  normalizeStampStaffItemPrices,
  normalizeStampStaffPrices,
  normalizeSurveyQuestions,
  type StampPriceItem,
  type StampPriceMode,
  type StampStaffItemPrices,
  type SurveyTicketQuestion,
} from '@/lib/tickets';
import SurveyQuestionEditor from './SurveyQuestionEditor';
import SurveyTicketResponsesModal from './SurveyTicketResponsesModal';
import StampPriceItemsEditor from './StampPriceItemsEditor';

export default function TicketsSettingsPage({ params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;

  const [panels, setPanels] = useState<any[]>([]);
  const [channels, setChannels] = useState<any[]>([]);
  const [outputChannels, setOutputChannels] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [guildMembers, setGuildMembers] = useState<any[]>([]);
  const [currencyName, setCurrencyName] = useState('コイン');
  const [stampStaffAddId, setStampStaffAddId] = useState('');
  const [extraStampStaffIds, setExtraStampStaffIds] = useState<string[]>([]);
  const [stampRoleIds, setStampRoleIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPanel, setEditingPanel] = useState<any | null>(null);
  const [responsesPanel, setResponsesPanel] = useState<any | null>(null);
  const [formData, setFormData] = useState({
    channel_id: '',
    panel_title: '',
    panel_description: '',
    button_label: 'チケット作成',
    button_emoji: '',
    mention_role_ids: [] as string[],
    target_role_ids: [] as string[],
    staff_role_ids: [] as string[],
    ticket_prefix: 'ticket',
    panel_type: 'custom_ticket',
    forum_post_title: '',
    forum_post_content: '',
    output_channel_id: '',
    survey_questions: [] as SurveyTicketQuestion[],
    single_response_only: false,
    stamp_payment_enabled: false,
    stamp_first_free_enabled: false,
    stamp_price_mode: 'uniform' as StampPriceMode,
    stamp_default_price: 0,
    stamp_staff_prices: {} as Record<string, number>,
    stamp_price_items: [] as StampPriceItem[],
    stamp_staff_item_prices: {} as StampStaffItemPrices,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch(`/api/guilds/${guildId}/tickets`).then(res => res.ok ? res.json() : []),
      fetch(`/api/guilds/${guildId}/channels`).then(res => res.ok ? res.json() : []),
      fetch(`/api/guilds/${guildId}/roles`).then(res => res.ok ? res.json() : []),
      fetch(`/api/guilds/${guildId}/member-list`).then(res => res.ok ? res.json() : null).catch(() => null),
      fetch(`/api/guilds/${guildId}/settings`).then(res => res.ok ? res.json() : null).catch(() => null),
    ]).then(([panelsData, channelsData, rolesData, memberListData, settingsData]: [any, any, any, any, any]) => {
      setPanels(Array.isArray(panelsData) ? panelsData : []);
      if (Array.isArray(channelsData)) {
        setChannels(channelsData.filter((c: any) => c.type === 0 || c.type === 15)); // Text & forum channels
        setOutputChannels(channelsData.filter((c: any) => c.type === 0 || c.type === 5 || c.type === 15)); // Text, announcement & forum
      }
      if (Array.isArray(rolesData)) {
        setRoles(rolesData.filter((r: any) => r.id !== guildId));
      }
      if (memberListData && Array.isArray(memberListData.members)) {
        setGuildMembers(memberListData.members);
        if (memberListData.currency_name) {
          setCurrencyName(String(memberListData.currency_name));
        }
      }
      if (settingsData && typeof settingsData === 'object') {
        if (settingsData.CURRENCY_NAME) {
          setCurrencyName(String(settingsData.CURRENCY_NAME).replace(/^"|"$/g, ''));
        }
        const ids: string[] = [];
        if (Array.isArray(settingsData.EMBLEM_MASTER_ROLE_IDS)) {
          ids.push(...settingsData.EMBLEM_MASTER_ROLE_IDS.map(String));
        } else if (settingsData.EMBLEM_MASTER_ROLE_ID) {
          ids.push(String(settingsData.EMBLEM_MASTER_ROLE_ID));
        }
        if (settingsData.EMBLEM_MANAGER_ROLE_ID) {
          ids.push(String(settingsData.EMBLEM_MANAGER_ROLE_ID));
        }
        setStampRoleIds(Array.from(new Set(ids.filter(Boolean))));
      }
    }).catch(err => {
      console.error(err);
      setError('データの取得に失敗しました');
    }).finally(() => {
      setLoading(false);
    });
  }, [guildId]);

  const handleResponseCountChange = useCallback((panelId: number, count: number) => {
    setPanels(prev => prev.map(p => (p.id === panelId ? { ...p, response_count: count } : p)));
  }, []);

  const handleDelete = async (panel: any) => {
    if (!confirm('本当にこのチケットパネルを削除しますか？\n(既に送信されているパネルのメッセージは自動的には消えません)')) return;
    try {
      const res = await fetch(`/api/guilds/${guildId}/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', panel_id: panel.id, channel_id: panel.channel_id })
      });
      if (res.ok) {
        setPanels(prev => prev.filter(p => p.id !== panel.id));
      } else {
        toast.error('削除に失敗しました');
      }
    } catch (e) {
      toast.error('エラーが発生しました');
    }
  };

  const openModal = (panel: any = null) => {
    setStampStaffAddId('');
    setExtraStampStaffIds([]);
    if (panel) {
      const normalizedItems = normalizeStampPriceItems(panel.stamp_price_items);
      const allowedItemIds = new Set(normalizedItems.map((it) => it.id));
      setEditingPanel(panel);
      setFormData({
        channel_id: panel.channel_id ? String(panel.channel_id) : '',
        panel_title: panel.panel_title || '',
        panel_description: panel.panel_description || '',
        button_label: panel.button_label || 'チケット作成',
        button_emoji: panel.button_emoji || '',
        mention_role_ids: panel.mention_role_ids?.map(String) || [],
        target_role_ids: panel.target_role_ids?.map(String) || [],
        staff_role_ids: panel.staff_role_ids?.map(String) || [],
        ticket_prefix: panel.ticket_prefix || 'ticket',
        panel_type: panel.panel_type || 'custom_ticket',
        forum_post_title: panel.forum_post_title || '',
        forum_post_content: panel.forum_post_content || '',
        output_channel_id: panel.output_channel_id ? String(panel.output_channel_id) : '',
        survey_questions: normalizeSurveyQuestions(panel.survey_questions),
        single_response_only: panel.single_response_only === true,
        stamp_payment_enabled: panel.stamp_payment_enabled === true,
        stamp_first_free_enabled: panel.stamp_first_free_enabled === true,
        stamp_price_mode: normalizeStampPriceMode(panel.stamp_price_mode),
        stamp_default_price: normalizeStampPrice(panel.stamp_default_price),
        stamp_staff_prices: normalizeStampStaffPrices(panel.stamp_staff_prices),
        stamp_price_items: normalizedItems,
        stamp_staff_item_prices:
          normalizedItems.length > 0
            ? normalizeStampStaffItemPrices(panel.stamp_staff_item_prices, allowedItemIds)
            : {},
      });
    } else {
      setEditingPanel(null);
      setFormData({
        channel_id: '',
        panel_title: 'お問い合わせ',
        panel_description: 'ボタンを押すとチケットが作成されます。',
        button_label: 'チケット作成',
        button_emoji: '🎫',
        mention_role_ids: [],
        target_role_ids: [],
        staff_role_ids: [],
        ticket_prefix: 'ticket',
        panel_type: 'custom_ticket',
        forum_post_title: '',
        forum_post_content: '',
        output_channel_id: '',
        survey_questions: [],
        single_response_only: false,
        stamp_payment_enabled: false,
        stamp_first_free_enabled: false,
        stamp_price_mode: 'uniform',
        stamp_default_price: 0,
        stamp_staff_prices: {},
        stamp_price_items: [],
        stamp_staff_item_prices: {},
      });
    }
    setIsModalOpen(true);
  };

  const isForumChannel = (channelId: string) =>
    outputChannels.find(c => c.id === channelId)?.type === 15 ||
    channels.find(c => c.id === channelId)?.type === 15;
  const selectedIsForum = isForumChannel(formData.channel_id);

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingPanel(null);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.channel_id) {
      toast.error('設置先チャンネルを選択してください');
      return;
    }
    if (!formData.panel_title) {
      toast.error('パネルのタイトルを入力してください');
      return;
    }

    if (formData.panel_type === 'reservation' && formData.staff_role_ids.length === 0) {
      toast.error('指名できる担当者のロールを1つ以上選択してください');
      return;
    }

    let submitFormData = formData;
    if (formData.panel_type === 'survey_ticket') {
      if (!formData.output_channel_id) {
        toast.error('送信先チャンネルを選択してください');
        return;
      }
      const cleaned = cleanSurveyQuestions(formData.survey_questions);
      if (cleaned.error) {
        toast.error(cleaned.error);
        return;
      }
      if (cleaned.questions.length === 0) {
        toast.error('質問を1つ以上追加してください');
        return;
      }
      submitFormData = { ...formData, survey_questions: cleaned.questions };
    }

    if (['stamp', 'stamp_req', 'emblem_req'].includes(formData.panel_type)) {
      const cleanedItems = cleanStampPriceItems(formData.stamp_price_items);
      if (cleanedItems.error) {
        toast.error(cleanedItems.error);
        return;
      }
      const allowedItemIds = new Set(cleanedItems.items.map((it) => it.id));
      submitFormData = {
        ...submitFormData,
        stamp_price_items: cleanedItems.items,
        stamp_staff_item_prices:
          cleanedItems.items.length > 0
            ? normalizeStampStaffItemPrices(formData.stamp_staff_item_prices, allowedItemIds)
            : {},
      };
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/guilds/${guildId}/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          panel_id: editingPanel?.id,
          panel: { ...submitFormData, panel_id: editingPanel?.id },
          ...submitFormData
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const isEditingSurvey = Boolean(editingPanel && submitFormData.panel_type === 'survey_ticket');
        toast.success(
          isEditingSurvey
            ? 'アンケートチケット設定を更新しました（設置済みボタンに即時反映されます）'
            : 'チケットパネル設定を保存しました'
        );
        const savedPanelFields = {
          ...submitFormData,
          output_channel_id: data.output_channel_id ?? submitFormData.output_channel_id,
          survey_questions: data.survey_questions ?? submitFormData.survey_questions,
          single_response_only: data.single_response_only ?? submitFormData.single_response_only,
          stamp_payment_enabled: data.stamp_payment_enabled ?? submitFormData.stamp_payment_enabled,
          stamp_first_free_enabled: data.stamp_first_free_enabled ?? submitFormData.stamp_first_free_enabled,
          stamp_price_mode: data.stamp_price_mode ?? submitFormData.stamp_price_mode,
          stamp_default_price: data.stamp_default_price ?? submitFormData.stamp_default_price,
          stamp_staff_prices: data.stamp_staff_prices ?? submitFormData.stamp_staff_prices,
          stamp_price_items: data.stamp_price_items ?? submitFormData.stamp_price_items,
          stamp_staff_item_prices: data.stamp_staff_item_prices ?? submitFormData.stamp_staff_item_prices,
        };
        // Update local list
        setPanels(prev => {
          const exists = editingPanel && prev.some(p => p.id === data.id);
          if (exists) {
            return prev.map(p => (p.id === data.id ? { ...p, ...savedPanelFields } : p));
          } else {
            return [...prev, { ...savedPanelFields, id: data.id, response_count: 0 }];
          }
        });
        closeModal();
      } else {
        toast.error(`保存に失敗しました: ${data.error || '不明なエラー'}`);
      }
    } catch (e) {
      toast.error('通信エラーが発生しました');
    } finally {
      setSaving(false);
    }
  };

  const panelTypeOptions = [
    { value: 'custom_ticket', label: '🎫 汎用お問い合わせチケット' },
    { value: 'survey_ticket', label: '📋 アンケートチケット (質問・選択肢で回答を送信)' },
    { value: 'stamp', label: '🎨 スタンプ・紋章制作依頼チケット (担当製作者選択)' },
    { value: 'confession', label: '⛪ 懺悔室・告解チケット (告解司祭用)' },
    { value: 'interview', label: '📝 面接チケット' },
    { value: 'anonymous_chat', label: '🎭 匿名チャットチケット' },
    { value: 'reservation', label: '📅 予約制チケット (担当者を指名)' }
  ];

  const handlePanelTypeChange = (newType: string) => {
    let presetTitle = formData.panel_title;
    let presetDesc = formData.panel_description;
    let presetLabel = formData.button_label;
    let presetEmoji = formData.button_emoji;
    let presetPrefix = formData.ticket_prefix;

    if (!editingPanel) {
      if (newType === 'survey_ticket') {
        presetTitle = '📋 アンケート';
        presetDesc = '下のボタンを押してアンケートに回答してください。';
        presetLabel = 'アンケートに回答する';
        presetEmoji = '📋';
        presetPrefix = 'survey';
      } else if (newType === 'stamp') {
        presetTitle = '🎨 スタンプ制作依頼';
        presetDesc = 'スタンプや紋章の制作を依頼したい方は下のボタンを押してください。\n担当可能な製作者を選択して依頼内容を入力できます。';
        presetLabel = 'スタンプを依頼する';
        presetEmoji = '🎨';
        presetPrefix = 'stamp';
      } else if (newType === 'confession') {
        presetTitle = '⛪ 懺悔室';
        presetDesc = '司祭に相談や告解を行いたい方は下のボタンを押してください。';
        presetLabel = '告解を申し込む';
        presetEmoji = '🙏';
        presetPrefix = 'confess';
      } else if (newType === 'interview') {
        presetTitle = '📝 面接・審査受付';
        presetDesc = '面接や審査を開始する方は下のボタンを押してください。';
        presetLabel = '面接を開始する';
        presetEmoji = '📝';
        presetPrefix = 'interview';
      } else if (newType === 'reservation') {
        presetTitle = '📅 予約チケット';
        presetDesc = '予約したい担当者を選んで、下のボタンからチケットを作成してください。';
        presetLabel = '予約する';
        presetEmoji = '📅';
        presetPrefix = 'reserve';
      } else if (newType === 'anonymous_chat') {
        presetTitle = '🎭 匿名チャット';
        presetDesc = '匿名で質問や意見を投稿できるチケットを作成します。';
        presetLabel = '匿名チケット作成';
        presetEmoji = '🎭';
        presetPrefix = 'anon';
      } else {
        presetTitle = 'お問い合わせ';
        presetDesc = 'ボタンを押すとチケットが作成されます。';
        presetLabel = 'チケット作成';
        presetEmoji = '🎫';
        presetPrefix = 'ticket';
      }
    }

    const nextQuestions =
      newType === 'survey_ticket' && formData.survey_questions.length === 0
        ? [newSurveyQuestion('single')]
        : formData.survey_questions;

    setFormData({
      ...formData,
      panel_type: newType,
      panel_title: presetTitle,
      panel_description: presetDesc,
      button_label: presetLabel,
      button_emoji: presetEmoji,
      ticket_prefix: presetPrefix,
      survey_questions: nextQuestions,
    });
  };

  if (loading) return <div className="text-zinc-400">読み込み中...</div>;

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex justify-between items-center gap-4 flex-wrap mb-2">
        <PageHeader icon={Ticket} title="カスタムチケット設定" subtitle="問い合わせ用のチケットパネルを管理します" guildId={guildId} healthKey="tickets" />
        <button 
          onClick={() => openModal()}
          className="mecha-btn-sheen font-mecha bg-gradient-to-r from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 text-white px-4 py-2 rounded-lg font-bold shadow-lg shadow-red-900/20 transition-all hover:-translate-y-0.5 -mt-8"
        >
          ＋ パネルを新規作成
        </button>
      </div>

      {error && (
        <div className="bg-red-500/20 border border-red-500 text-red-100 px-4 py-3 rounded mb-6">
          {error}
        </div>
      )}

      {/* Panels List */}
      <div className="mecha-clip mecha-grid-bg bg-neutral-900/80 border border-zinc-800/80 p-6 shadow-xl">
        <p className="text-sm text-zinc-400 mb-6 font-tech">
          特定のチャンネルに専用の「お問い合わせ・チケット作成ボタン」を設置できます。
          (設定を保存後、Botが指定されたチャンネルにパネルメッセージを送信します)
        </p>

        {panels.length === 0 ? (
          <p className="text-zinc-500 text-center py-8 font-tech">設定されているチケットパネルはありません。</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {panels.map(panel => {
              const ch = channels.find(c => c.id === panel.channel_id);
              const outCh = outputChannels.find(c => c.id === String(panel.output_channel_id || ''));
              const isSurvey = panel.panel_type === 'survey_ticket';
              return (
                <div key={panel.id ?? panel.channel_id} className="bg-zinc-900 border border-zinc-700 rounded-lg p-5 hover:border-zinc-500 transition-colors">
                  <div className="flex justify-between items-start mb-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold text-white flex items-center font-tech">
                        <span className="text-red-500 mr-2">{ch?.type === 15 ? '💬' : '#'}</span>
                        {ch ? ch.name : panel.channel_id}
                      </h3>
                      {ch?.type === 15 && (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-sky-900/40 text-sky-300 border border-sky-800 font-tech font-bold">
                          フォーラム
                        </span>
                      )}
                      <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 font-tech font-bold">
                        {panelTypeOptions.find(opt => opt.value === panel.panel_type)?.label || '🎫 汎用チケット'}
                      </span>
                    </div>
                    <div className="space-x-2 font-tech flex-shrink-0">
                      <button onClick={() => openModal(panel)} className="text-blue-400 hover:text-blue-300 text-sm">編集</button>
                      <button onClick={() => handleDelete(panel)} className="text-red-500 hover:text-red-400 text-sm">削除</button>
                    </div>
                  </div>
                  <div className="bg-zinc-800 p-3 rounded text-sm mb-3 border border-zinc-700/50">
                    <p className="font-bold text-white mb-1 font-tech">{panel.panel_title}</p>
                    <p className="text-zinc-400 whitespace-pre-wrap text-xs font-tech">{panel.panel_description}</p>
                    <div className="mt-3 inline-block bg-zinc-700 px-3 py-1.5 rounded font-bold text-white cursor-not-allowed font-tech">
                      {panel.button_emoji} {panel.button_label}
                    </div>
                  </div>
                  <div className="text-xs text-zinc-500 space-y-1 mb-4 font-tech">
                    {ch?.type === 15 && (
                      <p>投稿の題名: <span className="text-zinc-300">{panel.forum_post_title || panel.panel_title}</span></p>
                    )}
                    {isSurvey ? (
                      <>
                        <p>
                          送信先:{' '}
                          <span className="text-zinc-300">
                            {outCh
                              ? `${outCh.type === 15 ? '💬' : '#'}${outCh.name}`
                              : panel.output_channel_id || '未設定'}
                          </span>
                        </p>
                        <p>
                          質問数: <span className="text-zinc-300">{panel.survey_questions?.length || 0} 問</span>
                        </p>
                        <p>
                          回答制限:{' '}
                          <span className="text-zinc-300">
                            {panel.single_response_only ? '1人1回のみ' : '何度でも可'}
                          </span>
                        </p>
                        <p>
                          回答件数: <span className="text-sky-300 font-bold">{panel.response_count ?? 0} 件</span>
                        </p>
                      </>
                    ) : (
                      <p>チケットの接頭辞: <span className="text-zinc-300 font-mono">{panel.ticket_prefix}-001</span></p>
                    )}
                    {panel.panel_type === 'reservation' && (
                      <p>指名できる担当者: {panel.staff_role_ids?.length || 0} 個のロール</p>
                    )}
                    {['stamp', 'stamp_req', 'emblem_req'].includes(panel.panel_type) && (() => {
                      const items = normalizeStampPriceItems(panel.stamp_price_items);
                      return (
                        <div className="space-y-1">
                          <p>
                            料金設定:{' '}
                            <span className="text-amber-300 font-bold">
                              {!panel.stamp_payment_enabled
                                ? 'OFF（料金確認なし）'
                                : (
                                    items.length > 0
                                      ? `ON・項目別 ${items.length}件（${panel.stamp_price_mode === 'per_staff' ? '担当者別上書き可' : '全員統一'}）`
                                      : panel.stamp_price_mode === 'per_staff'
                                        ? `ON・担当者ごと (個別 ${Object.keys(panel.stamp_staff_prices || {}).length}名 / 基本 ${Number(panel.stamp_default_price || 0).toLocaleString()} ${currencyName})`
                                        : Number(panel.stamp_default_price || 0) > 0
                                          ? `ON・全員統一 ${Number(panel.stamp_default_price).toLocaleString()} ${currencyName}`
                                          : 'ON・無料 (0)'
                                  ) + (panel.stamp_first_free_enabled ? '・初回無料あり' : '')}
                            </span>
                          </p>
                          {panel.stamp_payment_enabled && items.length > 0 && (
                            <p className="text-[11px] text-zinc-400">
                              {items
                                .slice(0, 4)
                                .map((it) => `${it.name}: ${it.price.toLocaleString()}${currencyName}${panel.stamp_first_free_enabled && it.first_free_eligible === false ? '(初回対象外)' : ''}`)
                                .join(' / ')}
                              {items.length > 4 ? ` ほか${items.length - 4}件` : ''}
                            </p>
                          )}
                        </div>
                      );
                    })()}
                    <p>メンション: {panel.mention_role_ids?.length || 0} 個のロール</p>
                    <p>利用可能: {panel.target_role_ids?.length ? `${panel.target_role_ids.length} 個のロール` : '全員'}</p>
                  </div>
                  <div className="space-y-2">
                    {isSurvey && (
                      <button
                        type="button"
                        onClick={() => setResponsesPanel(panel)}
                        className="w-full bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-100 px-3 py-2 rounded text-sm font-bold shadow transition-colors font-tech"
                      >
                        📊 回答一覧を見る ({panel.response_count ?? 0}件)
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        if (!confirm(ch?.type === 15
                          ? 'このフォーラムに新しい投稿を作成し、チケット作成パネルを設置しますか？'
                          : 'このチャンネルにチケット作成パネルを送信しますか？')) return;
                        try {
                          const res = await fetch(`/api/guilds/${guildId}/tickets`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'deploy', panel_id: panel.id })
                          });
                          if (res.ok) toast.success('パネルの設置をリクエストしました！');
                          else toast.error('リクエストに失敗しました。');
                        } catch (e) {
                          toast.error('エラーが発生しました。');
                        }
                      }}
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded text-sm font-bold shadow transition-colors font-tech"
                    >
                      {ch?.type === 15 ? '🚀 このフォーラムに投稿してパネルを設置する' : '🚀 このチャンネルにパネルを設置する'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-zinc-900 rounded-lg shadow-2xl border border-zinc-700 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <form onSubmit={handleFormSubmit} className="p-6">
              <h2 className="text-2xl font-bold text-white mb-6 border-b border-zinc-800 pb-2 font-mecha">
                {editingPanel ? 'パネルを編集' : '新規パネル作成'}
              </h2>

              <div className="space-y-5">
                <div>
                  <label className="block text-sm text-zinc-400 mb-1 font-tech">設置先チャンネル <span className="text-red-500">*</span></label>
                  {editingPanel ? (
                    <div className="bg-zinc-800/80 border border-zinc-700 rounded-lg p-3 text-zinc-400 text-sm font-tech">
                      {selectedIsForum ? '💬' : '#'}{channels.find(c => c.id === formData.channel_id)?.name || formData.channel_id} (変更不可)
                    </div>
                  ) : (
                    <ChannelSelect
                      label="設置先チャンネル"
                      placeholder="チャンネルを選択..."
                      channels={channels}
                      value={formData.channel_id}
                      onChange={(id: any) => setFormData({ ...formData, channel_id: id || '' })}
                      multiple={false}
                    />
                  )}
                  <p className="text-xs text-zinc-500 mt-1 font-tech">テキストチャンネルのほか、フォーラムチャンネルも選べます。</p>
                </div>

                {selectedIsForum && (
                  <div className="space-y-4 border border-sky-800/60 bg-sky-950/20 rounded-lg p-4">
                    <p className="text-sm text-sky-300 font-bold font-tech">💬 フォーラムへの投稿設定</p>
                    <div>
                      <label className="block text-sm text-zinc-400 mb-1 font-tech">投稿の題名</label>
                      <input
                        type="text"
                        value={formData.forum_post_title}
                        maxLength={100}
                        onChange={e => setFormData({ ...formData, forum_post_title: e.target.value })}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-white focus:outline-none focus:border-red-500 font-tech"
                        placeholder={formData.panel_title || 'パネルのタイトルと同じ'}
                      />
                      <p className="text-xs text-zinc-500 mt-1 font-tech">空欄の場合は、パネルのタイトルと同じ題名になります。</p>
                    </div>
                    <div>
                      <label className="block text-sm text-zinc-400 mb-1 font-tech">投稿の内容</label>
                      <textarea
                        value={formData.forum_post_content}
                        maxLength={2000}
                        onChange={e => setFormData({ ...formData, forum_post_content: e.target.value })}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-white focus:outline-none focus:border-red-500 h-24 font-tech"
                        placeholder="空欄の場合はチケットのパネルだけを投稿します"
                      />
                      <p className="text-xs text-zinc-500 mt-1 font-tech">入力した内容は、投稿の本文としてパネルの上に表示されます。空欄ならパネルだけを投稿します。</p>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-sm text-zinc-400 mb-1 font-tech">パネルの種類（機能） <span className="text-red-500">*</span></label>
                  <select
                    value={formData.panel_type}
                    onChange={(e) => handlePanelTypeChange(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg p-3 text-white focus:outline-none focus:border-red-500 font-tech"
                  >
                    {panelTypeOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  <p className="text-xs text-zinc-500 mt-1 font-tech">選択した種類に応じた機能がボタンに割り当てられます。</p>
                </div>

                <div>
                  <label className="block text-sm text-zinc-400 mb-1 font-tech">パネルのタイトル <span className="text-red-500">*</span></label>
                  <input 
                    type="text" 
                    value={formData.panel_title} 
                    onChange={e => setFormData({...formData, panel_title: e.target.value})}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-white focus:outline-none focus:border-red-500 font-tech" 
                  />
                </div>

                <div>
                  <label className="block text-sm text-zinc-400 mb-1 font-tech">パネルの説明文</label>
                  <textarea 
                    value={formData.panel_description} 
                    onChange={e => setFormData({...formData, panel_description: e.target.value})}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-white focus:outline-none focus:border-red-500 h-24 font-tech" 
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm text-zinc-400 mb-1 font-tech">ボタンの文字</label>
                    <input 
                      type="text" 
                      value={formData.button_label} 
                      onChange={e => setFormData({...formData, button_label: e.target.value})}
                      className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-white focus:outline-none focus:border-red-500 font-tech" 
                    />
                  </div>

                  <div>
                    <label className="block text-sm text-zinc-400 mb-1 font-tech">ボタンの絵文字</label>
                    <input 
                      type="text" 
                      value={formData.button_emoji} 
                      onChange={e => setFormData({...formData, button_emoji: e.target.value})}
                      className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-white focus:outline-none focus:border-red-500 font-tech" 
                      placeholder="🎫, ❓ など"
                    />
                  </div>
                </div>

                {formData.panel_type === 'survey_ticket' && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm text-zinc-400 mb-1 font-tech">
                        送信先チャンネル <span className="text-red-500">*</span>
                      </label>
                      <ChannelSelect
                        label="送信先チャンネル"
                        placeholder="回答の送信先チャンネルを選択..."
                        channels={outputChannels}
                        value={formData.output_channel_id}
                        onChange={(id: any) => setFormData({ ...formData, output_channel_id: id || '' })}
                        multiple={false}
                      />
                      <p className="text-xs text-zinc-500 mt-1 font-tech">
                        回答が送信されたとき、このチャンネル（テキスト・アナウンス・フォーラム）に「誰が・いつ・何にどう答えたか」を投稿します。個別チャンネルは作成されません。
                      </p>
                    </div>

                    <label className="flex items-start gap-3 bg-zinc-950/50 border border-zinc-700/80 rounded-lg p-3.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.single_response_only}
                        onChange={(e) => setFormData({ ...formData, single_response_only: e.target.checked })}
                        className="mt-1"
                      />
                      <div>
                        <span className="block text-sm font-bold text-white font-tech">
                          1人1回のみ回答可能にする
                        </span>
                        <span className="block text-xs text-zinc-400 mt-0.5 font-tech">
                          ONにすると、同じユーザーが同じアンケートパネルから複数回送信できなくなります。
                        </span>
                      </div>
                    </label>

                    <SurveyQuestionEditor
                      questions={formData.survey_questions}
                      onChange={(survey_questions) => setFormData({ ...formData, survey_questions })}
                    />
                  </div>
                )}

                {['stamp', 'stamp_req', 'emblem_req'].includes(formData.panel_type) && (
                  <div className="space-y-4 border border-amber-700/50 bg-amber-950/15 rounded-lg p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm text-amber-300 font-bold font-tech">💰 スタンプ制作の支払い・料金設定</p>
                        <p className="text-xs text-zinc-400 mt-1 font-tech">
                          {formData.stamp_payment_enabled
                            ? `ON: 担当者を選んだ後、「〇〇${currencyName}かかりますがよろしいでしょうか？」と確定・キャンセルボタンを表示します。`
                            : 'OFF: 以前と同じく、担当者を選ぶと料金確認なしでそのまま依頼入力画面が開きます。'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={formData.stamp_payment_enabled}
                        onClick={() => setFormData({ ...formData, stamp_payment_enabled: !formData.stamp_payment_enabled })}
                        className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${
                          formData.stamp_payment_enabled ? 'bg-amber-500' : 'bg-zinc-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            formData.stamp_payment_enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {formData.stamp_payment_enabled && (<>
                    <div className="flex items-start justify-between gap-3 pt-3 border-t border-amber-800/30">
                      <div>
                        <p className="text-sm text-amber-200 font-bold font-tech">🎁 最初の1回を無料にする</p>
                        <p className="text-xs text-zinc-400 mt-1 font-tech">
                          {formData.stamp_first_free_enabled
                            ? formData.stamp_price_items.length > 0
                              ? `ON: 下の各項目で「初回無料の対象にする」がONの項目について、このサーバーで初めての依頼1回目を無料（0${currencyName}）にします。`
                              : `ON: このサーバーで初めてスタンプを依頼する人の1回目を無料（0${currencyName}）にします。`
                            : 'OFF: 1回目から設定された料金がかかります。'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={formData.stamp_first_free_enabled}
                        onClick={() => setFormData({ ...formData, stamp_first_free_enabled: !formData.stamp_first_free_enabled })}
                        className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${
                          formData.stamp_first_free_enabled ? 'bg-amber-500' : 'bg-zinc-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            formData.stamp_first_free_enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <StampPriceItemsEditor
                      items={formData.stamp_price_items}
                      currencyName={currencyName}
                      firstFreeEnabled={formData.stamp_first_free_enabled}
                      onChange={(stamp_price_items) => setFormData((prev) => ({ ...prev, stamp_price_items }))}
                      onRemoveItem={(removedItemId) => {
                        setFormData((prev) => {
                          const nextStaffItems: StampStaffItemPrices = {};
                          for (const [uid, map] of Object.entries(prev.stamp_staff_item_prices || {})) {
                            const nextMap = { ...map };
                            delete nextMap[removedItemId];
                            if (Object.keys(nextMap).length > 0) {
                              nextStaffItems[uid] = nextMap;
                            }
                          }
                          return { ...prev, stamp_staff_item_prices: nextStaffItems };
                        });
                      }}
                    />

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-amber-800/30">
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, stamp_price_mode: 'uniform' })}
                        className={`px-3 py-2 rounded-lg border text-sm font-bold transition-colors font-tech ${
                          formData.stamp_price_mode === 'uniform'
                            ? 'bg-amber-600/25 border-amber-500 text-amber-200'
                            : 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        全員統一
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, stamp_price_mode: 'per_staff' })}
                        className={`px-3 py-2 rounded-lg border text-sm font-bold transition-colors font-tech ${
                          formData.stamp_price_mode === 'per_staff'
                            ? 'bg-amber-600/25 border-amber-500 text-amber-200'
                            : 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        担当者ごとに設定
                      </button>
                    </div>

                    {formData.stamp_price_items.length === 0 ? (
                      <>
                        <div>
                          <label className="block text-sm text-zinc-300 mb-1 font-tech">
                            {formData.stamp_price_mode === 'uniform'
                              ? `統一料金 (${currencyName})`
                              : `基本料金 (${currencyName}・個別未設定の担当者に適用)`}
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={formData.stamp_default_price}
                            onChange={(e) => setFormData({ ...formData, stamp_default_price: normalizeStampPrice(e.target.value) })}
                            className="w-full bg-zinc-900 border border-zinc-700 rounded px-3 py-2 text-white font-mono focus:outline-none focus:border-amber-500"
                            placeholder="0"
                          />
                          <p className="text-xs text-zinc-500 mt-1 font-tech">0 にすると無料扱いになります。</p>
                        </div>

                        {formData.stamp_price_mode === 'per_staff' && (() => {
                          const roleMatchedIds = new Set(
                            guildMembers
                              .filter((m: any) => Array.isArray(m.roles) && m.roles.some((r: any) => stampRoleIds.includes(String(r.id))))
                              .map((m: any) => String(m.id))
                          );
                          const configuredIds = Object.keys(formData.stamp_staff_prices || {});
                          const visibleIds = Array.from(new Set([...Array.from(roleMatchedIds), ...configuredIds]));
                          const addableMembers = guildMembers.filter((m: any) => !visibleIds.includes(String(m.id)));

                          return (
                            <div className="space-y-2 pt-2 border-t border-amber-800/30">
                              <p className="text-xs text-zinc-300 font-bold font-tech">担当者ごとの金額</p>
                              {visibleIds.length === 0 ? (
                                <p className="text-xs text-zinc-500 font-tech">
                                  下のリストから担当者を追加して個別の金額を設定してください。
                                </p>
                              ) : (
                                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                                  {visibleIds.map((uid) => {
                                    const member = guildMembers.find((m: any) => String(m.id) === uid);
                                    const hasCustom = Object.prototype.hasOwnProperty.call(formData.stamp_staff_prices || {}, uid);
                                    return (
                                      <div key={uid} className="flex items-center gap-2 bg-zinc-900/80 border border-zinc-700/80 rounded-lg px-3 py-2">
                                        <div className="min-w-0 flex-1">
                                          <p className="text-sm text-white truncate font-tech">{member?.display_name || uid}</p>
                                          {member?.username && (
                                            <p className="text-[11px] text-zinc-500 truncate">@{member.username}</p>
                                          )}
                                        </div>
                                        <input
                                          type="number"
                                          min={0}
                                          value={hasCustom ? formData.stamp_staff_prices[uid] : ''}
                                          placeholder={String(formData.stamp_default_price)}
                                          onChange={(e) => {
                                            const next = { ...(formData.stamp_staff_prices || {}) };
                                            if (e.target.value === '') {
                                              delete next[uid];
                                            } else {
                                              next[uid] = normalizeStampPrice(e.target.value);
                                            }
                                            setFormData({ ...formData, stamp_staff_prices: next });
                                          }}
                                          className="w-28 bg-zinc-800 border border-zinc-700 rounded px-2.5 py-1.5 text-sm text-white text-right font-mono focus:outline-none focus:border-amber-500"
                                        />
                                        <span className="text-xs text-zinc-400 whitespace-nowrap font-tech">{currencyName}</span>
                                        {hasCustom && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const next = { ...(formData.stamp_staff_prices || {}) };
                                              delete next[uid];
                                              setFormData({ ...formData, stamp_staff_prices: next });
                                            }}
                                            className="text-xs text-zinc-500 hover:text-red-400 px-1"
                                            title="個別設定を解除（基本料金に戻す）"
                                          >
                                            ✕
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {addableMembers.length > 0 && (
                                <div className="flex gap-2 pt-1">
                                  <select
                                    value={stampStaffAddId}
                                    onChange={(e) => setStampStaffAddId(e.target.value)}
                                    className="flex-1 bg-zinc-900 border border-zinc-700 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500 font-tech"
                                  >
                                    <option value="">メンバーを追加...</option>
                                    {addableMembers.map((m: any) => (
                                      <option key={m.id} value={String(m.id)}>
                                        {m.display_name} (@{m.username})
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={!stampStaffAddId}
                                    onClick={() => {
                                      if (!stampStaffAddId) return;
                                      setFormData({
                                        ...formData,
                                        stamp_staff_prices: {
                                          ...(formData.stamp_staff_prices || {}),
                                          [stampStaffAddId]: formData.stamp_default_price,
                                        },
                                      });
                                      setStampStaffAddId('');
                                    }}
                                    className="px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-600 disabled:opacity-40 text-white text-xs font-bold font-tech"
                                  >
                                    追加
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </>
                    ) : formData.stamp_price_mode === 'uniform' ? (
                      <p className="text-xs text-zinc-400 font-tech">
                        上で設定した各制作項目の基本料金が、すべての担当者に適用されます。
                      </p>
                    ) : (() => {
                      const roleMatchedIds = new Set(
                        guildMembers
                          .filter((m: any) => Array.isArray(m.roles) && m.roles.some((r: any) => stampRoleIds.includes(String(r.id))))
                          .map((m: any) => String(m.id))
                      );
                      const configuredItemStaffIds = Object.keys(formData.stamp_staff_item_prices || {});
                      const legacyConfiguredIds = Object.keys(formData.stamp_staff_prices || {});
                      const visibleIds = Array.from(
                        new Set([
                          ...Array.from(roleMatchedIds),
                          ...configuredItemStaffIds,
                          ...legacyConfiguredIds,
                          ...extraStampStaffIds,
                        ])
                      );
                      const addableMembers = guildMembers.filter((m: any) => !visibleIds.includes(String(m.id)));

                      return (
                        <div className="space-y-2 pt-2 border-t border-amber-800/30">
                          <p className="text-xs text-zinc-300 font-bold font-tech">
                            担当者 × 項目ごとの金額（空欄は項目の基本料金を使用）
                          </p>
                          {visibleIds.length === 0 ? (
                            <p className="text-xs text-zinc-500 font-tech">
                              下のリストから担当者を追加して項目別の金額を上書きできます。
                            </p>
                          ) : (
                            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                              {visibleIds.map((uid) => {
                                const member = guildMembers.find((m: any) => String(m.id) === uid);
                                const memberName = member?.display_name || uid;
                                const staffItemMap = (formData.stamp_staff_item_prices || {})[uid] || {};
                                const hasAnyOverride = Object.keys(staffItemMap).length > 0;
                                return (
                                  <div key={uid} className="bg-zinc-900/80 border border-zinc-700/80 rounded-lg p-3 space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="min-w-0">
                                        <p className="text-sm text-white truncate font-tech">{memberName}</p>
                                        {member?.username && (
                                          <p className="text-[11px] text-zinc-500 truncate">@{member.username}</p>
                                        )}
                                      </div>
                                      {hasAnyOverride && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const next = { ...(formData.stamp_staff_item_prices || {}) };
                                            delete next[uid];
                                            setFormData({ ...formData, stamp_staff_item_prices: next });
                                          }}
                                          className="text-[11px] text-zinc-400 hover:text-red-400 font-tech whitespace-nowrap"
                                        >
                                          すべて基本に戻す
                                        </button>
                                      )}
                                    </div>
                                    <div className="space-y-1.5">
                                      {formData.stamp_price_items.map((item, idx) => {
                                        const hasCustom = Object.prototype.hasOwnProperty.call(staffItemMap, item.id);
                                        const itemLabel = item.name || `項目${idx + 1}`;
                                        return (
                                          <div key={item.id} className="flex items-center gap-2">
                                            <span className="text-xs text-zinc-300 flex-1 truncate font-tech">
                                              {itemLabel}
                                              {formData.stamp_first_free_enabled && item.first_free_eligible === false && (
                                                <span className="ml-1.5 text-[10px] text-zinc-500">(初回対象外)</span>
                                              )}
                                            </span>
                                            <input
                                              type="number"
                                              min={0}
                                              aria-label={`${memberName}の${itemLabel}料金`}
                                              value={hasCustom ? staffItemMap[item.id] : ''}
                                              placeholder={String(item.price)}
                                              onChange={(e) => {
                                                const nextAll = { ...(formData.stamp_staff_item_prices || {}) };
                                                const nextMap = { ...(nextAll[uid] || {}) };
                                                if (e.target.value === '') {
                                                  delete nextMap[item.id];
                                                } else {
                                                  nextMap[item.id] = normalizeStampPrice(e.target.value);
                                                }
                                                if (Object.keys(nextMap).length > 0) {
                                                  nextAll[uid] = nextMap;
                                                } else {
                                                  delete nextAll[uid];
                                                }
                                                setFormData({ ...formData, stamp_staff_item_prices: nextAll });
                                              }}
                                              className="w-28 bg-zinc-800 border border-zinc-700 rounded px-2.5 py-1 text-xs text-white text-right font-mono focus:outline-none focus:border-amber-500"
                                            />
                                            <span className="text-xs text-zinc-400 whitespace-nowrap font-tech">{currencyName}</span>
                                            {hasCustom ? (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  const nextAll = { ...(formData.stamp_staff_item_prices || {}) };
                                                  const nextMap = { ...(nextAll[uid] || {}) };
                                                  delete nextMap[item.id];
                                                  if (Object.keys(nextMap).length > 0) {
                                                    nextAll[uid] = nextMap;
                                                  } else {
                                                    delete nextAll[uid];
                                                  }
                                                  setFormData({ ...formData, stamp_staff_item_prices: nextAll });
                                                }}
                                                className="text-xs text-zinc-500 hover:text-red-400 px-1"
                                                title="基本料金に戻す"
                                              >
                                                ✕
                                              </button>
                                            ) : (
                                              <span className="w-4" />
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {addableMembers.length > 0 && (
                            <div className="flex gap-2 pt-1">
                              <select
                                aria-label="追加する担当者"
                                value={stampStaffAddId}
                                onChange={(e) => setStampStaffAddId(e.target.value)}
                                className="flex-1 bg-zinc-900 border border-zinc-700 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500 font-tech"
                              >
                                <option value="">メンバーを追加...</option>
                                {addableMembers.map((m: any) => (
                                  <option key={m.id} value={String(m.id)}>
                                    {m.display_name} (@{m.username})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={!stampStaffAddId}
                                onClick={() => {
                                  if (!stampStaffAddId) return;
                                  setExtraStampStaffIds((prev) =>
                                    prev.includes(stampStaffAddId) ? prev : [...prev, stampStaffAddId]
                                  );
                                  setStampStaffAddId('');
                                }}
                                className="px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-600 disabled:opacity-40 text-white text-xs font-bold font-tech"
                              >
                                追加
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    </>)}
                  </div>
                )}

                {formData.panel_type === 'reservation' && (
                  <div>
                    <label className="block text-sm text-zinc-400 mb-1 font-tech">指名できる担当者のロール <span className="text-red-500">*</span></label>
                    <RoleSelect
                      label="指名できる担当者のロール"
                      placeholder="担当者が持つロールを選択..."
                      roles={roles}
                      value={formData.staff_role_ids}
                      onChange={(ids: any) => setFormData({ ...formData, staff_role_ids: ids })}
                      multiple={true}
                    />
                    <p className="text-xs text-zinc-500 mt-1 font-tech">このロールを持つメンバーが、ボタンを押した人に選択肢として表示され、指名されたメンバー宛にチケットが作成されます。</p>
                  </div>
                )}

                <div>
                  <label className="block text-sm text-zinc-400 mb-1 font-tech">
                    {formData.panel_type === 'survey_ticket'
                      ? '回答投稿時にメンションするロール'
                      : 'チケット作成時にメンションするロール'}
                  </label>
                  <RoleSelect
                    label="メンションロール"
                    placeholder="ロールを選択..."
                    roles={roles}
                    value={formData.mention_role_ids}
                    onChange={(ids: any) => setFormData({ ...formData, mention_role_ids: ids })}
                    multiple={true}
                  />
                  {formData.panel_type === 'survey_ticket' && (
                    <p className="text-xs text-zinc-500 mt-1 font-tech">
                      送信先チャンネルへ回答結果を投稿するときにメンション通知するロールを選択できます。
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm text-zinc-400 mb-1 font-tech">ボタンを押せるロール (指定なしで全員)</label>
                  <RoleSelect
                    label="利用可能ロール"
                    placeholder="ロールを選択 (未選択で全員)..."
                    roles={roles}
                    value={formData.target_role_ids}
                    onChange={(ids: any) => setFormData({ ...formData, target_role_ids: ids })}
                    multiple={true}
                  />
                </div>

                {formData.panel_type !== 'survey_ticket' && (
                  <div>
                    <label className="block text-sm text-zinc-400 mb-1 font-tech">チケットチャンネルの接頭辞</label>
                    <input 
                      type="text" 
                      value={formData.ticket_prefix} 
                      onChange={e => setFormData({...formData, ticket_prefix: e.target.value})}
                      className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-white font-mono focus:outline-none focus:border-red-500 font-tech" 
                      placeholder="ticket"
                    />
                    <p className="text-xs text-zinc-500 mt-1 font-tech">例:「support」と入力すると「support-001」という名前のチャンネルが作成されます</p>
                  </div>
                )}
              </div>

              <div className="mt-8 flex justify-end space-x-3">
                <button 
                  type="button" 
                  onClick={closeModal}
                  className="bg-zinc-700 hover:bg-zinc-600 text-white px-5 py-2 rounded font-bold transition-colors font-tech"
                >
                  キャンセル
                </button>
                <button 
                  type="submit" 
                  disabled={saving}
                  className="mecha-btn-sheen font-mecha bg-gradient-to-r from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 disabled:opacity-50 text-white px-6 py-2 rounded font-bold shadow-lg transition-colors"
                >
                  {saving ? '保存中...' : '設定を保存'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {responsesPanel && (
        <SurveyTicketResponsesModal
          guildId={guildId}
          panel={responsesPanel}
          channels={outputChannels}
          onClose={() => setResponsesPanel(null)}
          onResponseCountChange={handleResponseCountChange}
        />
      )}
    </div>
  );
}
