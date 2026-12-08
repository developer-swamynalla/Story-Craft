import { Component, computed, inject, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { live } from '../data/db';
import { Idea, IDEA_TYPES, IdeaType, Movie, newIdea, ProjectStatus } from '../data/models';
import { StudioRepository } from '../data/studio';
import { Dates, plural } from '../domain/utils';
import { AutoSave } from '../ui/autosave';
import { ConfirmDialog, Dialog, EmptyState, Field, SearchBox, FilterBar, FilterGroup, ImagePickerBox, LocalImage, Picker, SaveIndicator, WindowSize } from '../ui/common';
import { TopBar } from '../ui/shell';
import { Nav } from '../ui/nav';

@Component({
  selector: 'sc-idea-card', standalone: true, imports: [LocalImage],
  template: `<div class="card click" (click)="open.emit()">
    @if (idea().imagePath) { <sc-img [path]="idea().imagePath" style="width:100%;aspect-ratio:16/10;border-radius:var(--r-md)" /> }
    <div class="col" style="padding:14px">
      <div class="row"><span class="label-large c-primary grow ellipsis">{{type()}}</span>
        <span class="mi s20" [class.mo]="!idea().isFavorite" style="cursor:pointer" [style.color]="idea().isFavorite ? 'var(--gold)' : 'var(--on-surface-variant)'"
          (click)="$event.stopPropagation(); favorite.emit()" aria-label="Favourite">{{idea().isFavorite ? 'star' : 'star_border'}}</span></div>
      <div class="title-medium clamp-2">{{idea().title.trim() || 'Untitled idea'}}</div>
      @if (idea().content.trim()) { <div class="body-small c-variant pre" style="margin-top:4px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:6;overflow:hidden">{{idea().content}}</div> }
      <div class="label-small ellipsis" style="margin-top:8px;color:var(--secondary)">{{meta()}}</div>
    </div>
  </div>`,
  styles: [':host{display:block;break-inside:avoid;margin-bottom:10px}'],
})
export class IdeaCard {
  idea = input.required<Idea>();
  movieTitle = input<string | null>(null);
  open = output<void>(); favorite = output<void>();
  type = computed(() => IdeaType[this.idea().type]);
  meta = computed(() => [this.movieTitle() ? '↳ ' + this.movieTitle() : null, Dates.relative(this.idea().updatedAt)].filter(Boolean).join(' · '));
}

@Component({
  selector: 'sc-ideas', standalone: true, imports: [TopBar, SearchBox, FilterBar, EmptyState, IdeaCard],
  template: `<div class="screen">
    <sc-topbar title="Ideas & Inspiration" [back]="false" [scrolled]="scrolled()">
      <button class="icon-btn" aria-label="Search ideas" (click)="toggleSearch()"><span class="mi">{{searching() ? 'close' : 'search'}}</span></button>
      <button class="icon-btn" aria-label="Favourites only" (click)="favOnly.set(!favOnly())"><span class="mi" [class.mo]="!favOnly()" [style.color]="favOnly() ? 'var(--primary)' : null">{{favOnly() ? 'star' : 'star_border'}}</span></button>
    </sc-topbar>
    <div class="screen-body scroll-y" (scroll)="scrolled.set($any($event.target).scrollTop > 0)">
      <div class="px-16">
        @if (searching()) { <div style="padding:2px 0 8px 0"><sc-search placeholder="Search ideas" [autofocus]="true" [(value)]="query" /></div> }
        <div class="body-small c-variant">Capture every spark — then turn it into a movie or attach it to one.</div>
      </div>
      <div style="margin:6px -16px 2px -16px"><sc-filter-bar [groups]="filters()" /></div>
      @if (ideas() && shown().length === 0) {
        <sc-empty icon="lightbulb" title="No ideas here yet" message="Story ideas, characters, scenes, climaxes, twists, dialogues, music, visual references and future concepts.">
          <button class="btn filled" (click)="create()">Capture an idea</button>
        </sc-empty>
      }
      <div class="masonry" [style.column-width.px]="win.wide() ? 240 : 160">
        @for (i of shown(); track i.id) { <sc-idea-card [idea]="i" [movieTitle]="titles().get(i.movieId ?? -1) ?? null" (open)="nav.go(['/idea', i.id])" (favorite)="toggleFav(i)" /> }
      </div>
    </div>
    <button class="fab" aria-label="New idea" (click)="create()"><span class="mi">add</span></button>
  </div>`,
  styles: ['.masonry{column-gap:10px;padding:0 16px 96px 16px}'],
})
export class IdeasScreen {
  nav = inject(Nav);
  win = inject(WindowSize);
  private studio = inject(StudioRepository);
  ideas = live<Idea[] | null>(() => this.studio.ideas(), null);
  movies = live<Movie[]>(() => this.studio.activeMovies(), []);
  titles = computed(() => new Map(this.movies().map(m => [m.id, m.title])));
  types = IDEA_TYPES; typeLabel = (t: IdeaType) => IdeaType[t];
  type = signal<IdeaType | null>(null);
  filters = computed<FilterGroup[]>(() => [{ title: 'Idea type', options: this.types, value: this.type, labelOf: this.typeLabel }]);
  favOnly = signal(false); query = signal(''); searching = signal(false); scrolled = signal(false);
  shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return (this.ideas() ?? []).filter(i => (this.type() == null || i.type === this.type()) && (!this.favOnly() || i.isFavorite) &&
      (!q || i.title.toLowerCase().includes(q) || i.content.toLowerCase().includes(q) || i.tags.toLowerCase().includes(q)));
  });
  toggleSearch() { this.searching.set(!this.searching()); if (!this.searching()) this.query.set(''); }
  toggleFav(i: Idea) { this.studio.saveIdea({ ...i, isFavorite: !i.isFavorite }); }
  async create() { const id = await this.studio.saveIdea(newIdea({ type: this.type() ?? 'STORY', title: '' })); this.nav.go(['/idea', id]); }
}

/** Ideas attached to one movie (shown inside the movie workspace). */
@Component({
  selector: 'sc-movie-ideas', standalone: true, imports: [EmptyState, IdeaCard, Dialog],
  template: `<div class="scroll-y fill"><div class="col gap-10" style="padding:12px 16px 96px 16px">
    <div class="label-large c-primary">Ideas for this movie</div>
    <div class="body-medium c-variant">{{count()}}</div>
    <div class="row wrap gap-8" style="margin-top:10px">
      <button class="btn tonal" (click)="create()"><span class="mi s18">add</span>New idea</button>
      <button class="btn outlined" (click)="picking.set(true)"><span class="mi mo s18">link</span>Attach from library</button>
    </div>
    @if (all() && attached().length === 0) { <sc-empty icon="lightbulb" title="No ideas attached" message="Attach ideas from your library or capture new ones for this film." /> }
    @for (i of attached(); track i.id) { <sc-idea-card [idea]="i" (open)="nav.go(['/idea', i.id])" (favorite)="studio.saveIdea({ ...i, isFavorite: !i.isFavorite })" /> }
  </div></div>
  @if (picking()) {
    <sc-dialog title="Attach an idea" (dismiss)="picking.set(false)">
      @if (!free().length) { <div>Your idea library has no other ideas yet.</div> }
      <div style="max-height:380px;margin:0 -24px">
        @for (i of free(); track i.id) {
          <div class="list-item" (click)="studio.attachIdea(i.id, movieId()); picking.set(false)">
            <div class="col grow"><div class="body-large c-surface ellipsis">{{i.title.trim() || 'Untitled idea'}}</div><div class="body-medium c-variant">{{typeLabel(i.type)}}</div></div></div>
        }
      </div>
      <div actions><button class="btn text" (click)="picking.set(false)">Close</button></div>
    </sc-dialog>
  }`,
  styles: [':host{display:block;height:100%}'],
})
export class MovieIdeasList {
  nav = inject(Nav);
  studio = inject(StudioRepository);
  movieId = input.required<number>();
  all = live<Idea[] | null>(() => this.studio.ideas(), null);
  attached = computed(() => (this.all() ?? []).filter(i => i.movieId === this.movieId()));
  free = computed(() => (this.all() ?? []).filter(i => i.movieId !== this.movieId()));
  count = computed(() => plural(this.attached().length, 'attached idea'));
  picking = signal(false);
  typeLabel = (t: IdeaType) => IdeaType[t];
  async create() { const id = await this.studio.saveIdea(newIdea({ type: 'STORY', title: '', movieId: this.movieId() })); this.nav.go(['/idea', id]); }
}

@Component({
  selector: 'sc-idea-edit', standalone: true, imports: [Picker, Field, ImagePickerBox, SaveIndicator, ConfirmDialog, Dialog],
  template: `<div class="screen">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" (click)="nav.back()"><span class="mi">arrow_back</span></button>
      <div class="title"><div class="main">Idea</div><sc-save-indicator [status]="save.status()" [lastSaved]="save.lastSaved()" /></div>
      <button class="icon-btn" aria-label="Favourite" (click)="edit({ isFavorite: !idea()?.isFavorite })"><span class="mi" [class.mo]="!idea()?.isFavorite" [style.color]="idea()?.isFavorite ? 'var(--primary)' : null">{{idea()?.isFavorite ? 'star' : 'star_border'}}</span></button>
      <button class="icon-btn" aria-label="Move idea to Trash" (click)="confirmTrash.set(true)"><span class="mi mo">delete</span></button>
    </div>
    @if (idea(); as i) {
      <div class="screen-body scroll-y"><div class="col gap-12" style="padding:16px;max-width:900px;margin:0 auto">
        <sc-picker label="Idea type" [options]="types" [selected]="i.type" [labelOf]="typeLabel" (changed)="edit({ type: $event })" />
        <sc-field label="Title" [value]="i.title" (valueChange)="edit({ title: $event })" />
        <sc-field label="Describe the idea" [value]="i.content" (valueChange)="edit({ content: $event })" [multi]="true" [minLines]="8" />
        <sc-field label="Tags (comma separated)" [value]="i.tags" (valueChange)="edit({ tags: $event })" />
        <div class="label-large c-primary">Visual reference</div>
        <sc-image-picker [path]="i.imagePath" label="Add a reference image" w="100%" h="200px" (picked)="edit({ imagePath: $event })" (removed)="edit({ imagePath: null })" />
        <div class="card pad">
          <div class="label-large c-primary" style="margin-bottom:6px">Use this idea</div>
          <div class="body-medium">{{attachedTitle() ? 'Attached to “' + attachedTitle() + '”' : 'Not attached to any movie.'}}</div>
          <div class="row wrap gap-8" style="margin-top:10px">
            <button class="btn filled" [disabled]="!i.title.trim() && !i.content.trim()" (click)="confirmConvert.set(true)"><span class="mi mo s18">movie_creation</span>Make it a movie</button>
            <button class="btn outlined" (click)="picking.set(true)"><span class="mi mo s18">link</span>Attach</button>
          </div>
          @if (i.movieId != null) {
            <div class="col" style="align-items:flex-start">
              <button class="btn text" (click)="edit({ movieId: null })"><span class="mi mo s18">link_off</span>Detach</button>
              <button class="btn text" (click)="nav.workspace(i.movieId!)"><span class="mi mo s18">movie</span>Open movie</button>
            </div>
          }
        </div>
        <div class="label-small c-variant">Created {{created()}}</div>
        <div style="height:80px"></div>
      </div></div>
    }
  </div>
  @if (confirmConvert()) {
    <sc-confirm title="Create a movie from this idea?" text="A new movie project will be created using this idea's title and description as its concept. The idea stays in your library, attached to the new movie."
      confirmLabel="Create movie" (confirm)="convert()" (dismiss)="confirmConvert.set(false)" />
  }
  @if (confirmTrash()) {
    <sc-confirm title="Move this idea to Trash?" text="You can restore it from Library → Trash." confirmLabel="Move to Trash" [destructive]="true" (confirm)="trash()" (dismiss)="confirmTrash.set(false)" />
  }
  @if (picking()) {
    <sc-dialog title="Attach to a movie" (dismiss)="picking.set(false)">
      @if (!movies().length) { <div>No movie projects yet.</div> }
      <div style="max-height:380px;margin:0 -24px">
        @for (m of movies(); track m.id) {
          <div class="list-item" (click)="edit({ movieId: m.id }); picking.set(false)"><div class="col grow"><div class="body-large c-surface ellipsis">{{m.title}}</div><div class="body-medium c-variant">{{statusLabel(m.status)}}</div></div></div>
        }
      </div>
      <div actions><button class="btn text" (click)="picking.set(false)">Close</button></div>
    </sc-dialog>
  }`,
})
export class IdeaEditScreen implements OnInit, OnDestroy {
  nav = inject(Nav);
  private studio = inject(StudioRepository);
  id = input<string>('');
  idea = signal<Idea | null>(null);
  movies = live<Movie[]>(() => this.studio.activeMovies(), []);
  save = new AutoSave<Idea>(async i => { await this.studio.saveIdea(i); });
  types = IDEA_TYPES; typeLabel = (t: IdeaType) => IdeaType[t]; statusLabel = (s: ProjectStatus) => ProjectStatus[s];
  confirmConvert = signal(false); confirmTrash = signal(false); picking = signal(false);
  private gone = false;
  attachedTitle = computed(() => this.movies().find(m => m.id === this.idea()?.movieId)?.title ?? null);
  created = computed(() => Dates.dateTime(this.idea()?.createdAt ?? 0));

  async ngOnInit() {
    const i = await this.studio.getIdea(Number(this.id()));
    if (!i) { this.nav.back(); return; }
    this.idea.set(i);
  }
  edit(p: Partial<Idea>) { const i = this.idea(); if (!i) return; const n = { ...i, ...p }; this.idea.set(n); this.save.submit(n); }
  async convert() {
    await this.save.flush();
    const id = await this.studio.convertIdeaToMovie(this.idea()!.id);
    if (id != null) { this.gone = true; this.nav.replace(['/movie', id], { tab: 'OVERVIEW' }); }
  }
  async trash() { await this.save.flush(); await this.studio.trashIdea(this.idea()!.id); this.gone = true; this.nav.back(); }
  ngOnDestroy() {
    const i = this.idea();
    // Discard ideas that were opened but never written in.
    if (i && !this.gone && !i.title.trim() && !i.content.trim() && i.imagePath == null) this.save.flush().then(() => this.studio.deleteIdeaForever(i.id));
    else this.save.flush();
    this.save.dispose();
  }
}
