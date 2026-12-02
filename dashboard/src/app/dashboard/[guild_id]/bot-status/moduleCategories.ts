import type { LucideIcon } from 'lucide-react';
import { Database, ShieldAlert, Zap, PhoneCall, Coins, ShoppingBag, Ticket, ScrollText, UserCheck, SlidersHorizontal, DoorOpen, ShieldOff, Timer, Trophy, ClipboardCheck, Dices, Gift, Terminal, UserPlus, LayoutPanelTop, Users } from 'lucide-react';

export interface ModuleItem {
  /** 診断結果（StatusData.modules）のキー */
  key: string;
  name: string;
  path: string;
  icon: LucideIcon;
  desc: string;
}

/** 全設定モジュールのカテゴリ一覧（カードを押すと path の設定画面を開く） */
export function moduleCategories(guildId: string): { category: string; items: ModuleItem[] }[] {
  return [
    {
      category: '全般・基本設定',
      items: [
        {
          key: 'general',
          name: '基本・評価設定',
          path: `/dashboard/${guildId}`,
          icon: SlidersHorizontal,
          desc: '役職ロール設定・Botニックネーム・アイコン連携',
        },
      ],
    },
    {
      category: 'ボイスチャンネル機能',
      items: [
        {
          key: 'vc_triggers',
          name: '自動VCトリガー',
          path: `/dashboard/${guildId}/vc-triggers`,
          icon: Zap,
          desc: '入室時の一時ボイスチャンネル自動作成・管理',
        },
        {
          key: 'call_board',
          name: '通話募集掲示板',
          path: `/dashboard/${guildId}/call-board`,
          icon: PhoneCall,
          desc: 'ワンクリック通話募集とマッチングVC作成',
        },
        {
          key: 'vc_coins',
          name: 'VCコイン獲得制限',
          path: `/dashboard/${guildId}/vc-coins`,
          icon: Timer,
          desc: 'ボイスチャンネル滞在時間に応じた自動通貨付与',
        },
        {
          key: 'rooms',
          name: 'VCルーム設定',
          path: `/dashboard/${guildId}/rooms`,
          icon: DoorOpen,
          desc: '一般宿・高級宿・ゲームVC等の価格・時間設定',
        },
        {
          key: 'room_access',
          name: '評価落ちVCアクセス制御',
          path: `/dashboard/${guildId}/room-access`,
          icon: ShieldOff,
          desc: '評価落ち・違反者ロールの部屋閲覧・接続制限',
        },
      ],
    },
    {
      category: 'エンゲージメント・経済',
      items: [
        {
          key: 'shop',
          name: 'ショップ設定',
          path: `/dashboard/${guildId}/shop`,
          icon: ShoppingBag,
          desc: '獲得ポイントで購入可能なアイテム・ロール販売',
        },
        {
          key: 'tickets',
          name: 'チケット設定',
          path: `/dashboard/${guildId}/tickets`,
          icon: Ticket,
          desc: '問い合わせ・面接等の個別チケットチャンネル作成',
        },
        {
          key: 'rank',
          name: 'ランク設定',
          path: `/dashboard/${guildId}/rank`,
          icon: Trophy,
          desc: 'テキスト/VCの活動量に応じたランクアップ制御',
        },
        {
          key: 'eval_sheet',
          name: '評価関連設定',
          path: `/dashboard/${guildId}/eval-sheet`,
          icon: ClipboardCheck,
          desc: '評価シート・フォーラム投稿・自動生成連携',
        },
        {
          key: 'economy',
          name: '経済・レベリング設定',
          path: `/dashboard/${guildId}/economy`,
          icon: Coins,
          desc: 'ユーザーコイン残高・経験値・送金管理',
        },
        {
          key: 'gambling',
          name: 'ギャンブル設定',
          path: `/dashboard/${guildId}/gambling`,
          icon: Dices,
          desc: 'カジノゲーム・賭博VCの配当・ルール設定',
        },
        {
          key: 'level_rewards',
          name: 'レベル到達報酬',
          path: `/dashboard/${guildId}/level-rewards`,
          icon: Gift,
          desc: 'レベルアップ時に自動付与されるロール・コイン',
        },
      ],
    },
    {
      category: '運用・モデレーション',
      items: [
        {
          key: 'antigrief',
          name: '荒らし対策設定',
          path: `/dashboard/${guildId}/antigrief`,
          icon: ShieldAlert,
          desc: '連投スパム・不正操作の自動検知とミュート処理',
        },
        {
          key: 'commands',
          name: 'コマンド設定',
          path: `/dashboard/${guildId}/commands`,
          icon: Terminal,
          desc: 'スラッシュコマンドの有効/無効・権限管理',
        },
        {
          key: 'logs',
          name: 'ログ出力設定',
          path: `/dashboard/${guildId}/logs`,
          icon: ScrollText,
          desc: 'VC入退室・メッセージ削除等のDiscord監査ログ',
        },
        {
          key: 'interviewer',
          name: '面接官設定',
          path: `/dashboard/${guildId}/interviewer`,
          icon: UserCheck,
          desc: '面接ログ記録および合否判定ロールの付与管理',
        },
        {
          key: 'self_intro_role',
          name: '条件ロール付与設定',
          path: `/dashboard/${guildId}/self-intro-role`,
          icon: UserPlus,
          desc: '自己紹介投稿時の自動ロール付与・リアクションロール',
        },
        {
          key: 'other_panels',
          name: 'その他パネル設定',
          path: `/dashboard/${guildId}/other-panels`,
          icon: LayoutPanelTop,
          desc: '各種問い合わせ・追加機能パネルの設置',
        },
      ],
    },
    {
      category: 'システム・セキュリティ',
      items: [
        {
          key: 'database',
          name: 'データベース設定',
          path: `/dashboard/${guildId}/database`,
          icon: Database,
          desc: 'サーバー専用Supabase DBの接続・独立管理',
        },
        {
          key: 'accounts',
          name: 'アカウント設定',
          path: `/dashboard/${guildId}/accounts`,
          icon: Users,
          desc: 'ダッシュボード管理者の追加・権限ロール管理',
        },
      ],
    },
  ];
}
