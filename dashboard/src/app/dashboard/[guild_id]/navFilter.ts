export type NavGroupKey = '評価鯖' | '雑談鯖' | 'マイクラ' | 'RPG' | 'その他';

export interface NavItemLike {
  label: string;
  path: string;
  roles: string[];
}

export interface NavSectionLike<TItem extends NavItemLike = NavItemLike> {
  section: string;
  items: TItem[];
}

export interface GroupedNavGroup<TItem extends NavItemLike = NavItemLike> {
  group: NavGroupKey;
  groupLabel: string;
  sections: NavSectionLike<TItem>[];
}

export interface NavFilterOptions {
  pathname: string;
  guildId: string;
  isSubAccount: boolean;
  userRole: string | null;
  rpgEnabled: boolean;
}

export function isMinecraftDashboardPath(pathname: string, guildId: string): boolean {
  return pathname === `/dashboard/${guildId}/minecraft` || pathname.startsWith(`/dashboard/${guildId}/minecraft/`);
}

export function isRpgDashboardPath(pathname: string, guildId: string): boolean {
  return pathname === `/dashboard/${guildId}/rpg` || pathname.startsWith(`/dashboard/${guildId}/rpg/`);
}

/**
 * サイドバーに表示するグループ・セクション・項目を絞り込む。
 * - 全体管理者（!isSubAccount）: マイクラとRPGゲームは独立画面（RPGがOFFでも入れる）。
 * - 運営・サブアカウント（isSubAccount）: 通常の管理項目に加えて、RPG設定がONのサーバーだけRPGゲームを出す。
 */
export function filterNavGroups<TItem extends NavItemLike>(
  groupedNavGroups: GroupedNavGroup<TItem>[],
  opts: NavFilterOptions
): GroupedNavGroup<TItem>[] {
  const { pathname, guildId, isSubAccount, userRole, rpgEnabled } = opts;
  const isMinecraftArea = isMinecraftDashboardPath(pathname, guildId);
  const isRpgArea = isRpgDashboardPath(pathname, guildId);
  const areaGroup = isMinecraftArea ? 'マイクラ' : isRpgArea ? 'RPG' : null;

  return groupedNavGroups
    .filter((g) => {
      if (!isSubAccount) {
        return areaGroup ? g.group === areaGroup : g.group !== 'マイクラ' && g.group !== 'RPG';
      }
      return g.group !== 'RPG' || rpgEnabled;
    })
    .map((g) => ({
      ...g,
      sections: g.sections
        .map((section) => ({
          ...section,
          items: userRole ? section.items.filter((item) => item.roles.includes(userRole)) : section.items,
        }))
        .filter((section) => section.items.length > 0),
    }))
    .filter((g) => g.sections.length > 0);
}
