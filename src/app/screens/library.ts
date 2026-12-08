import { Component, computed, inject, input, signal } from '@angular/core';
import { db, live } from '../data/db';
import { Character, CharacterCategory, Dialogue, Idea, Movie } from '../data/models';
import { StudioRepository } from '../data/studio';
import { Dates, plural } from '../domain/utils';
import { ChoiceRow, ConfirmDialog, EmptyState, Field, SearchBox, Pager, Poster } from '../ui/common';
import { TopBar } from '../ui/shell';
import { Nav } from '../ui/nav';
import { CharacterAvatar, CharacterProfileSheet, DialogueCard, DialogueReader } from './parts';
import { UniverseList } from './universes';

/** Every movie with one-tap, read-only access to its full story and its formatted screenplay. */
@Component({
  selector: 'sc-read-list', standalone: true, imports: [EmptyState, Poster],
  template: `<div class="scroll-y fill"><div class="col gap-12" style="padding:4px 16px 24px 16px">
    @if (!movies().length) { <sc-empty icon="movie" title="Nothing to read yet" message="Stories and screenplays from your movies appear here, ready to read." /> }
    @for (m of movies(); track m.id) {
      <div class="card pad12">
        <div class="row">
          <sc-poster [path]="m.posterPath" [title]="m.title" [small]="true" style="width:56px;height:76px;border-radius:var(--r-sm);flex:none" />
          <div class="col grow" style="margin-left:14px">
            <div class="title-medium ellipsis">{{m.title}}</div>
            <div class="body-small c-variant ellipsis">{{sub(m)}}</div>
            @if (brief(m)) { <div class="body-small clamp-2" style="margin-top:2px">{{brief(m)}}</div> }
          </div>
        </div>
        <div class="row gap-8" style="margin-top:10px">
          <button class="btn tonal grow" (click)="nav.go(['/storyRead', m.id], { ro: true })"><span class="mi mo s18">menu_book</span>Story</button>
          <button class="btn outlined grow" (click)="nav.go(['/screenplayRead', m.id], { ro: true })"><span class="mi mo s18">description</span>Screenplay</button>
        </div>
      </div>
    }
  </div></div>`,
  styles: [':host{display:block;height:100%}'],
})
export class ReadList {
  nav = inject(Nav);
  movies = input<Movie[]>([]);
  sub = (m: Movie) => [m.genre, m.language].filter(s => s.trim()).join(' · ') || `Edited ${Dates.relative(m.updatedAt)}`;
  brief = (m: Movie) => m.logline.trim() || m.concept.trim();
}

@Component({
  selector: 'sc-all-dialogues', standalone: true, imports: [SearchBox, EmptyState, DialogueCard, DialogueReader],
  template: `<div class="scroll-y fill"><div class="col gap-10" style="padding:12px 16px 96px 16px">
    <div class="row gap-4">
      <sc-search class="grow" placeholder="Keyword, character or movie" [(value)]="query" />
      <button class="icon-btn" aria-label="Favourites only" (click)="favOnly.set(!favOnly())"><span class="mi" [class.mo]="!favOnly()" [style.color]="favOnly() ? 'var(--primary)' : 'var(--on-surface-variant)'">{{favOnly() ? 'star' : 'star_border'}}</span></button>
    </div>
    @if (dialogues() && !shown().length) { <sc-empty icon="chat_bubble_outline" title="No dialogues" message="Dialogues you write in any movie appear here, searchable across all your films." /> }
    @for (d of shown(); track d.id) {
      <sc-dialogue-card [d]="d" [characterName]="names().get(d.characterId ?? -1) ?? null" [movieTitle]="titles().get(d.movieId) ?? null" [favorable]="false" [deletable]="false" (open)="reading.set(d)" />
    }
  </div></div>
  @if (reading(); as d) { <sc-dialogue-reader [d]="d" [character]="names().get(d.characterId ?? -1) ?? null" [movie]="titles().get(d.movieId) ?? null" (dismiss)="reading.set(null)" /> }`,
  styles: [':host{display:block;height:100%}'],
})
export class AllDialogues {
  titles = input(new Map<number, string>());
  dialogues = live<Dialogue[] | null>(async () => (await db.dialogues.toArray()).sort((a, b) => b.updatedAt - a.updatedAt), null);
  characters = live<Character[]>(() => db.characters.toArray(), []);
  names = computed(() => new Map(this.characters().map(c => [c.id, c.name])));
  query = signal(''); favOnly = signal(false); reading = signal<Dialogue | null>(null);
  shown = computed(() => {
    const q = this.query().trim().toLowerCase(); const t = this.titles();
    return (this.dialogues() ?? []).filter(d => t.has(d.movieId) && (!this.favOnly() || d.isFavorite) && (!q || d.text.toLowerCase().includes(q) ||
      (this.names().get(d.characterId ?? -1) ?? '').toLowerCase().includes(q) || (t.get(d.movieId) ?? '').toLowerCase().includes(q)));
  });
}

@Component({
  selector: 'sc-all-characters', standalone: true, imports: [SearchBox, EmptyState, CharacterAvatar, CharacterProfileSheet],
  template: `<div class="scroll-y fill"><div class="col gap-10" style="padding:12px 16px 96px 16px">
    <sc-search placeholder="Character or movie" [(value)]="query" />
    @if (characters() && !shown().length) { <sc-empty icon="people" title="No characters" message="Characters from every movie appear here." /> }
    @for (c of shown(); track c.id) {
      <div class="card click pad12 row" (click)="open.set(c)">
        <sc-char-avatar [c]="c" [size]="44" />
        <div class="col grow" style="margin-left:12px"><div class="title-medium ellipsis">{{c.name}}</div>
          <div class="body-small c-variant ellipsis">{{cat(c)}} · {{titles().get(c.movieId) ?? ''}}</div></div>
      </div>
    }
  </div></div>
  @if (open(); as c) { <sc-character-sheet [c]="c" [movie]="titles().get(c.movieId) ?? ''" (dismiss)="open.set(null)" /> }`,
  styles: [':host{display:block;height:100%}'],
})
export class AllCharacters {
  titles = input(new Map<number, string>());
  characters = live<Character[] | null>(async () => (await db.characters.toArray()).sort((a, b) => a.name.localeCompare(b.name)), null);
  query = signal(''); open = signal<Character | null>(null);
  cat = (c: Character) => CharacterCategory[c.category];
  shown = computed(() => {
    const q = this.query().trim().toLowerCase(); const t = this.titles();
    return (this.characters() ?? []).filter(c => t.has(c.movieId) && (!q || c.name.toLowerCase().includes(q) || (t.get(c.movieId) ?? '').toLowerCase().includes(q)));
  });
}

@Component({
  selector: 'sc-library', standalone: true, styles: ['.lib-head{touch-action:pan-y}'], imports: [TopBar, ChoiceRow, Pager, ReadList, AllDialogues, AllCharacters, UniverseList],
  template: `<div class="screen">
    <sc-topbar title="Library" [back]="false">
      <button class="icon-btn" aria-label="Trash" (click)="nav.go(['/trash'])"><span class="mi mo">delete_sweep</span></button>
    </sc-topbar>
    <div class="lib-head" (pointerdown)="swipeStart($event)" (pointerup)="swipeEnd($event)" (pointercancel)="sx = null">
    <div class="px-16" style="padding-top:6px;padding-bottom:6px">
      <button class="search-pill" (click)="nav.go(['/search'])"><span class="mi s22 c-primary">search</span><span class="c-variant ellipsis">Search stories, screenplays, characters…</span></button>
    </div>
    <div class="px-16" style="padding-top:8px;padding-bottom:8px"><sc-choice-row [options]="[0, 1, 2, 3]" [(selected)]="tab" [labelOf]="tabLabel" /></div>
    </div>
    <div class="screen-body">
      <sc-pager [count]="4" [(index)]="tab">
        <ng-template let-i>
          @switch (i) {
            @case (0) { <sc-read-list [movies]="movies()" /> }
            @case (1) { <sc-all-dialogues [titles]="titles()" /> }
            @case (2) { <sc-all-characters [titles]="titles()" /> }
            @default { <sc-universe-list /> }
          }
        </ng-template>
      </sc-pager>
    </div>
  </div>`,
})
export class LibraryScreen {
  nav = inject(Nav);
  private studio = inject(StudioRepository);
  movies = live<Movie[]>(() => this.studio.activeMovies(), []);
  titles = computed(() => new Map(this.movies().map(m => [m.id, m.title])));
  tab = signal(0);
  tabLabel = (i: number) => ['Read', 'Dialogues', 'Characters', 'Universes'][i];
  /** A sideways swipe on the search bar or the tab row moves between the Library tabs (not to Settings). */
  sx: number | null = null; private sy = 0;
  swipeStart(e: PointerEvent) { if (e.pointerType !== 'mouse') { this.sx = e.clientX; this.sy = e.clientY; } }
  swipeEnd(e: PointerEvent) {
    if (this.sx == null) return;
    const dx = e.clientX - this.sx, dy = e.clientY - this.sy; this.sx = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    const next = this.tab() + (dx < 0 ? 1 : -1);
    if (next >= 0 && next <= 3) this.tab.set(next);
  }
}

@Component({
  selector: 'sc-trash', standalone: true, imports: [TopBar, EmptyState, ConfirmDialog],
  template: `<div class="screen">
    <sc-topbar title="Trash" (goBack)="nav.back()">
      @if (movies().length || ideas().length) { <button class="btn text danger" (click)="emptyAll()">Empty</button> }
    </sc-topbar>
    <div class="screen-body scroll-y"><div class="col gap-10" style="padding:16px">
      <div class="body-small c-variant">Nothing is ever deleted automatically. Items stay here until you delete them permanently.</div>
      @if (!movies().length && !ideas().length) { <sc-empty icon="delete_sweep" title="Trash is empty" message="Deleted movies and ideas appear here." /> }
      @if (movies().length) { <div class="label-large c-primary">Movies</div> }
      @for (m of movies(); track m.id) {
        <div class="card pad12 row">
          <div class="col grow"><div class="title-medium ellipsis">{{m.title}}</div><div class="body-small c-variant">Deleted {{dt(m.deletedAt)}}</div></div>
          <button class="icon-btn" aria-label="Restore" (click)="studio.restoreFromTrash(m.id)"><span class="mi mo c-primary">restore_from_trash</span></button>
          <button class="icon-btn" aria-label="Delete forever" (click)="ask('Permanently delete “' + m.title + '” with its story, screenplay, characters and all content? This cannot be undone.', delMovie(m))"><span class="mi mo c-error">delete_forever</span></button>
        </div>
      }
      @if (ideas().length) { <div class="label-large c-primary">Ideas</div> }
      @for (i of ideas(); track i.id) {
        <div class="card pad12 row">
          <div class="col grow"><div class="title-medium ellipsis">{{i.title.trim() || 'Untitled idea'}}</div><div class="body-small c-variant">Deleted {{dt(i.deletedAt)}}</div></div>
          <button class="icon-btn" aria-label="Restore" (click)="studio.restoreIdea(i.id)"><span class="mi mo c-primary">restore_from_trash</span></button>
          <button class="icon-btn" aria-label="Delete forever" (click)="ask('Permanently delete this idea?', delIdea(i))"><span class="mi mo c-error">delete_forever</span></button>
        </div>
      }
    </div></div>
  </div>
  @if (confirm(); as c) {
    <sc-confirm title="Delete permanently?" [text]="c.text" confirmLabel="Delete forever" [destructive]="true" (confirm)="c.action()" (dismiss)="confirm.set(null)" />
  }`,
})
export class TrashScreen {
  nav = inject(Nav);
  studio = inject(StudioRepository);
  movies = live<Movie[]>(() => this.studio.trashMovies(), []);
  ideas = live<Idea[]>(() => this.studio.ideaTrash(), []);
  confirm = signal<{ text: string; action: () => void } | null>(null);
  dt = (t: number | null) => Dates.dateTime(t ?? 0);
  ask(text: string, action: () => void) { this.confirm.set({ text, action }); }
  delMovie(m: Movie) { return () => this.studio.deleteForever(m.id); }
  delIdea(i: Idea) { return () => this.studio.deleteIdeaForever(i.id); }
  emptyAll() {
    const ms = this.movies(), is = this.ideas();
    this.ask(`Permanently delete everything in the Trash (${plural(ms.length, 'movie')}, ${plural(is.length, 'idea')})? This cannot be undone.`, async () => {
      for (const m of ms) await this.studio.deleteForever(m.id);
      for (const i of is) await this.studio.deleteIdeaForever(i.id);
    });
  }
}
