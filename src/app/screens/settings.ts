import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { EditorFont, NavAccent, PageSize, PageSizes, SettingsService, ThemeMode, ThemePalette } from '../data/settings';
import { APP_VERSION, BackupFile, BackupRepository, SnapshotFile } from '../data/backup';
import { brandOf, navAccentColor, paletteSwatch, ThemeService } from '../ui/theme';
import { ChoiceRow, ConfirmDialog, Dialog, Field, ProfileAvatar } from '../ui/common';
import { TopBar } from '../ui/shell';
import { Nav } from '../ui/nav';
import { Dates, plural } from '../domain/utils';
import { canShareFiles, deviceWord, isNativeApp, pickFile, saveFile, shareFile, showToast } from '../platform/platform';
import { BackupFolder } from '../platform/backup-folder';
import { ExportManager } from '../export/export-manager';
import { SyncManager, FirstSync } from '../sync/sync-manager';
import { GoogleAuth, SIGN_IN_AGAIN } from '../sync/drive';
import { SyncReport } from '../sync/sync-engine';

const EDITOR_FAMILY: Record<EditorFont, string> = { SERIF: 'var(--serif)', SANS: 'var(--font)', MONO: 'var(--mono)' };
export const editorFamily = (f: EditorFont) => EDITOR_FAMILY[f] ?? EDITOR_FAMILY.SERIF;

/** Shared frame for the settings sub-screens: back arrow, title, and a centred column that suits phones and tablets. */
@Component({
  selector: 'sc-settings-page', standalone: true, imports: [TopBar],
  template: `<div class="screen">
    <sc-topbar [title]="title()" (goBack)="nav.back()" [scrolled]="scrolled()" />
    <div class="screen-body scroll-y" (scroll)="scrolled.set($any($event.target).scrollTop > 0)">
      <div class="col gap-14" style="max-width:760px;margin:0 auto;padding:16px 16px calc(16px + var(--safe-bottom)) 16px"><ng-content /></div>
    </div>
  </div>`,
})
export class SettingsPage { nav = inject(Nav); title = input(''); scrolled = signal(false); }

@Component({
  selector: 'sc-settings', standalone: true, imports: [TopBar, ProfileAvatar],
  template: `<div class="screen">
    <sc-topbar title="Settings" [back]="false" [scrolled]="scrolled()" />
    <div class="screen-body scroll-y" (scroll)="scrolled.set($any($event.target).scrollTop > 0)">
      <div class="col gap-12" style="max-width:760px;margin:0 auto;padding:16px">
        <div class="card click pad row" (click)="nav.go(['/profile'])">
          <sc-avatar [profile]="s().profile" [size]="56" />
          <div class="col grow" style="margin-left:14px">
            <div class="title-medium ellipsis">{{s().profile.name.trim() || 'Your profile'}}</div>
            <div class="body-small c-variant ellipsis">{{s().profile.mobile.trim() || 'Add your details'}}</div>
          </div>
          <span class="mi mo c-primary">edit</span>
        </div>
        @for (r of rows(); track r.title) {
          <div class="card click pad row" (click)="nav.go([r.route])">
            <div class="ic" [style.background]="brand().deep"><span class="mi mo s22" [style.color]="brand().glow">{{r.icon}}</span></div>
            <div class="col grow" style="margin-left:14px"><div class="title-medium">{{r.title}}</div><div class="body-small c-variant ellipsis">{{r.summary}}</div></div>
            <span class="mi c-variant">keyboard_arrow_right</span>
          </div>
        }
      </div>
    </div>
    <div class="label-small c-variant" style="text-align:center;padding:8px 16px">Story Craft {{version}} · Developed by Swamy Nalla ✯</div>
  </div>`,
  styles: ['.ic{width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex:none}'],
})
export class SettingsScreen {
  nav = inject(Nav);
  private settings = inject(SettingsService);
  s = this.settings.settings;
  version = APP_VERSION;
  scrolled = signal(false);
  brand = computed(() => brandOf(this.s().palette));
  rows = computed(() => {
    const s = this.s(); const device = deviceWord();
    return [
      { icon: 'palette', title: 'Appearance', route: '/appearance', summary: `${s.themeMode === 'SYSTEM' ? 'System' : ThemeMode[s.themeMode]} · ${ThemePalette[s.palette]} theme` },
      { icon: 'edit_note', title: 'Writing', route: '/settings/writing', summary: `${EditorFont[s.editorFont].split(' ')[0]} · ${Math.round(s.editorFontSize)} pt` + (s.authorName.trim() ? ` · ${s.authorName}` : '') },
      { icon: 'description', title: 'Documents', route: '/settings/documents', summary: `PDF ${PageSizes[s.pageSize].label} · watermark on` },
      { icon: 'backup', title: 'Backup & restore', route: '/settings/backup', summary: s.lastManualBackup > 0 ? `Last backup ${Dates.relative(s.lastManualBackup)}` : 'Google Drive, a file or a folder' },
      { icon: 'lock', title: 'Privacy', route: '/settings/privacy', summary: s.syncAccount != null ? 'Synced only to your own Google Drive' : `No internet use · stays on this ${device}` },
    ];
  });
}

@Component({
  selector: 'sc-writing-settings', standalone: true, imports: [SettingsPage, Field, ChoiceRow],
  template: `<sc-settings-page title="Writing">
    <div class="card pad">
      <sc-field label="Author name on title pages" [value]="s().authorName" (valueChange)="settings.setAuthor($event)" />
      <div class="label-large" style="margin:16px 0 8px 0">Editor font</div>
      <sc-choice-row [options]="fonts" [selected]="s().editorFont" [labelOf]="fontLabel" (changed)="settings.setEditorFont($event)" />
      <div class="label-large" style="margin:16px 0 8px 0">Text size</div>
      <div class="row">
        <button class="tbtn" [disabled]="s().editorFontSize <= 12" (click)="settings.setEditorFontSize(s().editorFontSize - 1)"><span class="label-large">A−</span></button>
        <div class="title-medium grow" style="text-align:center">{{s().editorFontSize}} pt</div>
        <button class="tbtn" [disabled]="s().editorFontSize >= 32" (click)="settings.setEditorFontSize(s().editorFontSize + 1)"><span class="title-medium">A+</span></button>
      </div>
      <div style="height:8px"></div>
      <sc-choice-row [options]="sizes" [selected]="sizeSel()" [labelOf]="sizeLabel" (changed)="settings.setEditorFontSize($event)" />
      <div class="sample" [style.font-family]="family()" [style.font-size.px]="s().editorFontSize" [style.line-height.px]="s().editorFontSize * 1.4">Every great film begins with a single line.</div>
      <div class="row" style="margin-top:12px"><div class="body-large grow">Keep screen on while writing</div>
        <button class="switch" [class.on]="s().keepScreenOn" role="switch" [attr.aria-checked]="s().keepScreenOn" (click)="settings.setKeepScreenOn(!s().keepScreenOn)"></button></div>
    </div>
  </sc-settings-page>`,
  styles: [`.tbtn{width:40px;height:40px;border-radius:50%;border:none;background:var(--secondary-container);color:var(--on-secondary-container);cursor:pointer}
    .tbtn:disabled{opacity:.38} .sample{margin-top:12px;border-radius:var(--r-sm);background:var(--surface-container-high);padding:14px;color:var(--on-surface)}`],
})
export class WritingSettings {
  settings = inject(SettingsService);
  s = this.settings.settings;
  fonts = Object.keys(EditorFont) as EditorFont[];
  fontLabel = (f: EditorFont) => EditorFont[f].split(' ')[0];
  sizes = [14, 18, 22, 26];
  sizeLabel = (v: number) => ({ 14: 'Small', 18: 'Medium', 22: 'Large', 26: 'Huge' } as any)[v];
  sizeSel = computed(() => (this.sizes.includes(this.s().editorFontSize) ? this.s().editorFontSize : -1));
  family = computed(() => editorFamily(this.s().editorFont));
}

@Component({
  selector: 'sc-documents-settings', standalone: true, imports: [SettingsPage, ChoiceRow],
  template: `<sc-settings-page title="Documents">
    <div class="card pad">
      <div class="label-large" style="margin-bottom:8px">PDF page size</div>
      <sc-choice-row [options]="sizes" [selected]="s().pageSize" [labelOf]="label" (changed)="settings.setPageSize($event)" />
      <div class="row top gap-10" style="margin-top:12px"><span class="mi mo s20 c-primary">verified_user</span>
        <div class="body-small c-variant">Every PDF and text file you share or download carries a watermark with your name, the document and the date and time.</div></div>
    </div>
  </sc-settings-page>`,
})
export class DocumentsSettings {
  settings = inject(SettingsService);
  s = this.settings.settings;
  sizes = Object.keys(PageSizes) as PageSize[];
  label = (p: PageSize) => PageSizes[p].label;
}

@Component({
  selector: 'sc-privacy-settings', standalone: true, imports: [SettingsPage],
  template: `<sc-settings-page title="Privacy">
    <div class="card pad">
      <div class="label-large c-primary" style="margin-bottom:6px">How your work is protected</div>
      @for (p of points; track p[1]) {
        <div class="row top gap-12" style="margin-top:10px"><span class="mi mo s22 c-primary">{{p[0]}}</span>
          <div class="col"><div class="title-small">{{p[1]}}</div><div class="body-medium c-variant">{{p[2]}}</div></div></div>
      }
    </div>
  </sc-settings-page>`,
})
export class PrivacySettings {
  private d = deviceWord();
  points = isNativeApp ? [
    ['wifi_off', 'Internet only for your own sync', 'Story Craft has no ads and no analytics. It uses the internet only if you turn on device sync, and then talks only to your own Google Drive.'],
    ['cloud_upload', 'Sync stays in your Drive', 'With sync on, your stories are kept in a private Story Craft folder in your Google Drive that only this app can open. Turn it off any time in Backup & restore.'],
    ['phone_android', `Stays on this ${this.d}`, `Your stories and profile live in a private database on this ${this.d}. They leave it only when you share, export or back them up yourself.`],
    ['cloud_upload', 'Backups are your choice', 'Google Drive backup is done by the Drive app, only when you tap it.'],
    ['mic', 'Microphone only while you dictate', `Your ${this.d}'s speech service turns speech into text. Story Craft never saves or sends your voice.`],
  ] : [
    ['wifi_off', 'Internet only for your own sync', 'Story Craft has no ads and no analytics. Once opened, it works offline. It uses the internet only if you turn on device sync or voice typing, and then talks only to your own Google Drive and your browser\'s speech service.'],
    ['cloud_upload', 'Sync stays in your Drive', 'With sync on, your stories are kept in a private Story Craft folder in your Google Drive that only this app can open. Turn it off any time in Backup & restore.'],
    ['devices', `Stays on this ${this.d}`, `Your stories and profile live in a private database inside this browser on this ${this.d}. They leave it only when you share, export or back them up yourself.`],
    ['cloud_upload', 'Backups are your choice', 'A backup is made only when you tap it and choose where it goes.'],
    ['mic', 'Microphone only while you dictate', 'Your browser\'s speech service turns speech into text. Story Craft never saves your voice.'],
  ];
}

@Component({
  selector: 'sc-appearance', standalone: true, imports: [SettingsPage, ChoiceRow],
  template: `<sc-settings-page title="Appearance">
    <div class="bar" [style.background]="theme.dark() ? 'var(--surface-container-highest)' : brand().deep">
      <div class="row gap-6 selp" [style.background]="accent()"><span class="mi" style="color:var(--charcoal)">home</span><span class="label-large" style="color:var(--charcoal)">Home</span></div>
      @for (i of ['movie', 'lightbulb', 'settings']; track i) { <span class="mi mo" style="padding:0 12px;opacity:.8" [style.color]="accent()">{{i}}</span> }
    </div>
    <div class="card pad">
      <div class="label-large c-primary" style="margin-bottom:12px">Look</div>
      <sc-choice-row [options]="modes" [selected]="s().themeMode" [labelOf]="modeLabel" (changed)="settings.setTheme($event)" />
      <div class="body-small c-variant" style="margin-top:8px">Cinematic is the dark look. System follows your {{device}}'s dark mode.</div>
    </div>
    <div class="card pad">
      <div class="label-large c-primary" style="margin-bottom:12px">Colour theme</div>
      <div class="row wrap gap-12">
        @for (p of palettes; track p) {
          <button class="sw" role="radio" [attr.aria-checked]="s().palette === p" (click)="settings.setPalette(p)">
            <span class="dot" [class.sel]="s().palette === p"><span class="in" [style.background]="swatch(p)"></span></span>
            <span class="label-small ellipsis">{{paletteLabel(p)}}</span></button>
        }
      </div>
      <div class="body-small c-variant" style="margin-top:8px">{{native ? 'The app icon and welcome screen use this colour too. The icon updates after you leave the app.' : 'The welcome screen and the browser tab icon use this colour too.'}}</div>
    </div>
    <div class="card pad">
      <div class="label-large c-primary" style="margin-bottom:12px">Bottom bar highlight</div>
      <div class="row wrap gap-12">
        @for (a of accents; track a) {
          <button class="sw" role="radio" [attr.aria-checked]="s().navAccent === a" (click)="settings.setNavAccent(a)">
            <span class="dot" [class.sel]="s().navAccent === a"><span class="in" [style.background]="brand().deep" style="padding:7px"><span class="in" [style.background]="accentOf(a)"></span></span></span>
            <span class="label-small ellipsis">{{accentLabel(a)}}</span></button>
        }
      </div>
      <div class="body-small c-variant" style="margin-top:8px">“Theme” matches your colour theme.</div>
    </div>
  </sc-settings-page>`,
  styles: [`.bar{display:flex;align-items:center;justify-content:space-between;border-radius:999px;padding:6px}
    .selp{border-radius:999px;padding:12px 16px}
    .sw{width:64px;display:flex;flex-direction:column;align-items:center;gap:4px;border:none;background:none;cursor:pointer;color:var(--on-surface);padding:0}
    .dot{width:48px;height:48px;border-radius:50%;border:1px solid var(--outline-variant);display:flex;overflow:hidden}
    .dot.sel{border:3px solid var(--on-surface);padding:5px}
    .in{flex:1;border-radius:50%;display:flex}`],
})
export class AppearanceScreen {
  native = isNativeApp;
  settings = inject(SettingsService);
  theme = inject(ThemeService);
  s = this.settings.settings;
  device = deviceWord();
  modes = Object.keys(ThemeMode) as ThemeMode[];
  modeLabel = (m: ThemeMode) => (m === 'SYSTEM' ? 'System' : ThemeMode[m]);
  palettes = Object.keys(ThemePalette) as ThemePalette[];
  paletteLabel = (p: ThemePalette) => ThemePalette[p];
  swatch = paletteSwatch;
  accents = Object.keys(NavAccent) as NavAccent[];
  accentLabel = (a: NavAccent) => NavAccent[a];
  accentOf = (a: NavAccent) => navAccentColor(a, this.s().palette);
  brand = computed(() => brandOf(this.s().palette));
  accent = computed(() => navAccentColor(this.s().navAccent, this.s().palette));
}

function summary(r: SyncReport): string {
  if (r.received === 0 && r.sent === 0 && r.deleted === 0) return 'Everything is up to date';
  return [r.received > 0 ? `${r.received} updates received` : null, r.sent > 0 ? `${r.sent} changes sent` : null, r.deleted > 0 ? `${r.deleted} removed` : null]
    .filter(Boolean).join(' · ');
}

/** Google Drive sync: sign in once on each device, then everything stays in step by itself. */
@Component({
  selector: 'sc-drive-sync-card', standalone: true, imports: [Dialog],
  template: `<div class="card pad">
    <div class="label-large c-primary" style="margin-bottom:6px">Sync your devices</div>
    @if (s().syncAccount == null) {
      <div class="body-small c-variant pre">{{native ? 'Keep your phone and tablet in step through your own Google Drive.' : 'Keep your phone, tablet and computer in step through your own Google Drive.'}} Sign in with the same Google account on each {{device}}. Your stories go to a private Story Craft folder in your Drive that only this app can see. No other server is used.

{{native ? 'New phone or reinstalled the app?' : 'New phone or a fresh browser?'}} Sign in here with the same Gmail and your stories come back.</div>
      @if (!configured) {
        <div class="body-small c-error" style="margin-top:8px">Google sign-in isn't turned on for this website yet, so sync can't start. Use Save file and Restore to move stories for now.</div>
      }
      <button class="btn filled w-full" style="height:48px;margin-top:12px" [disabled]="busy()" (click)="signIn()">
        @if (busy()) { <span class="spinner s16" style="border-color:var(--on-primary);border-right-color:transparent"></span> } @else { <span class="mi mo s20">cloud_sync</span> }
        {{busy() ? 'Connecting…' : 'Sign in with Google'}}</button>
    } @else {
      <div class="row gap-10"><span class="mi mo s22 c-primary">cloud_sync</span>
        <div class="col grow"><div class="title-small">Syncing with {{s().syncAccount}}</div>
          <div class="body-small" [class.c-error]="s().syncError && !sync.running()" [class.c-variant]="!(s().syncError && !sync.running())">{{status()}}</div></div></div>
      <div class="row gap-8" style="margin-top:12px">
        @if (s().syncError === signInAgain && !sync.running()) {
          <button class="btn filled grow" [disabled]="busy()" (click)="resign()"><span class="mi mo s18">cloud_sync</span>Sign in again</button>
        } @else {
          <button class="btn filled grow" [disabled]="sync.running()" (click)="syncNow()"><span class="mi s18">sync</span>Sync now</button>
        }
        <button class="btn outlined grow" [disabled]="sync.running()" (click)="confirmOff.set(true)">Turn off</button>
      </div>
      <div class="body-small c-variant" style="margin-top:8px">Syncs when you open the app and a few seconds after you make changes. Google asks you to tap "Sign in again" about once an hour of use on the web.</div>
    }
  </div>
  @if (choice(); as f) {
    <sc-dialog title="Your Drive already has stories" (dismiss)="choice.set(null)">
      <div class="pre">This {{device}} has {{f.localItems}} movies and ideas, and {{f.account}} already has stories from your other device.

Combine keeps everything from both. If both devices have copies of the same movies (for example from a restored backup), you will see them twice. Use Drive copy replaces what is on this {{device}} with the Drive copy (a safety backup is kept first).</div>
      <div actions><button class="btn text" (click)="choice.set(null); start(f, true)">Use Drive copy</button><button class="btn text" (click)="choice.set(null); start(f, false)">Combine</button></div>
    </sc-dialog>
  }
  @if (confirmOff()) {
    <sc-dialog title="Turn off sync?" [narrow]="true" (dismiss)="confirmOff.set(false)">
      <div>Your stories stay on this {{device}} and in your Drive. This {{device}} just stops syncing until you sign in again.</div>
      <div actions><button class="btn text d-cancel" (click)="confirmOff.set(false)">Cancel</button><button class="btn text" (click)="turnOff()">Turn off</button></div>
    </sc-dialog>
  }`,
})
export class DriveSyncCard {
  native = isNativeApp;
  sync = inject(SyncManager);
  private settings = inject(SettingsService);
  s = this.settings.settings;
  device = deviceWord();
  configured = GoogleAuth.configured();
  signInAgain = SIGN_IN_AGAIN;
  busy = signal(false);
  choice = signal<FirstSync | null>(null);
  confirmOff = signal(false);
  status = computed(() => {
    const s = this.s();
    if (this.sync.running()) return 'Syncing now…';
    if (s.syncError != null) return s.syncError;
    if (s.lastSync > 0) return `Last synced ${Dates.relative(s.lastSync)}`;
    return 'Not synced yet';
  });
  async signIn() {
    this.busy.set(true);
    try {
      await GoogleAuth.signIn();
      const f = await this.sync.prepareFirstSync();
      if (f.needsChoice) { this.choice.set(f); this.busy.set(false); } else await this.start(f, false);
    } catch (e: any) { this.busy.set(false); showToast(e?.message ?? "Couldn't reach Google Drive", true); }
  }
  async start(f: FirstSync, replace: boolean) {
    this.busy.set(true);
    try { showToast(`Sync is on. ${summary(await this.sync.enable(f.account, replace))}`, true); } catch (e: any) { showToast(e?.message ?? "Sync didn't finish", true); }
    this.busy.set(false);
  }
  async resign() {
    this.busy.set(true);
    try { await GoogleAuth.signIn(this.s().syncAccount); showToast(`Sync is back on. ${summary(await this.sync.resume())}`, true); }
    catch (e: any) { showToast(e?.message ?? "Couldn't sign in", true); }
    this.busy.set(false);
  }
  async syncNow() { try { showToast(summary(await this.sync.syncNow())); } catch (e: any) { showToast(e?.message ?? "Sync didn't finish", true); } }
  async turnOff() { this.confirmOff.set(false); await this.sync.disable(); showToast('Sync is off'); }
}

/**
 * Lets the user pick a .json project or .zip backup, previews what it contains, then imports it.
 * Imports never overwrite existing work unless "Replace" is explicitly chosen for a full backup.
 */
@Component({
  selector: 'sc-import-backup', standalone: true, imports: [Dialog, ConfirmDialog],
  template: `
  @if (busy()) {
    <sc-dialog title="Working…" [narrow]="true"><div class="row gap-16"><span class="spinner"></span>Please wait</div></sc-dialog>
  } @else if (file(); as f) {
    <sc-dialog [title]="f.kind === 'full' ? 'Restore full backup' : 'Import project'" (dismiss)="finish()">
      <div class="col gap-6 c-surface">
        <div>Created {{dateTime(f.createdAt)}}</div>
        <div>{{counts(f)}}</div>
        @for (m of f.movies.slice(0, 6); track $index) { <div class="body-small">• {{m.movie.title}}</div> }
        @if (f.movies.length > 6) { <div class="body-small">…and {{f.movies.length - 6}} more</div> }
        <div class="body-small c-variant" style="margin-top:4px">“Add” keeps everything you already have and adds these as new projects.</div>
      </div>
      <div actions>
        @if (f.kind === 'full') { <button class="btn text danger" (click)="confirmReplace.set(true)">Replace</button> }
        <button class="btn text d-cancel" (click)="finish()">Cancel</button>
        <button class="btn text" (click)="run(false)">Add to library</button>
      </div>
    </sc-dialog>
  }
  @if (confirmReplace()) {
    <sc-confirm title="Replace your current library?" text="Your current movies will be moved to the Trash (not erased) and a safety snapshot is saved first, so this can be reversed."
      confirmLabel="Replace" [destructive]="true" (confirm)="run(true)" (dismiss)="confirmReplace.set(false)" />
  }`,
})
export class ImportBackupFlow implements OnInit {
  private backup = inject(BackupRepository);
  /** A file to read straight away (for example a snapshot); otherwise the file picker opens. */
  blob = input<Blob | null>(null);
  finished = output<void>();
  file = signal<BackupFile | null>(null);
  busy = signal(false);
  confirmReplace = signal(false);
  dateTime = Dates.dateTime;

  async ngOnInit() {
    const picked = this.blob() ?? (await pickFile('.json,.zip,application/json,application/zip'));
    if (!picked) { this.finished.emit(); return; }
    this.busy.set(true);
    try { this.file.set(await this.backup.read(picked)); } catch (e: any) { showToast(`Could not read backup: ${e?.message ?? e}`, true); this.finished.emit(); }
    this.busy.set(false);
  }
  counts(f: BackupFile) {
    const ideas = f.movies.reduce((n, m) => n + (m.ideas?.length ?? 0), 0) + f.looseIdeas.length;
    return `${plural(f.movies.length, 'movie')} · ${plural(ideas, 'idea')} · ${plural(Object.keys(f.images ?? {}).length, 'image')}`;
  }
  async run(replace: boolean) {
    const f = this.file(); if (!f) return;
    this.busy.set(true);
    try { const r = await this.backup.import(f, replace); showToast(`Imported ${plural(r.movies, 'movie')} and ${plural(r.ideas, 'idea')}`, true); }
    catch (e: any) { showToast(`Import failed: ${e?.message ?? e}. Nothing was changed.`, true); }
    this.busy.set(false); this.file.set(null); this.finished.emit();
  }
  finish() { this.file.set(null); this.finished.emit(); }
}

@Component({
  selector: 'sc-backup-settings', standalone: true, imports: [SettingsPage, DriveSyncCard, ImportBackupFlow, Dialog, ConfirmDialog],
  template: `<sc-settings-page title="Backup & restore">
    <sc-drive-sync-card />
    <div class="card pad">
      <div class="label-large c-primary" style="margin-bottom:6px">Google Drive or a file</div>
      <div class="body-small c-variant">Your stories are stored only {{native ? '' : 'in this browser '}}on this {{device}}. Keep a backup in your Google Drive or in a folder you choose.</div>
      @if (canShare) {
        <button class="btn filled w-full" style="height:48px;margin-top:12px" [disabled]="driveBusy()" (click)="sendToCloud()"><span class="mi mo s20">cloud_upload</span>{{driveBusy() ? 'Preparing backup…' : 'Send to Google Drive'}}</button>
      }
      <div class="row gap-8" style="margin-top:8px">
        <button class="btn outlined grow" (click)="saveBackup()"><span class="mi mo s18">backup</span>Save file</button>
        <button class="btn outlined grow" (click)="importing.set(true)"><span class="mi mo s18">file_open</span>Restore</button>
      </div>
      <div class="body-small c-variant" style="margin-top:8px">To restore from Google Drive, download the backup there first, then tap Restore and choose it. Last backup: {{dateTime(s().lastManualBackup)}}</div>
    </div>
    <div class="card pad">
      <div class="label-large c-primary" style="margin-bottom:4px">Automatic backup</div>
      @if (folderSupported) {
        <div class="row" style="min-height:48px"><div class="body-large grow">Automatic backup to a folder</div>
          <button class="switch" role="switch" [class.on]="s().autoBackupEnabled && !!s().autoBackupUri" (click)="toggleAuto()"></button></div>
        <div class="body-small c-variant">{{ s().autoBackupUri ? 'Folder: ' + s().autoBackupUri + ' · last ' + dateTime(s().lastAutoBackup) + '. Runs when you leave the app, at most every 12 hours, keeping the 7 newest.' : 'Choose a folder once and Story Craft saves a backup there automatically.' }}</div>
        <div class="row gap-8" style="margin-top:10px">
          <button class="btn outlined" (click)="pickFolder()"><span class="mi mo s18">folder_open</span>Choose folder</button>
          @if (s().autoBackupEnabled && s().autoBackupUri) { <button class="btn text" (click)="runNow()">Run now</button> }
        </div>
      } @else {
        <div class="body-small c-variant">This browser can't write into a folder by itself. Automatic backup works in Chrome or Edge on a computer. Here, use Save file now and then, or turn on device sync above.</div>
      }
    </div>
    <div class="card pad">
      <div class="label-large c-primary" style="margin-bottom:8px">Undo and recovery</div>
      <div class="row"><span class="mi mo c-variant">history</span><div class="col grow" style="margin-left:12px"><div class="body-large">Safety snapshots</div><div class="body-small c-variant">Saved before any “Replace” restore</div></div>
        <button class="btn text" (click)="openSnapshots()">View</button></div>
      <div class="row" style="margin-top:8px"><span class="mi mo c-variant">delete_sweep</span><div class="col grow" style="margin-left:12px"><div class="body-large">Trash</div><div class="body-small c-variant">Restore deleted movies and ideas</div></div>
        <button class="btn text" (click)="nav.go(['/trash'])">Open</button></div>
    </div>
  </sc-settings-page>
  @if (importing()) { <sc-import-backup [blob]="importBlob()" (finished)="importing.set(false); importBlob.set(null)" /> }
  @if (snapshots(); as list) {
    <sc-dialog title="Safety snapshots" (dismiss)="snapshots.set(null)">
      @if (!list.length) { <div>No snapshots yet.</div> }
      @for (f of list; track f.key) { <div class="row"><span class="grow c-surface">{{dateTime(f.modifiedAt)}}</span><button class="btn text" (click)="restoreSnapshot.set(f); snapshots.set(null)">Restore</button></div> }
      <div actions><button class="btn text" (click)="snapshots.set(null)">Close</button></div>
    </sc-dialog>
  }
  @if (restoreSnapshot(); as f) {
    <sc-confirm title="Restore this snapshot?" text="Its movies will be added to your library alongside what you have now." confirmLabel="Restore"
      (confirm)="restore(f)" (dismiss)="restoreSnapshot.set(null)" />
  }`,
})
export class BackupSettings {
  native = isNativeApp;
  nav = inject(Nav);
  private settings = inject(SettingsService);
  private backup = inject(BackupRepository);
  private exports = inject(ExportManager);
  s = this.settings.settings;
  device = deviceWord();
  canShare = canShareFiles();
  folderSupported = BackupFolder.supported;
  dateTime = Dates.dateTime;
  importing = signal(false);
  importBlob = signal<Blob | null>(null);
  driveBusy = signal(false);
  snapshots = signal<SnapshotFile[] | null>(null);
  restoreSnapshot = signal<SnapshotFile | null>(null);

  async sendToCloud() {
    this.driveBusy.set(true);
    try { const f = await this.exports.build({ kind: 'FULL_BACKUP' }); await shareFile(f.blob, f.name, 'Story Craft backup'); this.settings.setLastManualBackup(Date.now()); }
    catch (e: any) { showToast(`Backup failed: ${e?.message ?? e}`, true); }
    this.driveBusy.set(false);
  }
  async saveBackup() {
    try {
      const f = await this.exports.build({ kind: 'FULL_BACKUP' });
      const ok = await saveFile(f.blob, `StoryCraft_Backup_${Dates.fileStamp()}.zip`);
      if (ok === true) { this.settings.setLastManualBackup(Date.now()); showToast('Backup saved', true); } else if (ok === false) showToast('Backup failed. Try another place.', true);
    } catch (e: any) { showToast(`Backup failed: ${e?.message ?? e}`, true); }
  }
  async pickFolder() {
    const name = await BackupFolder.pick();
    if (!name) return;
    this.settings.setAutoBackup(true, name);
    const ok = await this.backup.runAutoBackupIfDue(true);
    showToast(ok ? 'Automatic backup is on. First backup written.' : 'Automatic backup is on.', true);
  }
  toggleAuto() {
    const s = this.s(); const on = !(s.autoBackupEnabled && !!s.autoBackupUri);
    if (on && !s.autoBackupUri) this.pickFolder(); else this.settings.setAutoBackup(on, null);
  }
  async runNow() { const ok = await this.backup.runAutoBackupIfDue(true); showToast(ok ? 'Backup written to your folder' : 'Could not write to the folder. Choose it again.', true); }
  async openSnapshots() { this.snapshots.set(await this.backup.safetySnapshots()); }
  async restore(f: SnapshotFile) {
    const b = await this.backup.snapshotBlob(f.key);
    if (!b) { showToast('Restore failed: snapshot not found', true); return; }
    try { const r = await this.backup.import(await this.backup.read(b), false); showToast(`Restored ${r.movies} movies`, true); }
    catch (e: any) { showToast(`Restore failed: ${e?.message ?? e}`, true); }
  }
}
