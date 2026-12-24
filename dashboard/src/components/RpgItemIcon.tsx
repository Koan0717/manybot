'use client';

import type { RpgItemDef } from '@/lib/rpg/items';

type IconKind =
  | 'sword'
  | 'staff'
  | 'spear'
  | 'axe'
  | 'dagger'
  | 'armor'
  | 'robe'
  | 'cloak'
  | 'shield'
  | 'ring'
  | 'necklace'
  | 'crown'
  | 'monocle'
  | 'potion'
  | 'scroll'
  | 'torch'
  | 'rope'
  | 'bell'
  | 'gem'
  | 'tome'
  | 'title'
  | 'material';

function detectKind(item: Pick<RpgItemDef, 'id' | 'name' | 'type'>): IconKind {
  const s = `${item.id} ${item.name}`.toLowerCase();
  if (item.type === 'tome') return 'tome';
  if (item.type === 'title') return 'title';
  if (item.type === 'weapon') {
    if (/staff|wand|杖/.test(s)) return 'staff';
    if (/spear|lance|槍/.test(s)) return 'spear';
    if (/axe|斧/.test(s)) return 'axe';
    if (/dagger|短剣/.test(s)) return 'dagger';
    return 'sword';
  }
  if (item.type === 'armor') {
    if (/robe|ローブ/.test(s)) return 'robe';
    if (/cloak|coat|外套|コート/.test(s)) return 'cloak';
    return 'armor';
  }
  if (item.type === 'accessory') {
    if (/shield|盾/.test(s)) return 'shield';
    if (/crown|冠/.test(s)) return 'crown';
    if (/necklace|首飾り/.test(s)) return 'necklace';
    if (/monocle|単眼鏡/.test(s)) return 'monocle';
    return 'ring';
  }
  if (item.type === 'consumable') {
    if (/scroll|seal|巻物|決戦印/.test(s)) return 'scroll';
    if (/torch|松明/.test(s)) return 'torch';
    if (/rope|縄/.test(s)) return 'rope';
    if (/bell|鈴/.test(s)) return 'bell';
    if (/orb|prism|玉|プリズム/.test(s)) return 'gem';
    return 'potion';
  }
  if (/crystal|gem|欠片|結晶|魔石|orb/.test(s)) return 'gem';
  return 'material';
}

function ItemSvg({ kind, color }: { kind: IconKind; color: string }) {
  const common = {
    viewBox: '0 0 64 64',
    className: 'w-full h-full drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]',
    fill: 'none',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (kind) {
    case 'sword':
      return (
        <svg {...common}>
          <path d="M16 48L44 20L49 15L49 20L21 48Z" fill={color} stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.5" />
          <path d="M14 40L24 50" stroke="#e4e4e7" strokeWidth="4" />
          <path d="M12 52L18 46" stroke="#a16207" strokeWidth="4.5" />
          <circle cx="11" cy="53" r="2.8" fill="#fbbf24" />
        </svg>
      );
    case 'staff':
      return (
        <svg {...common}>
          <path d="M15 52L42 22" stroke="#a16207" strokeWidth="4.5" />
          <path d="M39 19C38 12 45 8 50 13C55 18 51 25 44 24" stroke={color} strokeWidth="3" />
          <circle cx="45" cy="18" r="6" fill={color} stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.5" />
          <circle cx="43.5" cy="16.5" r="2" fill="#ffffff" fillOpacity="0.85" />
        </svg>
      );
    case 'spear':
      return (
        <svg {...common}>
          <path d="M12 52L45 19" stroke="#a16207" strokeWidth="3.5" />
          <path d="M40 16L54 10L48 24L44 20Z" fill={color} stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.5" />
        </svg>
      );
    case 'axe':
      return (
        <svg {...common}>
          <path d="M16 52L44 20" stroke="#92400e" strokeWidth="4.5" />
          <path d="M33 14C42 10 52 16 52 26C52 32 47 36 42 36L35 28Z" fill={color} stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.5" />
        </svg>
      );
    case 'dagger':
      return (
        <svg {...common}>
          <path d="M22 44L44 18L47 19L27 45Z" fill={color} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.5" />
          <path d="M18 39L29 48" stroke="#d4d4d8" strokeWidth="3.5" />
          <path d="M15 51L21 44" stroke="#713f12" strokeWidth="4" />
        </svg>
      );
    case 'armor':
      return (
        <svg {...common}>
          <path d="M20 14L27 11L32 16L37 11L44 14L50 23L43 27L42 50H22L21 27L14 23Z" fill={color} stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.8" />
          <path d="M32 16V49M22 31H42" stroke="#18181b" strokeOpacity="0.45" strokeWidth="2.2" />
        </svg>
      );
    case 'robe':
      return (
        <svg {...common}>
          <path d="M23 13L32 18L41 13L49 26L42 29L47 52H17L22 29L15 26Z" fill={color} stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.8" />
          <path d="M32 18L29 52M32 18L35 52" stroke="#fef08a" strokeOpacity="0.7" strokeWidth="1.8" />
        </svg>
      );
    case 'cloak':
      return (
        <svg {...common}>
          <path d="M22 14Q32 20 42 14L50 49Q32 56 14 49Z" fill={color} stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.8" />
          <circle cx="32" cy="18" r="3" fill="#fbbf24" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M32 10L50 17V33C50 44 41 51 32 55C23 51 14 44 14 33V17Z" fill={color} stroke="#ffffff" strokeOpacity="0.7" strokeWidth="2" />
          <path d="M32 16V49M20 31H44" stroke="#18181b" strokeOpacity="0.4" strokeWidth="2.5" />
        </svg>
      );
    case 'ring':
      return (
        <svg {...common}>
          <circle cx="32" cy="36" r="14" stroke={color} strokeWidth="6" />
          <circle cx="32" cy="36" r="14" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.5" />
          <path d="M26 20L32 11L38 20L32 25Z" fill={color} stroke="#ffffff" strokeOpacity="0.85" strokeWidth="1.5" />
        </svg>
      );
    case 'necklace':
      return (
        <svg {...common}>
          <path d="M18 16C18 33 46 33 46 16" stroke="#d4d4d8" strokeWidth="3" />
          <path d="M32 29L39 40L32 50L25 40Z" fill={color} stroke="#ffffff" strokeOpacity="0.8" strokeWidth="1.8" />
        </svg>
      );
    case 'crown':
      return (
        <svg {...common}>
          <path d="M12 44L16 20L26 32L32 16L38 32L48 20L52 44Z" fill={color} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.8" />
          <rect x="14" y="44" width="36" height="6" rx="2" fill={color} stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.5" />
        </svg>
      );
    case 'monocle':
      return (
        <svg {...common}>
          <circle cx="32" cy="28" r="14" fill={color} fillOpacity="0.28" stroke={color} strokeWidth="3.5" />
          <path d="M46 28C50 38 48 49 41 53" stroke="#fbbf24" strokeWidth="2.5" />
          <path d="M26 22L29 19" stroke="#ffffff" strokeOpacity="0.8" strokeWidth="2" />
        </svg>
      );
    case 'potion':
      return (
        <svg {...common}>
          <rect x="26" y="10" width="12" height="7" rx="2" fill="#a16207" stroke="#fde68a" strokeOpacity="0.6" strokeWidth="1.2" />
          <path d="M27 17H37V24L47 39C49 44 45 52 38 52H26C19 52 15 44 17 39L27 24Z" fill={color} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.8" />
          <path d="M24 38C25 34 29 33 32 34" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="2.5" />
        </svg>
      );
    case 'scroll':
      return (
        <svg {...common}>
          <rect x="18" y="14" width="28" height="36" rx="4" fill="#fef3c7" stroke={color} strokeWidth="2.8" />
          <rect x="15" y="12" width="34" height="7" rx="3" fill={color} />
          <rect x="15" y="45" width="34" height="7" rx="3" fill={color} />
          <path d="M24 27H40M24 33H37M24 39H34" stroke="#92400e" strokeWidth="2" strokeOpacity="0.75" />
        </svg>
      );
    case 'torch':
      return (
        <svg {...common}>
          <path d="M28 52L30 28H34L36 52Z" fill="#92400e" stroke="#f59e0b" strokeOpacity="0.5" strokeWidth="1.2" />
          <path d="M32 10C39 17 42 23 38 29C35 33 29 33 26 29C22 23 25 17 32 10Z" fill={color} stroke="#fef08a" strokeWidth="1.5" />
          <path d="M32 19C35 22 36 25 34 28C32 30 30 30 29 28C28 25 29 22 32 19Z" fill="#fef08a" />
        </svg>
      );
    case 'rope':
      return (
        <svg {...common}>
          <ellipse cx="32" cy="34" rx="18" ry="12" stroke={color} strokeWidth="5" />
          <ellipse cx="32" cy="27" rx="16" ry="10" stroke={color} strokeWidth="4.5" />
          <path d="M44 42L52 52" stroke={color} strokeWidth="4.5" />
        </svg>
      );
    case 'bell':
      return (
        <svg {...common}>
          <path d="M32 12C22 12 18 22 18 35L13 43H51L46 35C46 22 42 12 32 12Z" fill={color} stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.8" />
          <circle cx="32" cy="47" r="4" fill="#fbbf24" />
        </svg>
      );
    case 'gem':
      return (
        <svg {...common}>
          <path d="M32 10L48 24L42 50H22L16 24Z" fill={color} stroke="#ffffff" strokeOpacity="0.8" strokeWidth="1.8" />
          <path d="M32 10L28 26L42 50M32 10L36 26L22 50M16 24H48" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.4" />
        </svg>
      );
    case 'tome':
      return (
        <svg {...common}>
          <path d="M16 14C16 11 19 10 22 10H46V49H22C19 49 16 50 16 52Z" fill={color} stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.8" />
          <path d="M16 52H48V45H22C19 45 16 47 16 50" fill="#fef3c7" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.2" />
          <path d="M31 20L33 26L39 28L33 30L31 36L29 30L23 28L29 26Z" fill="#fef08a" />
        </svg>
      );
    case 'title':
      return (
        <svg {...common}>
          <path d="M32 10L38 24L53 26L42 36L45 51L32 43L19 51L22 36L11 26L26 24Z" fill={color} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.8" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M20 20L32 12L44 20L48 36L32 50L16 36Z" fill={color} stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.8" />
          <path d="M32 12V50M16 36L32 30L48 36" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="1.4" />
        </svg>
      );
  }
}

export default function RpgItemIcon({
  item,
  size = 'md',
}: {
  item: Pick<RpgItemDef, 'id' | 'name' | 'type' | 'color'>;
  size?: 'sm' | 'md' | 'lg';
}) {
  const kind = detectKind(item);
  const dim =
    size === 'sm' ? 'w-10 h-10 p-1.5 rounded-xl' : size === 'lg' ? 'w-28 h-28 p-4 rounded-2xl' : 'w-14 h-14 p-2 rounded-xl';
  return (
    <div
      className={`${dim} shrink-0 flex items-center justify-center border shadow-inner`}
      style={{
        background: `radial-gradient(circle at 30% 25%, ${item.color}44, ${item.color}18 65%, rgba(9,9,11,0.92))`,
        borderColor: `${item.color}66`,
      }}
    >
      <ItemSvg kind={kind} color={item.color || '#c9b8ff'} />
    </div>
  );
}
