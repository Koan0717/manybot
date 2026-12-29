'use client';
import { useState, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import { DoorOpen } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import { DEFAULT_INN_EXTRA_MEMBER_PRICE, DEFAULT_TOGGLES, defaultPrices, type RoomToggles } from './roomSettings';
import DurationButtonsSection from './DurationButtonsSection';
import PriceSection from './PriceSection';
import RolePriceSection from './RolePriceSection';
import PanelDeploySection from './PanelDeploySection';

export default function RoomsSettingsPage({ params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  
  const [prices, setPrices] = useState<any>(JSON.parse(JSON.stringify(defaultPrices)));
  const [channels, setChannels] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [toggles, setToggles] = useState<RoomToggles>({ ...DEFAULT_TOGGLES });
  const [innExtraMemberPrice, setInnExtraMemberPrice] = useState<number>(DEFAULT_INN_EXTRA_MEMBER_PRICE);
  
  const defaultRolePrices = {
    MAIN_SUB_MEMBER_ROLE: JSON.parse(JSON.stringify(defaultPrices)),
    NEW_MEMBER_ROLE: JSON.parse(JSON.stringify(defaultPrices)),
    DOWNGRADE_ROLE: JSON.parse(JSON.stringify(defaultPrices)),
    VIOLATOR_ROLE: JSON.parse(JSON.stringify(defaultPrices)),
  };
  const [rolePrices, setRolePrices] = useState<any>(defaultRolePrices);

  // Panel configuration states
  const defaultPanelConfigs = {
    inn: { allowTemp: true, allowMainSub: false, categoryId: '' },
    inn_combined: { allowTemp: true, allowMainSub: true, categoryId: '' },
    main_inn: { allowTemp: false, allowMainSub: true, categoryId: '' },
    luxury_inn_single: { allowTemp: true, allowMainSub: true, categoryId: '' },
    main_luxury_inn: { allowTemp: false, allowMainSub: true, categoryId: '' }
  };
  const [panelConfigs, setPanelConfigs] = useState<any>(defaultPanelConfigs);
  const [expandedPanels, setExpandedPanels] = useState<{ [key: string]: boolean }>({});

  // Panel deployment states
  const [selectedChannels, setSelectedChannels] = useState<{ [key: string]: string }>({});
  const [deploying, setDeploying] = useState<{ [key: string]: boolean }>({});

  useEffect(() => {
    Promise.all([
      fetch(`/api/guilds/${guildId}/rooms`).then(res => res.ok ? res.json() : {}),
      fetch(`/api/guilds/${guildId}/channels`).then(res => res.ok ? res.json() : [])
    ]).then(([roomsData, channelsData]: [any, any]) => {
      if (roomsData.ROOM_PRICES) {
        // Merge with defaults to ensure all keys exist
        const merged = JSON.parse(JSON.stringify(defaultPrices));
        for (const [rt, durObj] of Object.entries(roomsData.ROOM_PRICES)) {
          if (merged[rt]) {
            for (const [dur, data] of Object.entries(durObj as any)) {
              if (merged[rt][dur]) {
                merged[rt][dur] = data;
              }
            }
          }
        }
        setPrices(merged);
      }
      
      if (roomsData.toggles) {
        setToggles(prev => ({ ...prev, ...roomsData.toggles }));
      }
      if (typeof roomsData.INN_EXTRA_MEMBER_PRICE === 'number' && roomsData.INN_EXTRA_MEMBER_PRICE >= 0) {
        setInnExtraMemberPrice(roomsData.INN_EXTRA_MEMBER_PRICE);
      }
      if (roomsData.roomPanelConfigs) {
        setPanelConfigs((prev: any) => ({ ...prev, ...roomsData.roomPanelConfigs }));
      }
      if (roomsData.role_prices) {
        const mergedRolePrices = JSON.parse(JSON.stringify(defaultRolePrices));
        for (const rp of roomsData.role_prices) {
          if (mergedRolePrices[rp.role_key] && mergedRolePrices[rp.role_key][rp.room_type] && mergedRolePrices[rp.role_key][rp.room_type][rp.duration]) {
            mergedRolePrices[rp.role_key][rp.room_type][rp.duration].price = rp.price;
          }
        }
        setRolePrices(mergedRolePrices);
      }
      if (!channelsData.error && Array.isArray(channelsData)) {
        setChannels(channelsData);
      }
    }).catch(err => {
      console.error(err);
      setError('データの取得に失敗しました');
    }).finally(() => {
      setLoading(false);
    });
  }, [guildId]);

  const handleSavePrices = async () => {
    setSaving(true);
    setError(null);
    try {
      const flattenedRolePrices = [];
      for (const [roleKey, roomTypes] of Object.entries(rolePrices)) {
        for (const [roomType, durations] of Object.entries(roomTypes as any)) {
          for (const [duration, data] of Object.entries(durations as any)) {
            flattenedRolePrices.push({
              role_key: roleKey,
              room_type: roomType,
              duration: parseInt(duration),
              price: (data as any).price
            });
          }
        }
      }

      const res = await fetch(`/api/guilds/${guildId}/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', ROOM_PRICES: prices, toggles, role_prices: flattenedRolePrices, ROOM_PANEL_CONFIGS: panelConfigs, INN_EXTRA_MEMBER_PRICE: innExtraMemberPrice })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        const msg = data.error || '保存に失敗しました';
        setError(`価格設定の保存に失敗しました: ${msg}`);
        toast.error(`保存に失敗しました: ${msg}`);
        return;
      }
      toast.success('価格設定を保存しました');
    } catch (err: any) {
      console.error(err);
      const msg = err?.message || String(err);
      setError(`価格設定の保存に失敗しました: ${msg}`);
      toast.error(`保存に失敗しました: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeployPanel = async (panelType: string) => {
    const channelId = selectedChannels[panelType];
    if (!channelId) {
      toast('設置先のチャンネルを選択してください');
      return;
    }

    setDeploying(prev => ({ ...prev, [panelType]: true }));
    try {
      const res = await fetch(`/api/guilds/${guildId}/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'deploy_panel', channel_id: channelId, panel_type: panelType })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        const msg = data.error || '設置に失敗しました';
        toast.error(`パネルの設置リクエストに失敗しました: ${msg}`);
        return;
      }
      toast.success('Botにパネル設置をリクエストしました！数秒以内にDiscordにパネルが送信されます。');
    } catch (err: any) {
      console.error(err);
      const msg = err?.message || String(err);
      toast.error(`パネルの設置リクエストに失敗しました: ${msg}`);
    } finally {
      setDeploying(prev => ({ ...prev, [panelType]: false }));
    }
  };

  const handleRolePriceChange = (roleKey: string, roomType: string, duration: string, newPrice: string) => {
    setRolePrices((prev: any) => ({
      ...prev,
      [roleKey]: {
        ...prev[roleKey],
        [roomType]: {
          ...prev[roleKey][roomType],
          [duration]: {
            ...prev[roleKey][roomType][duration],
            price: parseInt(newPrice) || 0
          }
        }
      }
    }));
  };

  const handlePriceChange = (roomType: string, duration: string, newPrice: string) => {
    setPrices((prev: any) => ({
      ...prev,
      [roomType]: {
        ...prev[roomType],
        [duration]: {
          ...prev[roomType][duration],
          price: parseInt(newPrice) || 0
        }
      }
    }));
  };

  const handleDurationToggle = (keys: readonly string[], targetKey: string, checked: boolean) => {
    if (checked) {
      const otherKeys = keys.filter(k => k !== targetKey);
      const allOthersOff = otherKeys.every(k => Boolean((toggles as any)[k]));
      if (allOthersOff) {
        const msg = keys.length === 2
          ? '両方をOFFにすることは出来ません。もう一方のOFF設定を解除しました。'
          : 'すべてをOFFにすることは出来ません。他のOFF設定を解除しました。';
        toast(msg, { icon: '⚠️' });
        const patch: Record<string, boolean> = { [targetKey]: true };
        for (const k of otherKeys) patch[k] = false;
        setToggles(prev => ({ ...prev, ...patch }));
      } else {
        setToggles(prev => ({ ...prev, [targetKey]: true }));
      }
    } else {
      setToggles(prev => ({ ...prev, [targetKey]: false }));
    }
  };

  const textChannels = channels.filter(c => c.type === 0);
  const categoryChannels = channels.filter(c => c.type === 4);

  if (loading) return <div className="text-zinc-400">読み込み中...</div>;

  return (
    <div className="max-w-5xl mx-auto pb-20">
      <PageHeader icon={DoorOpen} title="VCルーム・宿設定" subtitle="宿泊VCの種類・価格・入室条件を管理します" guildId={guildId} healthKey="rooms" />

      {error && (
        <div className="bg-red-500/20 border border-red-500 text-red-100 px-4 py-3 rounded mb-6">
          {error}
        </div>
      )}

      <DurationButtonsSection toggles={toggles} saving={saving} handleSavePrices={handleSavePrices} handleDurationToggle={handleDurationToggle} />

      <PriceSection
        prices={prices}
        saving={saving}
        handleSavePrices={handleSavePrices}
        handlePriceChange={handlePriceChange}
        toggles={toggles}
        setToggles={setToggles}
        innExtraMemberPrice={innExtraMemberPrice}
        setInnExtraMemberPrice={setInnExtraMemberPrice}
      />

      <RolePriceSection toggles={toggles} setToggles={setToggles} rolePrices={rolePrices} handleRolePriceChange={handleRolePriceChange} />

      <PanelDeploySection
        panelConfigs={panelConfigs} setPanelConfigs={setPanelConfigs}
        expandedPanels={expandedPanels} setExpandedPanels={setExpandedPanels}
        selectedChannels={selectedChannels} setSelectedChannels={setSelectedChannels} deploying={deploying}
        textChannels={textChannels} categoryChannels={categoryChannels}
        toggles={toggles} setToggles={setToggles} saving={saving}
        handleSavePrices={handleSavePrices} handleDeployPanel={handleDeployPanel}
      />
    </div>
  );
}
