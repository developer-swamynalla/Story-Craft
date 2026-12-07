import { computed, Injectable, signal } from '@angular/core';

export const ThemeMode = { DARK: 'Cinematic', LIGHT: 'Light', SYSTEM: 'Follow system' } as const;
export type ThemeMode = keyof typeof ThemeMode;
export const ThemePalette = { EMERALD: 'Emerald', GOLD: 'Gold', SAPPHIRE: 'Sapphire', RUBY: 'Ruby', VIOLET: 'Violet', SLATE: 'Charcoal' } as const;
export type ThemePalette = keyof typeof ThemePalette;
export const NavAccent = { THEME: 'Theme', LIME: 'Lime', MINT: 'Mint', SKY: 'Sky', PEACH: 'Peach', PINK: 'Pink', LILAC: 'Lilac', WHITE: 'White' } as const;
export type NavAccent = keyof typeof NavAccent;
export const EditorFont = { SERIF: 'Serif (classic)', SANS: 'Sans-serif (modern)', MONO: 'Courier (typewriter)' } as const;
export type EditorFont = keyof typeof EditorFont;
export const PageSizes = { A4: { label: 'A4', w: 595, h: 842 }, LETTER: { label: 'US Letter', w: 612, h: 792 } } as const;
export type PageSize = keyof typeof PageSizes;
export const MovieSort = { RECENT: 'Recently edited', TITLE: 'Title A–Z', CREATED: 'Newest created', STATUS: 'Status' } as const;
export type MovieSort = keyof typeof MovieSort;

/** The person using the app, kept only on this device. Used on the dashboard and in document watermarks. */
export interface UserProfile { name: string; mobile: string; email: string; photoPath: string | null; }

export interface AppSettings {
  themeMode: ThemeMode; palette: ThemePalette; navAccent: NavAccent; profile: UserProfile; registered: boolean; profileUpdatedAt: number;
  voiceLanguage: string; permissionsAsked: boolean; editorFont: EditorFont; editorFontSize: number; pageSize: PageSize; authorName: string;
  keepScreenOn: boolean; autoBackupEnabled: boolean; autoBackupUri: string | null; lastAutoBackup: number; lastManualBackup: number;
  movieSort: MovieSort; onboarded: boolean; syncAccount: string | null; lastSync: number; syncError: string | null;
}

export const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'LIGHT', palette: 'EMERALD', navAccent: 'THEME', profile: { name: '', mobile: '', email: '', photoPath: null }, registered: false,
  profileUpdatedAt: 0, voiceLanguage: 'en-IN', permissionsAsked: false, editorFont: 'SERIF', editorFontSize: 18, pageSize: 'A4', authorName: '',
  keepScreenOn: true, autoBackupEnabled: false, autoBackupUri: null, lastAutoBackup: 0, lastManualBackup: 0, movieSort: 'RECENT', onboarded: false,
  syncAccount: null, lastSync: 0, syncError: null,
};

const KEY = 'storycraft.settings';

/** App settings, kept on this device (like DataStore in the phone app). */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly state = signal<AppSettings>(this.load());
  readonly settings = this.state.asReadonly();
  readonly firstName = computed(() => this.state().profile.name.trim().split(' ')[0] ?? '');

  private load(): AppSettings {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { const s = JSON.parse(raw); return { ...DEFAULT_SETTINGS, ...s, profile: { ...DEFAULT_SETTINGS.profile, ...(s.profile ?? {}) } }; }
    } catch { /* fresh start */ }
    return { ...DEFAULT_SETTINGS };
  }

  current(): AppSettings { return this.state(); }

  private edit(patch: Partial<AppSettings>) {
    const next = { ...this.state(), ...patch };
    this.state.set(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full */ }
  }

  setTheme(v: ThemeMode) { this.edit({ themeMode: v }); }
  setPalette(v: ThemePalette) { this.edit({ palette: v }); }
  setNavAccent(v: NavAccent) { this.edit({ navAccent: v }); }
  setVoiceLanguage(tag: string) { this.edit({ voiceLanguage: tag }); }
  setPermissionsAsked() { this.edit({ permissionsAsked: true }); }
  /** Turns Drive sync on for [account], or off with null. */
  setSyncAccount(account: string | null) {
    if (account != null) this.edit({ syncAccount: account }); else this.edit({ syncAccount: null, lastSync: 0, syncError: null });
  }
  setSyncResult(time: number | null, error: string | null) {
    const p: Partial<AppSettings> = { syncError: error };
    if (time != null) p.lastSync = time;
    this.edit(p);
  }
  /** Saves the profile. The name also becomes the author name on title pages if none was set. */
  saveProfile(p: UserProfile, at = Date.now()) {
    const patch: Partial<AppSettings> = {
      profileUpdatedAt: at, registered: true,
      profile: { name: p.name.trim(), mobile: p.mobile.trim(), email: p.email.trim(), photoPath: p.photoPath ?? null },
    };
    if (!this.state().authorName.trim()) patch.authorName = p.name.trim();
    this.edit(patch);
  }
  setEditorFont(v: EditorFont) { this.edit({ editorFont: v }); }
  setEditorFontSize(v: number) { this.edit({ editorFontSize: Math.min(32, Math.max(12, v)) }); }
  setPageSize(v: PageSize) { this.edit({ pageSize: v }); }
  setAuthor(v: string) { this.edit({ authorName: v }); }
  setKeepScreenOn(v: boolean) { this.edit({ keepScreenOn: v }); }
  setAutoBackup(enabled: boolean, uri: string | null) { const p: Partial<AppSettings> = { autoBackupEnabled: enabled }; if (uri != null) p.autoBackupUri = uri; this.edit(p); }
  setLastAutoBackup(t: number) { this.edit({ lastAutoBackup: t }); }
  setLastManualBackup(t: number) { this.edit({ lastManualBackup: t }); }
  setMovieSort(v: MovieSort) { this.edit({ movieSort: v }); }
  setOnboarded() { this.edit({ onboarded: true }); }
}
