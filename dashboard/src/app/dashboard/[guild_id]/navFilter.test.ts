import { describe, expect, it } from 'vitest';
import { filterNavGroups, isMinecraftDashboardPath, isRpgDashboardPath, type GroupedNavGroup } from './navFilter';

const GROUPS: GroupedNavGroup[] = [
  {
    group: '評価鯖',
    groupLabel: '評価鯖の設定',
    sections: [
      {
        section: '全般',
        items: [{ label: '基本・評価設定', path: '/dashboard/55', roles: ['admin', 'subadmin'] }],
      },
      {
        section: 'エンゲージメント',
        items: [{ label: 'ショップ設定', path: '/dashboard/55/shop', roles: ['admin', 'shop', 'subadmin'] }],
      },
    ],
  },
  {
    group: 'マイクラ',
    groupLabel: 'マイクラ連携の設定',
    sections: [
      {
        section: 'マイクラシステム',
        items: [{ label: '接続状況', path: '/dashboard/55/minecraft', roles: ['admin', 'subadmin'] }],
      },
    ],
  },
  {
    group: 'RPG',
    groupLabel: 'RPGゲームの設定',
    sections: [
      {
        section: 'RPGゲーム',
        items: [
          { label: 'RPG設定', path: '/dashboard/55/rpg', roles: ['admin', 'subadmin'] },
          { label: 'RPGキャラクター設定', path: '/dashboard/55/rpg/characters', roles: ['admin', 'subadmin'] },
          { label: 'RPGプレイヤー一覧', path: '/dashboard/55/rpg/players', roles: ['admin', 'subadmin'] },
          { label: 'RPG品物', path: '/dashboard/55/rpg/items', roles: ['admin', 'subadmin'] },
          { label: 'RPGサーバーショップ', path: '/dashboard/55/rpg/shop', roles: ['admin', 'shop', 'subadmin'] },
          { label: 'RPGイベント報酬', path: '/dashboard/55/rpg/events', roles: ['admin', 'subadmin'] },
          { label: 'RPG工房レシピ', path: '/dashboard/55/rpg/recipes', roles: ['admin', 'subadmin'] },
          { label: 'RPG市場と従業員の記録', path: '/dashboard/55/rpg/market', roles: ['admin', 'subadmin'] },
        ],
      },
    ],
  },
  {
    group: 'その他',
    groupLabel: 'その他の設定',
    sections: [
      {
        section: 'システム',
        items: [
          { label: 'アカウント設定', path: '/dashboard/55/accounts', roles: ['admin'] },
          { label: 'データベース設定', path: '/dashboard/55/database', roles: ['admin', 'subadmin'] },
        ],
      },
    ],
  },
];

const labelsOf = (groups: GroupedNavGroup[]) => groups.flatMap((g) => g.sections.flatMap((s) => s.items.map((i) => i.label)));

describe('navFilter', () => {
  it('RPG / マイクラのパス判定', () => {
    expect(isRpgDashboardPath('/dashboard/55/rpg', '55')).toBe(true);
    expect(isRpgDashboardPath('/dashboard/55/rpg/items', '55')).toBe(true);
    expect(isRpgDashboardPath('/dashboard/55/rpg2', '55')).toBe(false);
    expect(isMinecraftDashboardPath('/dashboard/55/minecraft', '55')).toBe(true);
    expect(isMinecraftDashboardPath('/dashboard/55/minecraft/logs', '55')).toBe(true);
    expect(isMinecraftDashboardPath('/dashboard/55/minecraft2', '55')).toBe(false);
  });

  it('全体管理者: 通常ページではマイクラとRPGゲームを出さない', () => {
    const res = filterNavGroups(GROUPS, {
      pathname: '/dashboard/55',
      guildId: '55',
      isSubAccount: false,
      userRole: 'admin',
      rpgEnabled: true,
    });
    expect(res.map((g) => g.group)).toEqual(['評価鯖', 'その他']);
    expect(labelsOf(res)).toContain('アカウント設定');
  });

  it('全体管理者: RPGエリアではrpgEnabledがfalseでもRPGゲームのみ出す', () => {
    const res = filterNavGroups(GROUPS, {
      pathname: '/dashboard/55/rpg/items',
      guildId: '55',
      isSubAccount: false,
      userRole: 'admin',
      rpgEnabled: false,
    });
    expect(res.map((g) => g.group)).toEqual(['RPG']);
    expect(res[0].groupLabel).toBe('RPGゲームの設定');
    expect(res[0].sections[0].section).toBe('RPGゲーム');
    expect(labelsOf(res)).toHaveLength(8);
  });

  it('全体管理者: マイクラエリアではマイクラのみ出す', () => {
    const res = filterNavGroups(GROUPS, {
      pathname: '/dashboard/55/minecraft',
      guildId: '55',
      isSubAccount: false,
      userRole: 'admin',
      rpgEnabled: true,
    });
    expect(res.map((g) => g.group)).toEqual(['マイクラ']);
  });

  it('運営(subadmin): RPGがONなら通常項目に加えてRPGゲームの8項目を出す（admin専用は出さない）', () => {
    const res = filterNavGroups(GROUPS, {
      pathname: '/dashboard/55',
      guildId: '55',
      isSubAccount: true,
      userRole: 'subadmin',
      rpgEnabled: true,
    });
    expect(res.map((g) => g.group)).toEqual(['評価鯖', 'マイクラ', 'RPG', 'その他']);
    const rpgGroup = res.find((g) => g.group === 'RPG')!;
    expect(rpgGroup.sections[0].items).toHaveLength(8);
    expect(labelsOf(res)).not.toContain('アカウント設定');
  });

  it('運営(subadmin): RPGがOFFならRPGゲームのカテゴリーと項目を出さない', () => {
    const res = filterNavGroups(GROUPS, {
      pathname: '/dashboard/55',
      guildId: '55',
      isSubAccount: true,
      userRole: 'subadmin',
      rpgEnabled: false,
    });
    expect(res.map((g) => g.group)).toEqual(['評価鯖', 'マイクラ', 'その他']);
    expect(labelsOf(res)).not.toContain('RPG設定');
  });

  it('gambling ロールはRPGがONでもRPGゲームを出さない', () => {
    const res = filterNavGroups(GROUPS, {
      pathname: '/dashboard/55',
      guildId: '55',
      isSubAccount: true,
      userRole: 'gambling',
      rpgEnabled: true,
    });
    expect(res.some((g) => g.group === 'RPG')).toBe(false);
  });

  it('shop ロールはRPGがONのときだけ RPGサーバーショップ を出す', () => {
    const on = filterNavGroups(GROUPS, {
      pathname: '/dashboard/55/shop',
      guildId: '55',
      isSubAccount: true,
      userRole: 'shop',
      rpgEnabled: true,
    });
    expect(labelsOf(on)).toEqual(['ショップ設定', 'RPGサーバーショップ']);

    const off = filterNavGroups(GROUPS, {
      pathname: '/dashboard/55/shop',
      guildId: '55',
      isSubAccount: true,
      userRole: 'shop',
      rpgEnabled: false,
    });
    expect(labelsOf(off)).toEqual(['ショップ設定']);
  });
});
