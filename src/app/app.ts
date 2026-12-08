import { Component, computed, effect, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SettingsService } from './data/settings';
import { brandOf, navAccentColor, ThemeService } from './ui/theme';
import { Snackbar, WindowSize } from './ui/common';
import { IntroOverlay, Toast, VoiceHost } from './ui/shell';
import { Nav, TOP_DESTS } from './ui/nav';
import { SyncManager } from './sync/sync-manager';
import { BackupRepository } from './data/backup';
import { StudioRepository } from './data/studio';
import { AutoSave } from './ui/autosave';
import { ProfileScreen } from './screens/profile';
import { App as CapApp } from '@capacitor/app';
import { isNativeApp } from './platform/platform';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, IntroOverlay, VoiceHost, Toast, Snackbar, ProfileScreen],
  template: `
  @if (!s().registered) {
    <div class="app"><sc-profile [firstRun]="true" /></div>
  } @else {
    <div class="app row" style="align-items:stretch">
      @if (win.wide() && nav.onMain()) {
        <nav class="rail">
          @for (d of dests; track d.route; let i = $index) {
            <button class="rail-item" [class.sel]="nav.page() === i" (click)="nav.top(d.route)">
              <span class="ind"><span class="mi" [class.mo]="nav.page() !== i">{{d.icon}}</span></span>{{d.label}}</button>
          }
        </nav>
      }
      <div class="col grow" style="height:100%">
        <div class="outlet grow"><router-outlet /></div>
        @if (!win.wide() && nav.onMain() && !win.keyboard()) {
          <div class="navwrap">
            <div class="navbar" [style.background]="theme.dark() ? 'var(--surface-container-highest)' : brand().deep">
              @for (d of dests; track d.route; let i = $index) {
                <button class="navitem" role="tab" [attr.aria-selected]="nav.page() === i" [attr.aria-label]="d.label" [class.sel]="nav.page() === i"
                  [style.background]="nav.page() === i ? accent() : 'transparent'" (click)="nav.top(d.route)">
                  <span class="mi s22" [class.mo]="nav.page() !== i" [style.color]="nav.page() === i ? 'var(--charcoal)' : accent()" [style.opacity]="nav.page() === i ? 1 : .8">{{d.icon}}</span>
                  @if (nav.page() === i) { <span class="label-large" style="color:var(--charcoal);white-space:nowrap">{{d.label}}</span> }
                </button>
              }
            </div>
          </div>
        }
      </div>
    </div>
  }
  <sc-snackbar />
  <sc-voice-host />
  <sc-toast />
  <sc-intro [palette]="s().palette" />
  `,
  styles: [`
    .app { position: fixed; inset: 0; }
    .outlet { position: relative; min-height: 0; }
    .navwrap { display: flex; justify-content: center; padding: 8px 16px calc(8px + var(--safe-bottom)) 16px; background: var(--background); flex: none; }
    .navbar { display: flex; align-items: center; justify-content: space-between; max-width: 480px; width: 100%; border-radius: 999px; padding: 4px;
      box-shadow: 0 6px 16px rgba(0,0,0,.22); transition: background-color .3s; }
    .navitem { display: flex; align-items: center; gap: 6px; min-height: 40px; border: none; border-radius: 999px; padding: 0 12px; cursor: pointer;
      transition: background-color .25s, padding .25s; }
    .navitem.sel { padding: 0 14px; }
  `],
})
export class App {
  private settings = inject(SettingsService);
  theme = inject(ThemeService);
  nav = inject(Nav);
  win = inject(WindowSize);
  private sync = inject(SyncManager);
  private backup = inject(BackupRepository);
  private studio = inject(StudioRepository);
  s = this.settings.settings;
  dests = TOP_DESTS;
  brand = computed(() => brandOf(this.s().palette));
  accent = computed(() => navAccentColor(this.s().navAccent, this.s().palette));

  constructor() {
    // Lets tests load a backup file's text straight in.
    (window as any).storyCraftImport = async (text: string, replaceAll = false) => this.backup.import(await this.backup.read(new Blob([text])), replaceAll);
    (window as any).storyCraftExport = async () => this.backup.encode(await this.backup.fullBackup());
    // Device sync (only when turned on): when the app opens or comes back, and as it leaves.
    this.studio.foldLoglines().catch(() => {});
    this.sync.requestSync(); this.sync.startWatching();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { this.sync.requestSync(); this.sync.startWatching(); }
      else { AutoSave.flushAll(); this.sync.requestSync(); this.backup.runAutoBackupIfDue().catch(() => {}); }
    });
    if (isNativeApp) CapApp.addListener('backButton', () => this.onBack());
  }

  /**
   * Android back, as in the native app: first closes an open menu, popup or sheet; then goes back one screen;
   * on a main section other than Home it returns to Home; on Home it leaves the app.
   */
  private onBack() {
    const catcher = document.querySelector('.menu-catcher') as HTMLElement | null;
    if (catcher) { catcher.click(); return; }
    if (document.querySelector('sc-dialog, sc-sheet, sc-image-viewer, sc-confirm, .sheet-scrim, .scrim')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    const exitFs = document.querySelector('.exitfs') as HTMLElement | null;
    if (exitFs) { exitFs.click(); return; }
    AutoSave.flushAll();
    if (!this.nav.onMain()) { this.nav.back(); return; }
    if (this.nav.page() !== 0) { this.nav.page.set(0); return; }
    CapApp.exitApp();
  }
}
