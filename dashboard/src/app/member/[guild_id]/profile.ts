/** メンバー画面で使うプロフィールの型と、数値の表示 */
export interface LevelStat { level: number; xp: number; next_xp: number }
export interface Profile {
  guild: { id: string; name: string; icon: string | null };
  member: { id: string; display_name: string; avatar_url: string; joined_at: string | null };
  currency_name: string;
  allow_bot_transfer: boolean;
  stats: { balance: number; event_points: number; tc: LevelStat; vc: LevelStat };
  roles: MemberRole[];
  role_settings?: { new: RoleTag[]; sub: RoleTag[]; main: RoleTag[] };
  can_manage_admin?: boolean;
  can_manage_shop?: boolean;
  can_manage_gambling?: boolean;
  can_manage_eventer?: boolean;
  is_eventer?: boolean;
  can_view_events?: boolean;
  can_edit_events?: boolean;
}
export type RoleKind = 'new' | 'sub' | 'main' | 'downgrade' | 'violator';
export interface MemberRole {
  id: string;
  name: string;
  color: string | null;
  /** 付与日（分からないときは null） */
  granted_at: string | null;
  kind: RoleKind | null;
  /** ショップで購入して付いたロールなら、その商品名 */
  shop_item: string | null;
}

export interface RoleTag { id: string; name: string; color: string | null }
export type RoleSettings = { new: RoleTag[]; sub: RoleTag[]; main: RoleTag[] };

export const fmt = (n: number) => n.toLocaleString('ja-JP');
