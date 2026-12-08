import { Component, computed, inject, signal } from '@angular/core';
import { live } from '../data/db';
import { Movie, ProjectStatus } from '../data/models';
import { MovieSort, SettingsService } from '../data/settings';
import { StudioRepository } from '../data/studio';
import { plural, Tags } from '../domain/utils';
import { EmptyState, Field, SearchBox, FilterChips, Menu, WindowSize } from '../ui/common';
import { TopBar } from '../ui/shell';
import { Nav } from '../ui/nav';
import { MovieCard, NewMovie, NewMovieDialog } from './movie-parts';
import { ImportBackupFlow } from './settings';

const STATUSES = Object.keys(ProjectStatus) as ProjectStatus[];
const STATUS_ORDER = (s: ProjectStatus) => STATUSES.indexOf(s);

@Component({
  selector: 'sc-movies', standalone: true, imports: [TopBar, Menu, SearchBox, FilterChips, EmptyState, MovieCard, NewMovieDialog, ImportBackupFlow],
  template: `<div class="screen">
    <sc-topbar title="My Movies" [back]="false" [scrolled]="scrolled()">
      <button class="icon-btn" aria-label="Filter movies" (click)="toggleSearch()"><span class="mi">{{showSearch() ? 'close' : 'search'}}</span></button>
      <button class="icon-btn" aria-label="Favourites only" (click)="favOnly.set(!favOnly())">
        <span class="mi" [class.mo]="!favOnly()" [style.color]="favOnly() ? 'var(--primary)' : null">{{favOnly() ? 'star' : 'star_border'}}</span></button>
      <button class="icon-btn" aria-label="Sort" (click)="sortMenu.toggle($event)"><span class="mi">sort</span></button>
      <sc-menu #sortMenu>
        <div class="menu-heading">Sort by</div>
        @for (k of sorts; track k) {
          <button class="menu-item" [class.sel]="k === s().movieSort" (click)="settings.setMovieSort(k)"><span class="grow">{{sortLabel(k)}}</span>@if (k === s().movieSort) { <span class="mi s20 check">check</span> }</button>
        }
      </sc-menu>
      <button class="icon-btn" aria-label="Universes" (click)="nav.go(['/universes'])"><span class="mi mo">public</span></button>
      <button class="icon-btn" aria-label="Import project" (click)="importing.set(true)"><span class="mi mo">file_open</span></button>
    </sc-topbar>
    @if (showSearch()) {
      <div style="padding:4px 16px 8px 16px"><sc-search placeholder="Search title, genre, language, tag" [autofocus]="true" [(value)]="query" /></div>
    }
    <sc-filter-chips [options]="statuses" [(selected)]="status" [labelOf]="statusLabel" />
    @if (tags().length) { <div style="margin-top:4px"><sc-filter-chips [options]="tags()" [(selected)]="tag" [labelOf]="tagLabel" allLabel="All tags" /></div> }
    <div class="screen-body scroll-y" (scroll)="scrolled.set($any($event.target).scrollTop > 0)">
      @if (list() && list()!.length === 0) {
        <sc-empty icon="movie" [title]="filtering() ? 'No movies match' : 'No movie projects yet'"
          [message]="filtering() ? 'Try clearing the filters.' : 'Every project gets its own private workspace. Create one, or import a backup.'">
          @if (filtering()) { <button class="btn filled" (click)="clear()">Clear filters</button> } @else { <button class="btn filled" (click)="showNew.set(true)">New movie</button> }
        </sc-empty>
      } @else {
        <div class="grid" [style.grid-template-columns]="'repeat(auto-fill, minmax(' + (win.wide() ? 200 : 160) + 'px, 1fr))'" style="padding:12px 16px 96px 16px">
          <div class="label-medium c-variant" style="grid-column:1/-1">{{count()}}</div>
          @for (m of list() ?? []; track m.id) { <sc-movie-card [movie]="m" (open)="nav.workspace(m.id)" (favorite)="studio.setFavorite(m.id, !m.isFavorite)" /> }
        </div>
      }
    </div>
    <button class="fab" aria-label="New movie" (click)="showNew.set(true)"><span class="mi">add</span></button>
  </div>
  @if (showNew()) { <sc-new-movie (create)="create($event)" (dismiss)="showNew.set(false)" /> }
  @if (importing()) { <sc-import-backup (finished)="importing.set(false)" /> }`,
})
export class MoviesScreen {
  nav = inject(Nav);
  win = inject(WindowSize);
  studio = inject(StudioRepository);
  settings = inject(SettingsService);
  s = this.settings.settings;
  all = live<Movie[] | null>(() => this.studio.activeMovies(), null);
  query = signal(''); status = signal<ProjectStatus | null>(null); favOnly = signal(false); tag = signal<string | null>(null);
  showSearch = signal(false); showNew = signal(false); importing = signal(false); scrolled = signal(false);
  statuses = STATUSES; statusLabel = (s: ProjectStatus) => ProjectStatus[s]; tagLabel = (t: string) => '#' + t;
  sorts = Object.keys(MovieSort) as MovieSort[]; sortLabel = (k: MovieSort) => MovieSort[k];
  tags = computed(() => {
    const seen = new Map<string, string>();
    for (const m of this.all() ?? []) for (const t of Tags.parse(m.tags)) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
    return [...seen.values()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  });
  filtering = computed(() => !!this.query() || this.status() != null || this.favOnly() || this.tag() != null);
  list = computed(() => {
    const l = this.all(); if (!l) return null;
    const q = this.query().trim().toLowerCase(); const st = this.status(); const tag = this.tag()?.toLowerCase();
    const f = l.filter(m => (st == null || m.status === st) && (!this.favOnly() || m.isFavorite) &&
      (tag == null || Tags.parse(m.tags).some(t => t.toLowerCase() === tag)) &&
      (!q || [m.title, m.alternativeTitle, m.genre, m.logline, m.language, m.tags].some(x => x.toLowerCase().includes(q))));
    switch (this.s().movieSort) {
      case 'TITLE': return f.sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()));
      case 'CREATED': return f.sort((a, b) => b.createdAt - a.createdAt);
      case 'STATUS': return f.sort((a, b) => STATUS_ORDER(a.status) - STATUS_ORDER(b.status) || b.updatedAt - a.updatedAt);
      default: return f.sort((a, b) => b.updatedAt - a.updatedAt);
    }
  });
  count = computed(() => plural(this.list()?.length ?? 0, 'project'));
  toggleSearch() { this.showSearch.set(!this.showSearch()); if (!this.showSearch()) this.query.set(''); }
  clear() { this.query.set(''); this.status.set(null); this.favOnly.set(false); this.tag.set(null); }
  async create(e: NewMovie) {
    const id = await this.studio.createMovie(e.title, e.genre, '', e.concept, { language: e.language, format: e.format, formatDetails: e.formatDetails, runtimeMinutes: e.runtimeMinutes });
    this.nav.workspace(id, 'OVERVIEW');
  }
}
