import { Component, computed, effect, ElementRef, inject, input, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { liveQuery } from 'dexie';
import { db } from '../data/db';
import { Movie } from '../data/models';
import { StudioRepository } from '../data/studio';
import { AutoSave } from '../ui/autosave';
import { ConfirmDialog, Menu, Pager, WindowSize } from '../ui/common';
import { Nav } from '../ui/nav';
import { ExportRequest } from '../export/export-manager';
import { ExportSheet } from './parts';
import { CharactersTab, DialoguesTab, OverviewTab, ProductionTab, SceneList, StoryTab, WorldTab } from './tabs';
import { MovieIdeasList } from './ideas';

export const WORKSPACE_TABS = [
  { id: 'OVERVIEW', label: 'Overview', icon: 'info' },
  { id: 'STORY', label: 'Story', icon: 'auto_stories' },
  { id: 'SCREENPLAY', label: 'Screenplay', icon: 'description' },
  { id: 'CHARACTERS', label: 'Characters', icon: 'people' },
  { id: 'SCENES', label: 'Scenes', icon: 'view_agenda' },
  { id: 'DIALOGUES', label: 'Dialogues', icon: 'chat_bubble_outline' },
  { id: 'WORLD', label: 'World', icon: 'public' },
  { id: 'PRODUCTION', label: 'Production', icon: 'videocam' },
  { id: 'IDEAS', label: 'Ideas', icon: 'lightbulb' },
];

@Component({
  selector: 'sc-workspace', standalone: true,
  imports: [NgTemplateOutlet, Menu, Pager, ConfirmDialog, ExportSheet, OverviewTab, StoryTab, SceneList, CharactersTab, DialoguesTab, WorldTab, ProductionTab, MovieIdeasList],
  template: `<div class="screen">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" (click)="nav.back()"><span class="mi">arrow_back</span></button>
      <div class="title"><div class="main">{{movie()?.title ?? ''}}</div><div class="sub">{{tabs[tab()].label}}</div></div>
      <button class="icon-btn" aria-label="Favourite" (click)="toggleFavorite()"><span class="mi" [class.mo]="!movie()?.isFavorite" [style.color]="movie()?.isFavorite ? 'var(--primary)' : null">{{movie()?.isFavorite ? 'star' : 'star_border'}}</span></button>
      <button class="icon-btn" aria-label="Export" (click)="save.flush(); exporting.set(true)"><span class="mi mo">ios_share</span></button>
      <button class="icon-btn" aria-label="More" (click)="more.toggle($event)"><span class="mi mo">more_vert</span></button>
      <sc-menu #more>
        <button class="menu-item" (click)="duplicate()"><span class="mi mo">content_copy</span>Duplicate project</button>
        <button class="menu-item" (click)="confirmTrash.set(true)"><span class="mi mo">delete</span>Move to Trash</button>
      </sc-menu>
    </div>
    @if (win.wide()) {
      <div class="row grow" style="align-items:stretch;min-height:0">
        @if (win.tablet()) {
          <div class="side scroll-y">
            @for (t of tabs; track t.id; let i = $index) {
              <button class="side-item" [class.sel]="tab() === i" (click)="tab.set(i)"><span class="mi mo s20">{{t.icon}}</span><span class="label-large ellipsis">{{t.label}}</span></button>
            }
          </div>
        } @else {
          <nav class="rail" style="padding-top:12px">
            @for (t of tabs; track t.id; let i = $index) {
              <button class="rail-item" [class.sel]="tab() === i" (click)="tab.set(i)"><span class="ind"><span class="mi mo">{{t.icon}}</span></span>{{t.label}}</button>
            }
          </nav>
        }
        <div class="grow" style="position:relative;min-height:0"><ng-container *ngTemplateOutlet="body" /></div>
      </div>
    } @else {
      <div class="tabs" #tabsEl>
        @for (t of tabs; track t.id; let i = $index) {
          <button class="tab" [class.sel]="tab() === i" [attr.data-tab]="i" (click)="tab.set(i)"><span class="mi mo s18">{{t.icon}}</span>{{t.label}}</button>
        }
      </div>
      <div class="screen-body"><ng-container *ngTemplateOutlet="body" /></div>
    }
  </div>
  <ng-template #body>
    @if (movie(); as m) {
      <sc-pager [count]="tabs.length" [index]="tab()" (indexChange)="tab.set($event)">
        <ng-template let-i>
          @switch (i) {
            @case (0) { <sc-overview-tab [movie]="m" [save]="save" (edit)="edit($event)" /> }
            @case (1) { <sc-story-tab [movieId]="m.id" [movie]="m" /> }
            @case (2) { <sc-scene-list [movieId]="m.id" [screenplay]="true" /> }
            @case (3) { <sc-characters-tab [movieId]="m.id" /> }
            @case (4) { <sc-scene-list [movieId]="m.id" /> }
            @case (5) { <sc-dialogues-tab [movieId]="m.id" /> }
            @case (6) { <sc-world-tab [movieId]="m.id" /> }
            @case (7) { <sc-production-tab [movieId]="m.id" /> }
            @default { <sc-movie-ideas [movieId]="m.id" /> }
          }
        </ng-template>
      </sc-pager>
    }
  </ng-template>
  @if (confirmTrash()) {
    <sc-confirm [title]="'Move “' + movie()?.title + '” to Trash?'" text="The project and everything in it will be moved to the Trash in Library. You can restore it at any time until you delete it permanently."
      confirmLabel="Move to Trash" [destructive]="true" (confirm)="trash()" (dismiss)="confirmTrash.set(false)" />
  }
  @if (exporting() && movie()) { <sc-export-sheet [title]="movie()!.title" [requests]="exports()" (dismiss)="exporting.set(false)" /> }`,
  styles: [`.side{width:196px;flex:none;background:var(--surface-container-lowest);padding:12px;display:flex;flex-direction:column;gap:4px}
    .side-item{display:flex;align-items:center;gap:12px;min-height:44px;padding:0 14px;border:none;border-radius:999px;background:transparent;cursor:pointer;color:var(--on-surface);text-align:left;flex:none}
    .side-item .mi{color:var(--on-surface-variant)}
    .side-item.sel{background:var(--primary-container);color:var(--on-primary-container)} .side-item.sel .mi{color:var(--on-primary-container)}`],
})
export class WorkspaceScreen implements OnInit, OnDestroy {
  nav = inject(Nav);
  win = inject(WindowSize);
  private studio = inject(StudioRepository);
  id = input<string>('');
  tabParam = input<string | undefined>(undefined, { alias: 'tab' });
  tabs = WORKSPACE_TABS;
  tab = signal(0);
  movie = signal<Movie | null>(null);
  save = new AutoSave<Movie>(m => this.studio.updateMovie(m));
  confirmTrash = signal(false);
  exporting = signal(false);
  private sub: { unsubscribe(): void } | null = null;
  private tabsEl = viewChild<ElementRef<HTMLElement>>('tabsEl');
  constructor() {
    // The selected tab scrolls into view, as in the app.
    effect(() => {
      const i = this.tab(); const el = this.tabsEl()?.nativeElement;
      el?.querySelector<HTMLElement>(`[data-tab="${i}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    });
  }
  private movieId = computed(() => Number(this.id()));
  exports = computed<ExportRequest[]>(() => (['STORY_PDF', 'SCREENPLAY_PDF', 'SCREENPLAY_TXT', 'STORY_TXT', 'CHARACTERS_PDF', 'PROJECT_JSON'] as const)
    .map(kind => ({ kind, movieId: this.movieId() })));

  async ngOnInit() {
    const t = this.tabs.findIndex(x => x.id === this.tabParam());
    if (t >= 0) this.tab.set(t);
    const id = this.movieId();
    await this.studio.markOpened(id);
    const m = await this.studio.getMovie(id);
    if (!m) { this.nav.back(); return; }
    this.movie.set(m);
    // Keep fields changed elsewhere (favourite, edit time) in step with the database.
    this.sub = liveQuery(() => db.movies.get(id)).subscribe(v => {
      if (!v) { this.nav.back(); return; }
      if (!this.save.hasPending) this.movie.set(v);
    });
  }
  edit(p: Partial<Movie>) { const m = this.movie(); if (!m) return; const n = { ...m, ...p }; this.movie.set(n); this.save.submit(n); }
  async toggleFavorite() { await this.save.flush(); const m = this.movie(); if (m) await this.studio.setFavorite(m.id, !m.isFavorite); }
  async duplicate() { await this.save.flush(); const id = await this.studio.duplicateMovie(this.movieId()); if (id != null) this.nav.workspace(id, 'OVERVIEW'); }
  async trash() { await this.save.flush(); await this.studio.moveToTrash(this.movieId()); this.sub?.unsubscribe(); this.sub = null; this.nav.back(); }
  ngOnDestroy() { this.sub?.unsubscribe(); this.save.flush(); this.save.dispose(); }
}
