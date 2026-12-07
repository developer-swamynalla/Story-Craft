import { effect, Injectable, inject, signal } from '@angular/core';
import { NavAccent, SettingsService, ThemePalette } from '../data/settings';
import { isNativeApp, SystemBars } from '../platform/platform';

/** Accent colours for one palette, in light and dark form (same values as the app's Theme.kt). */
interface Accent { light: string; lightContainer: string; onLightContainer: string; dark: string; darkContainer: string; onDarkContainer: string; }
const ACCENTS: Record<ThemePalette, Accent> = {
  EMERALD: { light: '#0E7C5A', lightContainer: '#CFF3E3', onLightContainer: '#00382A', dark: '#4FD8A4', darkContainer: '#0B4D39', onDarkContainer: '#B4F4DA' },
  GOLD: { light: '#8A6A1F', lightContainer: '#F5E3B0', onLightContainer: '#2B2006', dark: '#D4AF37', darkContainer: '#4A3B12', onDarkContainer: '#F3DD9A' },
  SAPPHIRE: { light: '#1F5FBF', lightContainer: '#D8E4FF', onLightContainer: '#001A43', dark: '#8AB4FF', darkContainer: '#1A3A73', onDarkContainer: '#D8E4FF' },
  RUBY: { light: '#B02A47', lightContainer: '#FFD9DF', onLightContainer: '#400012', dark: '#FF8FA6', darkContainer: '#6B1A2C', onDarkContainer: '#FFD9DF' },
  VIOLET: { light: '#6A4BC4', lightContainer: '#E6DEFF', onLightContainer: '#21005D', dark: '#C3B2FF', darkContainer: '#41307E', onDarkContainer: '#E6DEFF' },
  SLATE: { light: '#3D4650', lightContainer: '#DCE3EA', onLightContainer: '#111A22', dark: '#B7C4D1', darkContainer: '#34404B', onDarkContainer: '#DCE3EA' },
};

/** The app icon's colours for a palette (deep background, light camera); also used by the welcome screen and bottom bar. */
export interface Brand { deep: string; deeper: string; glow: string; }
const BRANDS: Record<ThemePalette, Brand> = {
  EMERALD: { deep: '#0A4D3A', deeper: '#052A20', glow: '#9FF0CF' },
  GOLD: { deep: '#4A3810', deeper: '#221906', glow: '#F6D78B' },
  SAPPHIRE: { deep: '#0B1F4D', deeper: '#030B22', glow: '#A5D8FF' },
  RUBY: { deep: '#5A1323', deeper: '#2A0710', glow: '#FFB3BE' },
  VIOLET: { deep: '#2E1A63', deeper: '#140A30', glow: '#D2B8FF' },
  SLATE: { deep: '#2B323A', deeper: '#14181C', glow: '#D9E0E6' },
};
export const brandOf = (p: ThemePalette): Brand => BRANDS[p] ?? BRANDS.EMERALD;
export const paletteSwatch = (p: ThemePalette) => ACCENTS[p].light;
export function navAccentColor(a: NavAccent, p: ThemePalette): string {
  switch (a) {
    case 'LIME': return '#C6F36B'; case 'MINT': return '#8EF0C6'; case 'SKY': return '#9CD3FF'; case 'PEACH': return '#FFC59A';
    case 'PINK': return '#FFB0CB'; case 'LILAC': return '#D5C2FF'; case 'WHITE': return '#F5F7F6'; default: return brandOf(p).glow;
  }
}

function hex(c: string): [number, number, number] { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function lerp(a: string, b: string, t: number): string {
  const x = hex(a), y = hex(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function scheme(a: Accent, dark: boolean): Record<string, string> {
  if (!dark) return {
    primary: a.light, 'on-primary': '#FFFFFF', 'primary-container': a.lightContainer, 'on-primary-container': a.onLightContainer,
    secondary: a.light, 'on-secondary': '#FFFFFF', 'secondary-container': a.lightContainer, 'on-secondary-container': a.onLightContainer,
    tertiary: '#5B6B00', 'tertiary-container': '#C6F36B', 'on-tertiary-container': '#1A2200',
    background: lerp('#F5F7F6', a.lightContainer, 0.18), 'on-background': '#1F2328', surface: '#FFFFFF', 'on-surface': '#1F2328',
    'surface-variant': '#EDF1EF', 'on-surface-variant': '#5B6460', 'surface-container-lowest': '#FFFFFF', 'surface-container-low': '#FAFBFA',
    'surface-container': '#FFFFFF', 'surface-container-high': '#F0F3F1', 'surface-container-highest': '#E8ECEA', outline: '#9AA39F',
    'outline-variant': '#E3E8E5', 'outline-variant-strong': '#C4CCC8', error: '#BA1A1A', 'error-container': '#FFDAD6', 'inverse-surface': '#1F2328',
    'inverse-on-surface': '#FFFFFF', 'inverse-primary': a.dark,
  };
  return {
    primary: a.dark, 'on-primary': '#0B0F0D', 'primary-container': a.darkContainer, 'on-primary-container': a.onDarkContainer,
    secondary: a.dark, 'on-secondary': '#0B0F0D', 'secondary-container': a.darkContainer, 'on-secondary-container': a.onDarkContainer,
    tertiary: '#C6F36B', 'tertiary-container': '#3A4A10', 'on-tertiary-container': '#E2FFB0',
    background: '#111315', 'on-background': '#ECEFED', surface: '#16191B', 'on-surface': '#ECEFED', 'surface-variant': '#22262A',
    'on-surface-variant': '#A9B1AD', 'surface-container-lowest': '#0C0E0F', 'surface-container-low': '#15181A', 'surface-container': '#1A1D20',
    'surface-container-high': '#22262A', 'surface-container-highest': '#2A2F33', outline: '#5A625E', 'outline-variant': '#2C3135',
    'outline-variant-strong': '#5A625E', error: '#FFB4AB', 'error-container': '#93000A', 'inverse-surface': '#ECEFED', 'inverse-on-surface': '#1F2328',
    'inverse-primary': a.light,
  };
}

/** Applies the chosen theme (light, dark or system; colour palette) to the whole page. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private settings = inject(SettingsService);
  private systemDark = signal(matchMedia('(prefers-color-scheme: dark)').matches);
  readonly dark = signal(false);

  constructor() {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => this.systemDark.set(e.matches));
    effect(() => {
      const s = this.settings.settings();
      const dark = s.themeMode === 'DARK' || (s.themeMode === 'SYSTEM' && this.systemDark());
      this.dark.set(dark);
      const vars = scheme(ACCENTS[s.palette] ?? ACCENTS.EMERALD, dark);
      const root = document.documentElement;
      for (const [k, v] of Object.entries(vars)) root.style.setProperty('--' + k, v);
      root.classList.toggle('dark', dark);
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', vars['background']);
      this.setIcon(s.palette);
      if (isNativeApp) { SystemBars.setStyle({ dark }).catch(() => {}); SystemBars.setIcon({ palette: s.palette }).catch(() => {}); }
    });
  }

  /** The browser tab and home-screen icon follow the colour theme where the browser allows it. */
  private setIcon(p: ThemePalette) {
    const link = document.querySelector('link[rel=icon]') as HTMLLinkElement | null;
    if (link) link.href = `icons/storycraft-${p.toLowerCase()}.svg`;
  }
}
