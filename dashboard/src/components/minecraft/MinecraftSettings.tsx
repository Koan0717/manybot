'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Pickaxe, Loader2, Save, RefreshCw } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import MinecraftMembers from '@/components/minecraft/MinecraftMembers';
import CurrencyView from './CurrencyView';
import LobbyView from './LobbyView';
import LogsView from './LogsView';
import SetupView from './SetupView';
import StatusView from './StatusView';
import type { McData, McForm, SellPrice } from './settingsShared';

export type MinecraftView = 'status' | 'setup' | 'logs' | 'lobby' | 'currency' | 'members';

const VIEW_HEADER: Record<MinecraftView, { title: string; subtitle: string }> = {
  status: { title: '接続状況', subtitle: '統合版サーバー（BDS）・アドオン・ログ送信・通貨連携の状態と、オンラインのプレイヤー' },
  setup: { title: 'APIキー・導入', subtitle: 'マイクラ連携のON/OFF、APIキーの発行とアドオンの導入手順' },
  logs: { title: 'ログ送信設定', subtitle: 'ワールド参加・退出ログとマイクラ内取引ログを送信するDiscordチャンネル' },
  currency: { title: '通貨・取引設定', subtitle: 'マイクラ内通貨（＝鯖内通貨）の送金・アイテム売却と売却価格' },
  lobby: { title: 'ロビー設定', subtitle: '情報端末の「ロビーへテレポート」の行き先（X・Y・Z座標）' },
  members: { title: 'マイクラメンバー一覧', subtitle: 'マイクラのプレイヤー名とDiscordアカウントがきちんと紐付いているか・ロール・OPの状態' },
};

/**
 * サイドバーの「マイクラ連携の設定」グループの各画面。
 * 同じデータ（GET /api/guilds/[guild_id]/minecraft）を読み、view ごとに表示する部分を変える。
 */
export default function MinecraftSettings({ guildId, view }: { guildId: string; view: MinecraftView }) {
  const [data, setData] = useState<McData | null>(null);
  const [channels, setChannels] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const [origin, setOrigin] = useState('');

  const [form, setForm] = useState<McForm>({
    is_enabled: true,
    join_leave_channel_id: '',
    trade_log_channel_id: '',
    allow_pay: true,
    allow_sell: true,
    allow_market: true,
    sell_prices: [] as { item: string; label: string; price: string }[],
    lobby_enabled: false,
    lobby_x: '',
    lobby_y: '',
    lobby_z: '',
    lobby_dimension: 'minecraft:overworld',
  });

  const load = useCallback(
    async (initial = false) => {
      try {
        const res = await fetch(`/api/guilds/${guildId}/minecraft`, { cache: 'no-store' });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
        setData(d);
        if (initial && d.settings) {
          setForm({
            is_enabled: d.settings.is_enabled,
            join_leave_channel_id: d.settings.join_leave_channel_id || '',
            trade_log_channel_id: d.settings.trade_log_channel_id || '',
            allow_pay: d.settings.allow_pay,
            allow_sell: d.settings.allow_sell,
            allow_market: d.settings.allow_market !== false,
            sell_prices: (d.settings.sell_prices || []).map((p: SellPrice) => ({ item: p.item, label: p.label ?? '', price: String(p.price) })),
            lobby_enabled: !!d.settings.lobby,
            lobby_x: d.settings.lobby ? String(d.settings.lobby.x) : '',
            lobby_y: d.settings.lobby ? String(d.settings.lobby.y) : '',
            lobby_z: d.settings.lobby ? String(d.settings.lobby.z) : '',
            lobby_dimension: d.settings.lobby?.dimension ?? 'minecraft:overworld',
          });
        }
      } catch (e: any) {
        if (initial) toast.error(`読み込みに失敗しました: ${e.message}`);
      }
    },
    [guildId]
  );

  useEffect(() => {
    setOrigin(window.location.origin);
    Promise.all([
      fetch(`/api/guilds/${guildId}/channels`)
        .then((r) => (r.ok ? r.json() : []))
        .then((c) => Array.isArray(c) && setChannels(c.filter((x: any) => x.type === 0 || x.type === 5))),
      load(true),
    ]).finally(() => setLoading(false));
    // 接続状況は30秒ごとに取り直す
    const t = setInterval(() => load(false), 30_000);
    return () => clearInterval(t);
  }, [guildId, load]);

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch(`/api/guilds/${guildId}/minecraft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
    return d;
  };

  const handleSave = async () => {
    const coords = [form.lobby_x, form.lobby_y, form.lobby_z].map((v) => v.trim());
    if (form.lobby_enabled && coords.some((v) => v === '' || !Number.isFinite(Number(v)))) {
      toast.error('ロビーの座標は X・Y・Z すべてを数値で入力してください');
      return;
    }
    setSaving(true);
    try {
      const { lobby_enabled, lobby_x, lobby_y, lobby_z, lobby_dimension, ...rest } = form;
      await post({
        action: 'save',
        ...rest,
        lobby: lobby_enabled ? { x: Number(coords[0]), y: Number(coords[1]), z: Number(coords[2]), dimension: lobby_dimension } : null,
        sell_prices: form.sell_prices
          .filter((p) => p.item.trim())
          .map((p) => ({ item: p.item.trim(), label: p.label.trim(), price: Number(p.price) })),
      });
      toast.success('マイクラ連携の設定を保存しました（アドオンには次のハートビートで反映されます）');
      await load(true);
    } catch (e: any) {
      toast.error(`保存に失敗しました: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerate = async () => {
    if (data?.has_api_key && !confirm('APIキーを再発行しますか？\n今のキーは使えなくなるので、BDSの secrets.json も書き換える必要があります。')) return;
    try {
      const d = await post({ action: 'regenerate_key' });
      setIssuedKey(d.api_key);
      toast.success('APIキーを発行しました。この画面を閉じると二度と表示されません。');
      await load(false);
    } catch (e: any) {
      toast.error(`発行に失敗しました: ${e.message}`);
    }
  };

  const handleTestLog = async (channelId: string) => {
    if (!channelId) return toast.error('チャンネルを選択してください');
    try {
      await post({ action: 'test_log', channel_id: channelId });
      toast.success('テストメッセージを送信しました');
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => toast.success('コピーしました'),
      () => toast.error('コピーできませんでした')
    );
  };

  if (loading) return <div className="text-zinc-400 p-8">読み込み中...</div>;


  const saveButton = (
    <div className="pt-4 border-t border-zinc-800 flex justify-end">
      <button
        onClick={handleSave}
        disabled={saving}
        className="mecha-btn-sheen font-mecha bg-gradient-to-r from-cyan-700 to-cyan-900 hover:from-cyan-600 hover:to-cyan-800 disabled:opacity-50 text-white border border-cyan-600/40 px-6 py-3 rounded-lg font-bold flex items-center gap-2 text-sm"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        {saving ? '保存中...' : '設定を保存する'}
      </button>
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto pb-24 space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <PageHeader
          icon={Pickaxe}
          title={VIEW_HEADER[view].title}
          subtitle={VIEW_HEADER[view].subtitle}
          eyebrow="System // Minecraft Bridge"
          tone="cyan"
        />
        <button
          onClick={async () => {
            setRefreshing(true);
            await load(false);
            setRefreshing(false);
          }}
          className="font-tech text-xs text-zinc-400 hover:text-white flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> 状況を更新
        </button>
      </div>

      {view === 'status' && <StatusView data={data} channels={channels} />}

      {view === 'setup' && (
        <SetupView
          data={data}
          issuedKey={issuedKey}
          origin={origin}
          onRegenerate={handleRegenerate}
          copy={copy}
          form={form}
          setForm={setForm}
          saveButton={saveButton}
        />
      )}

      {view === 'logs' && (
        <LogsView form={form} setForm={setForm} channels={channels} handleTestLog={handleTestLog} saveButton={saveButton} />
      )}

      {view === 'currency' && <CurrencyView data={data} form={form} setForm={setForm} saveButton={saveButton} />}

      {view === 'lobby' && <LobbyView form={form} setForm={setForm} saveButton={saveButton} />}

      {view === 'members' && <MinecraftMembers guildId={guildId} />}
    </div>
  );
}
