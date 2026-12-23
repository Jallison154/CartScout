import { Platform, useColorScheme } from 'react-native';
import type { Category } from '@cartscout/shared';

const light = {
  bg: '#F6F7F2',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF1EA',
  border: 'rgba(23, 33, 27, 0.10)',
  borderStrong: 'rgba(23, 33, 27, 0.18)',
  text: '#17211B',
  textMuted: '#5B675F',
  textFaint: '#8E998F',
  primary: '#1F6F4A',
  primaryPressed: '#185A3C',
  primarySoft: '#DDEEE3',
  onPrimary: '#FFFFFF',
  savings: '#16804D',
  savingsSoft: '#DCF3E5',
  warning: '#A15C07',
  warningSoft: '#FCEFD9',
  danger: '#C2352B',
  dangerSoft: '#FBE3E1',
  overlay: 'rgba(10, 16, 12, 0.45)',
  checkbox: '#1F6F4A',
};

type Palette = typeof light;

const dark: Palette = {
  bg: '#0E1411',
  surface: '#161E19',
  surfaceAlt: '#1D2721',
  border: 'rgba(230, 240, 233, 0.10)',
  borderStrong: 'rgba(230, 240, 233, 0.18)',
  text: '#EAF1EC',
  textMuted: '#A3B1A7',
  textFaint: '#6E7D73',
  primary: '#4CC38A',
  primaryPressed: '#3BA874',
  primarySoft: '#1C3A2A',
  onPrimary: '#06140C',
  savings: '#5AD39A',
  savingsSoft: '#163A27',
  warning: '#F0B254',
  warningSoft: '#3A2A12',
  danger: '#FF7B70',
  dangerSoft: '#3D1A17',
  overlay: 'rgba(0, 0, 0, 0.6)',
  checkbox: '#4CC38A',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;

export const font = {
  /** Rounded system face on iOS gives the brand a friendly feel without bundling fonts. */
  display: Platform.select({ ios: 'ui-rounded', web: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif', default: undefined }),
  body: Platform.select({ web: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', default: undefined }),
};

export type Theme = { c: Palette; dark: boolean };

export function useTheme(): Theme {
  const scheme = useColorScheme();
  return scheme === 'dark' ? { c: dark, dark: true } : { c: light, dark: false };
}

/** Each aisle gets an icon + tint so a long list scans quickly. */
export const CATEGORY_META: Record<Category, { icon: string; tint: string }> = {
  Produce: { icon: 'leaf', tint: '#3FA34D' },
  'Meat & Seafood': { icon: 'fish', tint: '#D2553F' },
  'Dairy & Eggs': { icon: 'egg', tint: '#D9A21B' },
  Bakery: { icon: 'cafe', tint: '#B7793A' },
  Deli: { icon: 'restaurant', tint: '#C2577A' },
  Pantry: { icon: 'file-tray-stacked', tint: '#8A6D3B' },
  Frozen: { icon: 'snow', tint: '#3C8DD6' },
  Beverages: { icon: 'wine', tint: '#7B5BD6' },
  Snacks: { icon: 'pizza', tint: '#E07B24' },
  Household: { icon: 'home', tint: '#5A7A8C' },
  'Personal Care': { icon: 'sparkles', tint: '#C25BB5' },
  'Baby & Pet': { icon: 'paw', tint: '#9B7A5A' },
  Other: { icon: 'pricetag', tint: '#7D8A80' },
};
