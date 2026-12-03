import type React from 'react';
import { Server, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';

export interface SellPrice {
  item: string;
  price: number;
  label?: string;
}

export interface McData {
  configured: boolean;
  has_api_key: boolean;
  settings: {
    is_enabled: boolean;
    join_leave_channel_id: string;
    trade_log_channel_id: string;
    allow_pay: boolean;
    allow_sell: boolean;
    allow_market: boolean;
    lobby: { x: number; y: number; z: number; dimension: string } | null;
    sell_prices: SellPrice[];
    api_key_hint: string | null;
  } | null;
  status: {
    online: boolean;
    server_name: string | null;
    addon_version: string | null;
    addon_info: Record<string, any>;
    online_players: string[];
    max_players: number | null;
    last_heartbeat_at: string | null;
    last_event_at: string | null;
  } | null;
  latest_addon_version: string;
  currency_name: string;
  links: { user_id: string; mc_name: string; linked_at: string; display_name: string | null }[];
  events: { id: string; kind: string; mc_name: string; created_at: string }[];
  transactions: {
    id: string;
    user_id: string;
    mc_name: string;
    kind: string;
    amount: string;
    detail: string | null;
    balance_after: string | null;
    created_at: string;
  }[];
  listings: {
    id: string;
    seller_user_id: string;
    seller_mc_name: string;
    item: string;
    quantity: number;
    unit_price: number;
    created_at: string;
  }[];
}

/** 画面で編集中の設定（座標・価格は入力欄の文字のまま持つ） */
export interface McForm {
  is_enabled: boolean;
  join_leave_channel_id: string;
  trade_log_channel_id: string;
  allow_pay: boolean;
  allow_sell: boolean;
  allow_market: boolean;
  sell_prices: { item: string; label: string; price: string }[];
  lobby_enabled: boolean;
  lobby_x: string;
  lobby_y: string;
  lobby_z: string;
  lobby_dimension: string;
}
export type SetForm = React.Dispatch<React.SetStateAction<McForm>>;

export const KIND_LABEL: Record<string, string> = {
  sell: 'アイテム売却',
  pay_out: '送金（送った）',
  pay_in: '送金（受け取った）',
  adjust: 'アドオンからの増減',
  market_sell: 'マーケットで売れた',
  market_buy: 'マーケットで購入',
};

export type Level = 'ok' | 'warn' | 'error' | 'off';

export const LEVEL_STYLE: Record<Level, { text: string; border: string; Icon: typeof CheckCircle2 }> = {
  ok: { text: 'text-green-400', border: 'border-green-900/50', Icon: CheckCircle2 },
  warn: { text: 'text-amber-400', border: 'border-amber-900/50', Icon: AlertTriangle },
  error: { text: 'text-red-400', border: 'border-red-900/50', Icon: XCircle },
  off: { text: 'text-zinc-500', border: 'border-zinc-800', Icon: XCircle },
};

export function StatusCard({ icon: Icon, title, level, value, detail }: { icon: typeof Server; title: string; level: Level; value: string; detail?: string }) {
  const s = LEVEL_STYLE[level];
  return (
    <div className={`mecha-clip-sm bg-black/40 border ${s.border} p-4`}>
      <div className="flex items-center gap-2 font-tech text-xs text-zinc-500 mb-1.5">
        <Icon className="w-3.5 h-3.5" /> {title}
      </div>
      <div className={`text-sm font-semibold flex items-center gap-1.5 ${s.text}`}>
        <s.Icon className="w-4 h-4 flex-shrink-0" /> {value}
      </div>
      {detail && <div className="font-tech text-[11px] text-zinc-500 mt-1 break-words">{detail}</div>}
    </div>
  );
}

export function ago(iso: string | null): string {
  if (!iso) return 'なし';
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec}秒前`;
  if (sec < 3600) return `${Math.floor(sec / 60)}分前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}時間前`;
  return new Date(iso).toLocaleString('ja-JP');
}

export function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="relative inline-flex items-center cursor-pointer flex-shrink-0">
      <input type="checkbox" className="sr-only peer" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <div className="w-12 h-6 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-6 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-green-600"></div>
    </label>
  );
}
