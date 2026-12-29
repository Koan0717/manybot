// VCルーム・宿設定ページで使う既定値と定数。

/** 部屋の種類 → 利用時間 → 料金（保存された設定が無い項目はこの値）。 */
export const defaultPrices = {
  "宿": {
    "12": { price: 10000, duration_hours: 12 },
    "24": { price: 15000, duration_hours: 24 }
  },
  "高級宿": {
    "12": { price: 150000, duration_hours: 12 },
    "24": { price: 250000, duration_hours: 24 }
  },
  "カスタムVC": {
    "24": { price: 30000, duration_hours: 24 }
  },
  "ゲームVC": {
    "2": { price: 2000, duration_hours: 2 },
    "6": { price: 5000, duration_hours: 6 },
    "12": { price: 10000, duration_hours: 12 }
  },
  "賭博VC": {
    "6": { price: 5000, duration_hours: 6 },
    "12": { price: 10000, duration_hours: 12 }
  }
};

/** スイッチ類の既定値。 */
export const DEFAULT_TOGGLES = {
  ENABLE_PRICE_MAIN_SUB: false,
  ENABLE_PRICE_NEW_MEMBER: false,
  ENABLE_PRICE_DOWNGRADE: false,
  ENABLE_PRICE_VIOLATOR: false,
  ENABLE_FREE_INN_MAIN_SUB: false,
  DISABLE_12H_ROOMS: false,
  DISABLE_24H_ROOMS: false,
  DISABLE_12H_INN: false,
  DISABLE_24H_INN: false,
  DISABLE_12H_LUXURY: false,
  DISABLE_24H_LUXURY: false,
  DISABLE_2H_GAMEVC: false,
  DISABLE_6H_GAMEVC: false,
  DISABLE_12H_GAMEVC: false,
  DISABLE_6H_GAMBLEVC: false,
  DISABLE_12H_GAMBLEVC: false,
  ROOM_ACCESS_LOW_EVAL_INN_TEXT: true,
  ENABLE_GAME_VC_HOURLY: true,
  ROOM_STREAM_INN: true,
  ROOM_STREAM_LUXURY_INN: true,
  ROOM_STREAM_GAME_VC: true,
  ROOM_STREAM_GAMBLE_VC: true,
  ROOM_STREAM_CUSTOM_VC: true,
  ENABLE_INN_EXTRA_MEMBER: false,
};
export const DEFAULT_INN_EXTRA_MEMBER_PRICE = 1000;
export type RoomToggles = typeof DEFAULT_TOGGLES;

// カテゴリごとの「時間ボタンOFF」設定キーと実際の時間（一般宿・高級宿は12/24時間、ゲームVCは2/6/12時間、賭博VCは6/12時間）
export const durationCategories = [
  {
    key: 'inn',
    label: '一般宿',
    color: 'text-green-400',
    options: [
      { key: 'DISABLE_12H_INN', hours: 12 },
      { key: 'DISABLE_24H_INN', hours: 24 },
    ],
  },
  {
    key: 'luxury',
    label: '高級宿',
    color: 'text-purple-400',
    options: [
      { key: 'DISABLE_12H_LUXURY', hours: 12 },
      { key: 'DISABLE_24H_LUXURY', hours: 24 },
    ],
  },
  {
    key: 'game',
    label: 'ゲームVC',
    color: 'text-blue-400',
    options: [
      { key: 'DISABLE_2H_GAMEVC', hours: 2 },
      { key: 'DISABLE_6H_GAMEVC', hours: 6 },
      { key: 'DISABLE_12H_GAMEVC', hours: 12 },
    ],
  },
  {
    key: 'gamble',
    label: '賭博VC',
    color: 'text-orange-400',
    options: [
      { key: 'DISABLE_6H_GAMBLEVC', hours: 6 },
      { key: 'DISABLE_12H_GAMBLEVC', hours: 12 },
    ],
  },
] as const;
