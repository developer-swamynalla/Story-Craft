import { Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { live } from '../data/db';
import { Movie } from '../data/models';
import { SettingsService } from '../data/settings';
import { DashboardStats, StudioRepository } from '../data/studio';
import { Dates, firstName } from '../domain/utils';
import { SyncManager } from '../sync/sync-manager';
import { GoogleAuth, SIGN_IN_AGAIN } from '../sync/drive';
import { EmptyState, ProfileAvatar, WindowSize } from '../ui/common';
import { Nav, TopRoute } from '../ui/nav';
import { showToast } from '../platform/platform';
import { MovieRow, NewMovie, NewMovieDialog } from './movie-parts';
import { ProjectStatus } from '../data/models';

const DAY = 24 * 60 * 60 * 1000;

/** Shows on Home when Drive sync has stopped: right away when Google wants a new sign-in, or after a day of other problems. */
@Component({
  selector: 'sc-sync-banner', standalone: true,
  template: `@if (show()) {
    <div class="banner col">
      <div class="row gap-10"><span class="mi mo s22">cloud_off</span><span class="title-medium">Sync is paused</span></div>
      <div class="body-medium" style="margin-top:6px">{{text()}}</div>
      <div class="row gap-8" style="margin-top:12px">
        @if (needsSignIn()) {
          <button class="btn filled" [disabled]="busy()" (click)="signIn()">@if (busy()) { <span class="spinner s16" style="border-color:var(--on-primary);border-right-color:transparent"></span> } @else { Sign in again }</button>
        } @else {
          <button class="btn filled" (click)="retry()">Try again</button>
        }
        <button class="btn text" (click)="nav.go(['/settings/backup'])">Sync settings</button>
      </div>
    </div>
  }`,
  styles: [`.banner { background: var(--secondary-container); color: var(--on-secondary-container); border-radius: 18px; padding: 16px; max-width: 1200px; width: 100%; margin: 0 auto 12px auto; }`],
})
export class SyncPausedBanner {
  nav = inject(Nav);
  private settings = inject(SettingsService);
  private sync = inject(SyncManager);
  busy = signal(false);
  needsSignIn = computed(() => this.settings.settings().syncError === SIGN_IN_AGAIN);
  show = computed(() => {
    const s = this.settings.settings();
    const stuck = s.syncError != null && Date.now() - s.lastSync > DAY;
    return s.syncAccount != null && !this.sync.running() && (this.needsSignIn() || stuck);
  });
  text = computed(() => {
    const s = this.settings.settings();
    return this.needsSignIn()
      ? 'Google needs you to sign in again. Your stories are safe on this device and will sync as soon as you sign in.'
      : `${s.syncError} Last synced ${s.lastSync > 0 ? Dates.relative(s.lastSync) : 'never'}. Your stories are safe on this device.`;
  });
  async signIn() {
    this.busy.set(true);
    try {
      await GoogleAuth.signIn(this.settings.current().syncAccount);
      await this.sync.resume();
      showToast('Sync is back on', true);
    } catch (e: any) { showToast(e?.message ?? "Couldn't sign in", true); }
    this.busy.set(false);
  }
  async retry() {
    try { await this.sync.syncNow(); showToast('Sync is back on'); } catch (e: any) { showToast(e?.message ?? "Sync didn't finish", true); }
  }
}

/** The studio numbers in one quiet card: a number over a short label, separated by thin lines. */
@Component({
  selector: 'sc-studio-summary', standalone: true,
  template: `<div class="sum">
    @for (row of rows(); track $index; let r = $index) {
      @if (r > 0) { <div class="divider"></div> }
      <div class="row" style="align-items:stretch">
        @for (it of row; track it.label; let i = $index) {
          @if (i > 0) { <div class="vl"></div> }
          <button class="cell col center" [attr.aria-label]="'Open ' + it.label" (click)="nav.top(it.to)">
            <span class="title-large c-surface">{{it.value}}</span>
            <span class="body-small c-variant ellipsis" style="max-width:100%">{{it.label}}</span>
          </button>
        }
      </div>
    }
  </div>`,
  styles: [`.sum { background: var(--surface-container); border: 1px solid var(--outline-variant); border-radius: var(--r-md); overflow: hidden; }
    .vl { width: 1px; background: var(--outline-variant); margin: 14px 0; flex: none; }
    .cell { flex: 1 1 0; min-width: 0; border: none; background: none; cursor: pointer; padding: 14px 6px; }
    .cell:hover { background: color-mix(in srgb, var(--on-surface) 5%, transparent); }`],
  inputs: ['stats', 'ideas', 'columns'],
})
export class StudioSummary {
  nav = inject(Nav);
  stats: DashboardStats = { totalMovies: 0, inDevelopment: 0, completed: 0, characters: 0, scenes: 0 };
  ideas = 0;
  columns = 3;
  rows() {
    const s = this.stats;
    const items: { label: string; value: number; to: TopRoute }[] = [
      { label: 'Projects', value: s.totalMovies, to: 'movies' }, { label: 'In progress', value: s.inDevelopment, to: 'movies' },
      { label: 'Completed', value: s.completed, to: 'movies' }, { label: 'Characters', value: s.characters, to: 'movies' },
      { label: 'Scenes', value: s.scenes, to: 'movies' }, { label: 'Ideas', value: this.ideas, to: 'ideas' },
    ];
    const out = []; for (let i = 0; i < items.length; i += this.columns) out.push(items.slice(i, i + this.columns));
    return out;
  }
}

function greeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h <= 11) return 'Good morning';
  if (h >= 12 && h <= 16) return 'Good afternoon';
  if (h >= 17 && h <= 21) return 'Good evening';
  return 'Burning the midnight oil';
}

@Component({
  selector: 'sc-home', standalone: true, imports: [NgTemplateOutlet, ProfileAvatar, SyncPausedBanner, StudioSummary, EmptyState, MovieRow, NewMovieDialog],
  template: `
  <div class="screen">
    <div class="header" [class.shadow]="scrolled() && !win.tablet()" [class.tab]="win.tablet()">
      @if (win.wide()) {
        <div class="row">
          <sc-avatar [profile]="profile()" [size]="46" style="cursor:pointer" (click)="nav.go(['/profile'])" />
          <div class="col" style="margin-left:12px;max-width:240px;min-width:0">
            <div class="title-large ellipsis">Hello {{name()}}!</div><div class="body-small c-variant ellipsis">{{greet}}</div>
          </div>
          <button class="search grow" style="margin:0 10px 0 16px" (click)="nav.go(['/search'])" aria-label="Search everything">
            <span class="mi s20 c-primary">search</span><span class="body-medium c-variant ellipsis">Search stories, scenes, characters…</span></button>
          <button class="round" aria-label="Voice to text" (click)="nav.go(['/voice'])"><span class="mi">mic</span></button>
        </div>
      } @else {
        <div class="row">
          <sc-avatar [profile]="profile()" [size]="46" style="cursor:pointer" (click)="nav.go(['/profile'])" />
          <div class="col grow" style="margin:0 8px 0 12px">
            <div class="title-large ellipsis">Hello {{name()}}!</div><div class="body-small c-variant ellipsis">{{greet}}</div>
          </div>
          <button class="round" aria-label="Voice to text" (click)="nav.go(['/voice'])"><span class="mi">mic</span></button>
        </div>
        <button class="search w-full" style="margin-top:12px" (click)="nav.go(['/search'])" aria-label="Search everything">
          <span class="mi s20 c-primary">search</span><span class="body-medium c-variant ellipsis">Search stories, scenes, characters…</span></button>
      }
    </div>
    <div class="screen-body scroll-y" (scroll)="scrolled.set($any($event.target).scrollTop > 4)">
      <div [style.padding]="win.tablet() ? '0 24px' : '0 16px'"><sc-sync-banner /></div>
      @if (win.tablet()) {
        <div class="max-1200" style="padding:8px 24px 32px 24px">
          <div class="row top gap-28" style="gap:24px">
            <div class="col gap-28" style="flex:1.5 1 0;min-width:0">
              <ng-container *ngTemplateOutlet="hero; context: { tablet: true }" />
              @if (movies() && movies()!.length === 0) { <ng-container *ngTemplateOutlet="empty" /> }
              @if (recent(6).length) {
                <div class="col gap-10">
                  <div class="row"><div class="title-large grow">Recently edited</div><button class="btn text" (click)="nav.top('movies')">All movies</button></div>
                  @for (m of recent(6); track m.id) { <sc-movie-row [movie]="m" (open)="nav.workspace(m.id)" /> }
                </div>
              }
            </div>
            <div class="col gap-28" style="flex:1 1 0;min-width:0">
              <div class="col"><div class="title-large" style="margin-bottom:12px">Your studio</div>
                <sc-studio-summary [stats]="stats()" [ideas]="ideaCount()" [columns]="3" /></div>
              <div class="col gap-10">
                <div class="title-large">Favourites</div>
                @if (!favs().length) { <div class="body-medium c-variant">Star a movie to keep it here.</div> }
                @for (m of favs().slice(0, 6); track m.id) { <sc-movie-row [movie]="m" (open)="nav.workspace(m.id)" /> }
              </div>
            </div>
          </div>
        </div>
      } @else {
        <div class="col gap-22" style="padding-bottom:24px">
          <div class="px-16 appear" style="padding-top:8px"><ng-container *ngTemplateOutlet="hero; context: { tablet: false }" /></div>
          <div class="px-16"><div class="title-large" style="margin-bottom:12px">Your studio</div>
            <sc-studio-summary [stats]="stats()" [ideas]="ideaCount()" [columns]="win.wide() ? 6 : 3" /></div>
          @if (movies() && movies()!.length === 0) { <ng-container *ngTemplateOutlet="empty" /> }
          @if (favs().length) {
            <div class="title-large px-16">Favourite projects</div>
            <div class="hrow">@for (m of favs(); track m.id) { <sc-movie-row [movie]="m" [style.width.px]="win.wide() ? 320 : 280" style="flex:none" (open)="nav.workspace(m.id)" /> }</div>
          }
          @if (recent(win.wide() ? 8 : 5).length) {
            <div class="row px-16"><div class="title-large grow">Recently edited</div><button class="btn text" (click)="nav.top('movies')">All movies</button></div>
            <div class="px-16" [class.two]="win.wide()" [class.col]="!win.wide()" style="gap:22px">
              @for (m of recent(win.wide() ? 8 : 5); track m.id) { <sc-movie-row [movie]="m" (open)="nav.workspace(m.id)" /> }
            </div>
          }
        </div>
      }
    </div>
  </div>

  <ng-template #hero let-tablet="tablet">
    <div class="hero">
      @if (last(); as l) {
        <div class="label-large" style="color:rgba(255,255,255,.8)">Continue writing</div>
        <div class="headline-small ellipsis" style="color:#fff;cursor:pointer" (click)="nav.workspace(l.id)">{{l.title}}</div>
        <div class="body-small ellipsis" style="color:rgba(255,255,255,.75)">{{lastLine(l)}}</div>
      } @else {
        <div class="label-large" style="color:rgba(255,255,255,.8)">Your studio is ready</div>
        <div class="headline-small" style="color:#fff">Start your first film</div>
      }
      <div class="row gap-10" style="margin-top:16px">
        @if (last(); as l) {
          <button class="btn hbtn white" [class.grow]="!tablet" [style.min-width.px]="tablet ? 160 : null" (click)="nav.workspace(l.id, 'STORY')"><span class="mi s18">edit</span>Write</button>
        }
        <button class="btn hbtn line" [class.grow]="!tablet" [style.min-width.px]="tablet ? 160 : null" (click)="showNew.set(true)"><span class="mi s18">add</span>New movie</button>
      </div>
    </div>
  </ng-template>
  <ng-template #empty>
    <sc-empty icon="movie" title="Your first film starts here" message="Create a movie project to open its own workspace for story, screenplay, characters, scenes and production.">
      <button class="btn filled" (click)="showNew.set(true)">Create a movie</button>
    </sc-empty>
  </ng-template>
  @if (showNew()) { <sc-new-movie (create)="create($event)" (dismiss)="showNew.set(false)" /> }
  `,
  styles: [`
    .header { background: var(--background); padding: calc(var(--safe-top) + 10px) 16px 12px 16px; position: relative; z-index: 2; transition: box-shadow .2s; flex: none; }
    .header.tab { padding-left: 32px; padding-right: 32px; }
    .header.shadow { box-shadow: 0 3px 6px rgba(0,0,0,.12); }
    .search { height: 48px; border-radius: 24px; background: var(--surface-container); border: 1px solid var(--outline-variant); display: flex; align-items: center;
      gap: 10px; padding: 0 16px; cursor: pointer; text-align: left; min-width: 0; }
    .round { width: 44px; height: 44px; border-radius: 50%; background: var(--surface-container); border: 1px solid var(--outline-variant); display: flex;
      align-items: center; justify-content: center; cursor: pointer; color: var(--on-surface); flex: none; }
    .hero { border-radius: var(--r-lg); padding: 18px; background: linear-gradient(135deg, var(--hero-top), var(--hero-bottom)); display: flex; flex-direction: column; }
    :host { --hero-top: var(--primary); --hero-bottom: var(--on-primary-container); }
    :host-context(.dark) { --hero-top: var(--primary-container); --hero-bottom: var(--surface-container-high); }
    .hbtn { padding: 10px 12px !important; min-height: 40px; }
    .hbtn.white { background: #fff; color: var(--primary); }
    :host-context(.dark) .hbtn.white { color: var(--primary-container); }
    .hbtn.line { border: 1px solid rgba(255,255,255,.6); color: #fff; }
    .hrow { display: flex; gap: 12px; overflow-x: auto; padding: 0 16px; scrollbar-width: none; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px !important; }
    .appear { animation: drop .6s ease-out both; }
    @keyframes drop { from { opacity: 0; transform: translateY(-14px); } }
  `],
})
export class HomeScreen {
  nav = inject(Nav);
  win = inject(WindowSize);
  private studio = inject(StudioRepository);
  private settings = inject(SettingsService);
  profile = computed(() => this.settings.settings().profile);
  name = computed(() => firstName(this.profile().name) || 'Director');
  greet = greeting();
  stats = live(() => this.studio.stats(), { totalMovies: 0, inDevelopment: 0, completed: 0, characters: 0, scenes: 0 } as DashboardStats);
  movies = live<Movie[] | null>(() => this.studio.activeMovies(), null);
  lastOpened = live<Movie | null>(() => this.studio.lastOpened(), null);
  ideaCount = live(async () => (await this.studio.ideas()).length, 0);
  last = computed(() => this.lastOpened() ?? this.movies()?.[0] ?? null);
  favs = computed(() => (this.movies() ?? []).filter(m => m.isFavorite));
  scrolled = signal(false);
  showNew = signal(false);
  recent(n: number) { return (this.movies() ?? []).slice(0, n); }
  lastLine(l: Movie) {
    return l.lastOpenedAt > 0 ? `${ProjectStatus[l.status]} · opened ${Dates.relative(l.lastOpenedAt)}` : `${ProjectStatus[l.status]} · edited ${Dates.relative(l.updatedAt)}`;
  }
  async create(e: NewMovie) {
    const id = await this.studio.createMovie(e.title, e.genre, '', e.concept, { language: e.language, format: e.format, formatDetails: e.formatDetails, runtimeMinutes: e.runtimeMinutes });
    this.nav.workspace(id, 'OVERVIEW');
  }
}
