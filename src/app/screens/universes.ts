import { Component, computed, inject, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { liveQuery } from 'dexie';
import { db, live } from '../data/db';
import { Character, CharacterCategory, Movie, ProjectStatus, Universe, UniverseCharacter, UniverseMovie } from '../data/models';
import { StudioRepository } from '../data/studio';
import { formatName, formatOf } from '../domain/formats';
import { plural } from '../domain/utils';
import { AutoSave } from '../ui/autosave';
import { ConfirmDialog, Dialog, EmptyState, Field, ImagePickerBox, Menu, Poster, SaveIndicator, SearchBox, SoftField, UndoHost, WindowSize } from '../ui/common';
import { TopBar } from '../ui/shell';
import { Nav } from '../ui/nav';
import { CharacterAvatar, Sheet } from './parts';
import { showToast } from '../platform/platform';

/*
 * UNIVERSES
 *
 * A universe joins movies that were written on their own into one shared world, and lets characters from any of
 * them belong to it. Everything is a link: connecting never copies or moves a movie or a character, and
 * disconnecting (or deleting the universe) never deletes one. A movie or a character can be in several universes,
 * but only once in each.
 */

/** One row in the "Connect" sheet. */
export interface PickItem { id: number; title: string; sub: string; group: string; poster?: string | null; character?: Character; }

/**
 * A bottom sheet for choosing several movies or characters at once: search, filter by movie, tick, then Connect.
 * Ones already connected are shown ticked and can't be picked twice.
 */
@Component({
  selector: 'sc-connect-sheet', standalone: true, imports: [Sheet, SearchBox, EmptyState, Poster, CharacterAvatar],
  template: `<sc-sheet [tall]="true" (dismiss)="dismiss.emit()">
    <div class="head">
      <div class="title-large">{{title()}}</div>
      <div class="body-small c-variant">{{hint()}}</div>
      <div style="margin-top:12px"><sc-search [placeholder]="searchHint()" [(value)]="query" /></div>
      @if (groups().length > 1) {
        <div class="chip-row" style="padding:10px 0 2px 0">
          <button class="chip" [class.selected]="group() == null" (click)="group.set(null)">All</button>
          @for (g of groups(); track g) { <button class="chip" [class.selected]="group() === g" (click)="group.set(group() === g ? null : g)">{{g}}</button> }
        </div>
      }
    </div>
    <div class="list">
      @if (!shown().length) {
        <sc-empty [icon]="kind() === 'movie' ? 'movie' : 'people'" [title]="items().length ? 'Nothing matches' : empty()" [message]="items().length ? 'Try another word or filter.' : ''" />
      }
      @for (it of shown(); track it.id) {
        <button type="button" class="pick" [class.on]="isOn(it.id)" [disabled]="linked().has(it.id)" (click)="toggle(it.id)" [attr.aria-pressed]="isOn(it.id)">
          @if (it.character) { <sc-char-avatar [c]="it.character" [size]="40" /> }
          @else { <sc-poster class="ps" [path]="it.poster ?? null" [title]="it.title" [small]="true" /> }
          <span class="col grow" style="min-width:0;text-align:left">
            <span class="title-medium ellipsis">{{it.title}}</span>
            <span class="body-small c-variant ellipsis">{{linked().has(it.id) ? 'Already connected' : it.sub}}</span>
          </span>
          <span class="tick"><span class="mi s18">check</span></span>
        </button>
      }
    </div>
    <div class="foot row gap-8">
      <span class="body-medium c-variant grow">{{chosen().size ? plural(chosen().size, kind()) + ' selected' : 'Nothing selected'}}</span>
      <button class="btn text" (click)="dismiss.emit()">Cancel</button>
      <button class="btn filled" [disabled]="!chosen().size" (click)="done()"><span class="mi s18">link</span>Connect</button>
    </div>
  </sc-sheet>`,
  styles: [`.head{padding:0 20px 8px 20px;flex:none} .list{flex:1 1 auto;overflow-y:auto;min-height:120px;padding:4px 12px;overscroll-behavior:contain}
    .pick{display:flex;align-items:center;gap:14px;width:100%;border:none;background:none;cursor:pointer;padding:8px;border-radius:14px;color:var(--on-surface);min-height:60px}
    .pick:hover{background:color-mix(in srgb, var(--on-surface) 5%, transparent)}
    .pick.on{background:color-mix(in srgb, var(--primary) 10%, transparent)}
    .pick:disabled{cursor:default;opacity:.55}
    .ps{width:34px;height:46px;border-radius:8px;flex:none}
    .tick{width:24px;height:24px;border-radius:7px;border:2px solid var(--outline);display:flex;align-items:center;justify-content:center;color:transparent;flex:none;transition:all .12s}
    .pick.on .tick,.pick:disabled .tick{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}
    .foot{padding:10px 16px 4px 20px;border-top:1px solid var(--outline-variant);flex:none}`],
})
export class ConnectSheet {
  kind = input<'movie' | 'character'>('movie');
  title = input('');
  hint = input('');
  searchHint = input('Search');
  empty = input('Nothing to connect yet');
  items = input<PickItem[]>([]);
  linked = input<Set<number>>(new Set());
  connect = output<number[]>();
  dismiss = output<void>();
  query = signal(''); group = signal<string | null>(null); chosen = signal(new Set<number>());
  plural = plural;
  groups = computed(() => [...new Set(this.items().map(i => i.group).filter(Boolean))]);
  shown = computed(() => {
    const q = this.query().trim().toLowerCase(); const g = this.group();
    return this.items().filter(i => (g == null || i.group === g) && (!q || i.title.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q)))
      .sort((a, b) => Number(this.linked().has(a.id)) - Number(this.linked().has(b.id)));
  });
  isOn = (id: number) => this.chosen().has(id) || this.linked().has(id);
  toggle(id: number) { this.chosen.update(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); }
  done() { this.connect.emit([...this.chosen()]); this.dismiss.emit(); }
}

/** New universe: a name, a few words, and (optionally) the movies it starts with. */
@Component({
  selector: 'sc-new-universe', standalone: true, imports: [Dialog, Field, Poster, SearchBox],
  template: `<sc-dialog title="New universe" (dismiss)="dismiss.emit()">
    <div class="col gap-12">
      <sc-field label="Universe name *" [(value)]="name" caps="words" enterHint="next" />
      <sc-field label="What connects these films? (optional)" [(value)]="description" [multi]="true" [minLines]="2" />
      <div class="col gap-6">
        <div class="row"><span class="label-large c-primary grow">Connect movies</span><span class="label-medium c-variant">{{picked().size}} selected</span></div>
        @if (!movies().length) { <div class="body-small c-variant">No movies yet. You can connect movies any time later.</div> }
        @else {
          @if (movies().length > 6) { <sc-search placeholder="Find a movie" [(value)]="query" /> }
          <div class="mlist">
            @for (m of shown(); track m.id) {
              <button type="button" class="mrow" [class.on]="picked().has(m.id)" (click)="toggle(m.id)" [attr.aria-pressed]="picked().has(m.id)">
                <sc-poster class="ps" [path]="m.posterPath" [title]="m.title" [small]="true" />
                <span class="col grow" style="min-width:0;text-align:left"><span class="body-large ellipsis c-surface">{{m.title}}</span>
                  <span class="body-small c-variant ellipsis">{{fmt(m)}}</span></span>
                <span class="tick"><span class="mi s18">check</span></span>
              </button>
            }
          </div>
        }
      </div>
    </div>
    <div actions>
      <button class="btn text" (click)="dismiss.emit()">Cancel</button>
      <button class="btn filled" [disabled]="!name().trim()" (click)="create.emit({ name: name().trim(), description: description().trim(), movieIds: ordered() }); dismiss.emit()">Create</button>
    </div>
  </sc-dialog>`,
  styles: [`.mlist{display:flex;flex-direction:column;gap:2px;max-height:280px;overflow-y:auto;margin:0 -8px;padding:0 4px}
    .mrow{display:flex;align-items:center;gap:12px;border:none;background:none;border-radius:12px;padding:6px 8px;cursor:pointer;min-height:56px;width:100%}
    .mrow:hover{background:color-mix(in srgb, var(--on-surface) 5%, transparent)} .mrow.on{background:color-mix(in srgb, var(--primary) 10%, transparent)}
    .ps{width:30px;height:42px;border-radius:6px;flex:none}
    .tick{width:22px;height:22px;border-radius:6px;border:2px solid var(--outline);display:flex;align-items:center;justify-content:center;color:transparent;flex:none}
    .mrow.on .tick{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}`],
})
export class NewUniverseDialog {
  private studio = inject(StudioRepository);
  preselect = input<number[]>([]);
  movies = live<Movie[]>(() => this.studio.activeMovies(), []);
  name = signal(''); description = signal(''); query = signal('');
  picked = signal(new Set<number>());
  create = output<{ name: string; description: string; movieIds: number[] }>();
  dismiss = output<void>();
  ngOnInit() { this.picked.set(new Set(this.preselect())); }
  shown = computed(() => { const q = this.query().trim().toLowerCase(); return this.movies().filter(m => !q || m.title.toLowerCase().includes(q)); });
  /** Movies in the order they were ticked. */
  ordered() { return [...this.picked()]; }
  fmt = (m: Movie) => [formatName(m.format), m.genre].filter(s => s.trim()).join(' · ');
  toggle(id: number) { this.picked.update(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); }
}

/** A universe in a list: the posters of its first movies, its name and its counts. */
@Component({
  selector: 'sc-universe-card', standalone: true, imports: [Poster],
  template: `<div class="card click uc" (click)="open.emit()" role="button" tabindex="0" (keydown.enter)="open.emit()">
    <div class="stack">
      @for (m of movies().slice(0, 3); track m.id; let i = $index) {
        <sc-poster class="sp" [path]="m.posterPath" [title]="m.title" [small]="true" [style.left.px]="i * 22" [style.z-index]="3 - i" />
      }
      @if (!movies().length) { <div class="sp none"><span class="mi mo">public</span></div> }
    </div>
    <div class="col grow" style="min-width:0">
      <div class="title-medium ellipsis">{{u().name}}</div>
      <div class="label-medium c-primary">{{plural(movies().length, 'movie')}} · {{plural(characters(), 'character')}}</div>
      @if (u().description.trim()) { <div class="body-small c-variant clamp-2">{{u().description}}</div> }
    </div>
    <span class="mi c-variant">chevron_right</span>
  </div>`,
  styles: [`:host{display:block;min-width:0} .uc{flex-direction:row;align-items:center;gap:14px;padding:12px}
    .stack{position:relative;width:92px;height:64px;flex:none}
    .sp{position:absolute;top:0;width:46px;height:64px;border-radius:8px;border:2px solid var(--surface-container);box-shadow:0 2px 6px rgba(0,0,0,.15)}
    .sp.none{left:0;display:flex;align-items:center;justify-content:center;background:var(--primary-container);color:var(--on-primary-container);width:64px;border-radius:14px}`],
})
export class UniverseCard {
  u = input.required<Universe>();
  movies = input<Movie[]>([]);
  characters = input(0);
  open = output<void>();
  plural = plural;
}

/** Every universe, with a button to make one. Used as a Library tab and as its own screen. */
@Component({
  selector: 'sc-universe-list', standalone: true, imports: [EmptyState, UniverseCard, NewUniverseDialog],
  template: `<div class="scroll-y fill"><div class="col gap-10" style="padding:12px 16px 96px 16px">
    <div class="row gap-8">
      <div class="col grow"><div class="label-large c-primary">Cinematic universes</div>
        <div class="body-small c-variant">Join movies you wrote on their own into one shared world.</div></div>
      <button class="btn tonal" (click)="creating.set(true)"><span class="mi s18">add</span>Universe</button>
    </div>
    @if (list() && !list()!.length) {
      <sc-empty icon="public" title="No universes yet" message="Create a universe, then connect movies and characters you already have. Nothing is copied or moved.">
        <button class="btn filled" (click)="creating.set(true)">Create a universe</button>
      </sc-empty>
    }
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px">
      @for (x of list() ?? []; track x.u.id) { <sc-universe-card [u]="x.u" [movies]="x.movies" [characters]="x.characters" (open)="nav.go(['/universe', x.u.id])" /> }
    </div>
  </div></div>
  @if (creating()) { <sc-new-universe (create)="create($event)" (dismiss)="creating.set(false)" /> }`,
  styles: [':host{display:block;height:100%}'],
})
export class UniverseList {
  nav = inject(Nav);
  private studio = inject(StudioRepository);
  list = live(() => this.studio.universeSummaries(), null as { u: Universe; movies: Movie[]; characters: number }[] | null);
  creating = signal(false);
  async create(e: { name: string; description: string; movieIds: number[] }) {
    const id = await this.studio.createUniverse(e.name, e.description, e.movieIds);
    this.nav.go(['/universe', id]);
  }
}

/** The universes screen opened from My Movies. */
@Component({
  selector: 'sc-universes-screen', standalone: true, imports: [TopBar, UniverseList],
  template: `<div class="screen"><sc-topbar title="Universes" (goBack)="nav.back()" /><div class="screen-body"><sc-universe-list /></div></div>`,
})
export class UniversesScreen { nav = inject(Nav); }

/** Quick new movie from inside a universe: a title and its format. */
@Component({
  selector: 'sc-new-universe-movie', standalone: true, imports: [Dialog, Field],
  template: `<sc-dialog title="New movie in this universe" (dismiss)="dismiss.emit()">
    <div class="col gap-12">
      <sc-field label="Movie title *" [(value)]="title" caps="words" />
      <div class="label-large c-variant">Format</div>
      <div class="row wrap gap-8">
        @for (f of formats; track f.name) {
          <button class="chip" [class.selected-strong]="f.name === format()" (click)="format.set(f.name)"><span class="mi mo s16">{{f.icon}}</span>{{f.name}}</button>
        }
      </div>
    </div>
    <div actions>
      <button class="btn text" (click)="dismiss.emit()">Cancel</button>
      <button class="btn filled" [disabled]="!title().trim()" (click)="create.emit({ title: title().trim(), format: format() }); dismiss.emit()">Create</button>
    </div>
  </sc-dialog>`,
})
export class NewUniverseMovieDialog {
  formats = [formatOf('Feature Film'), formatOf('Short Film'), formatOf('Web Series'), formatOf('TV Series'), formatOf('Documentary'), formatOf('Anthology'), formatOf('Music Video'), formatOf('Other')];
  title = signal(''); format = signal('Feature Film');
  create = output<{ title: string; format: string }>(); dismiss = output<void>();
}

/** One universe: its story world, its movies (in order) and its characters. */
@Component({
  selector: 'sc-universe', standalone: true,
  imports: [Menu, SoftField, ImagePickerBox, SaveIndicator, Poster, CharacterAvatar, ConnectSheet, ConfirmDialog, NewUniverseMovieDialog],
  template: `<div class="screen">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" (click)="save.flush(); nav.back()"><span class="mi">arrow_back</span></button>
      <div class="title"><div class="main ellipsis">{{u()?.name || 'Universe'}}</div><div class="sub">Universe</div></div>
      <button class="icon-btn" aria-label="More" (click)="more.toggle($event)"><span class="mi mo">more_vert</span></button>
      <sc-menu #more>
        <button class="menu-item" (click)="connectingMovies.set(true)"><span class="mi mo">movie</span>Connect movies</button>
        <button class="menu-item" (click)="connectingChars.set(true)"><span class="mi mo">people</span>Connect characters</button>
        <div class="menu-divider"></div>
        <button class="menu-item danger" (click)="confirmDelete.set(true)"><span class="mi mo">delete</span>Delete universe</button>
      </sc-menu>
    </div>
    @if (u(); as uv) {
      <div class="screen-body scroll-y"><div class="max-1100 col gap-14" style="padding:12px 16px 96px 16px">
        <div class="soft-card">
          <div class="row top">
            <sc-image-picker [path]="uv.coverPath" label="Add cover" w="96px" h="128px" (picked)="edit({ coverPath: $event })" (removed)="edit({ coverPath: null })" />
            <div class="col grow gap-10" style="margin-left:14px;min-width:0">
              <sc-soft-field label="Universe name" caps="words" [value]="uv.name" (valueChange)="edit({ name: $event })" />
              <div class="row wrap gap-6">
                <span class="pill"><span class="mi mo s16">movie</span>{{plural(movies().length, 'movie')}}</span>
                <span class="pill"><span class="mi mo s16">people</span>{{plural(chars().length, 'character')}}</span>
              </div>
              <sc-save-indicator [status]="save.status()" [lastSaved]="save.lastSaved()" />
            </div>
          </div>
          <sc-soft-field label="What connects these films" [minLines]="2" placeholder="The shared world, the timeline or the event that ties every story together." [value]="uv.description" (valueChange)="edit({ description: $event })" />
          <sc-soft-field label="Universe rules and lore" [minLines]="3" placeholder="Rules of this world, history, places, organisations…" [value]="uv.notes" (valueChange)="edit({ notes: $event })" />
        </div>

        <div class="cols" [class.two]="win.wide()">
          <div class="soft-card">
            <div class="row gap-8">
              <div class="col grow"><div class="label-large c-primary">Movies</div><div class="body-small c-variant">In universe order. Tap a movie to open it.</div></div>
              <button class="btn tonal small" (click)="addMenu.toggle($event)"><span class="mi s18">add</span>Add</button>
              <sc-menu #addMenu>
                <button class="menu-item" (click)="connectingMovies.set(true)"><span class="mi mo">link</span>Connect existing movies</button>
                <button class="menu-item" (click)="newMovie.set(true)"><span class="mi mo">add_circle_outline</span>New movie in this universe</button>
              </sc-menu>
            </div>
            @if (!movies().length) {
              <div class="emptybox"><span class="mi mo">movie</span><span class="body-medium">No movies connected yet.</span>
                <button class="btn outlined small" (click)="connectingMovies.set(true)"><span class="mi s18">link</span>Connect movies</button></div>
            }
            @for (x of movies(); track x.movie.id; let i = $index, f = $first, l = $last) {
              <div class="lrow">
                <span class="ord">{{i + 1}}</span>
                <button class="lmain" (click)="nav.workspace(x.movie.id)">
                  <sc-poster class="ps" [path]="x.movie.posterPath" [title]="x.movie.title" [small]="true" />
                  <span class="col grow" style="min-width:0;text-align:left"><span class="title-small ellipsis c-surface">{{x.movie.title}}</span>
                    <span class="body-small c-variant ellipsis">{{movieSub(x.movie)}}</span></span>
                </button>
                <button class="icon-btn s40" aria-label="Movie options" (click)="mm.toggle($event)"><span class="mi mo s20">more_vert</span></button>
                <sc-menu #mm>
                  <button class="menu-item" (click)="nav.workspace(x.movie.id)"><span class="mi mo">open_in_new</span>Open movie</button>
                  @if (!f) { <button class="menu-item" (click)="moveMovie(i, -1)"><span class="mi mo">arrow_upward</span>Move earlier</button> }
                  @if (!l) { <button class="menu-item" (click)="moveMovie(i, 1)"><span class="mi mo">arrow_downward</span>Move later</button> }
                  <div class="menu-divider"></div>
                  <button class="menu-item danger" (click)="disconnectMovie(x.link, x.movie)"><span class="mi mo">link_off</span>Disconnect</button>
                </sc-menu>
              </div>
            }
          </div>

          <div class="soft-card">
            <div class="row gap-8">
              <div class="col grow"><div class="label-large c-primary">Characters</div><div class="body-small c-variant">From any movie. Tap to open a profile.</div></div>
              <button class="btn tonal small" (click)="connectingChars.set(true)"><span class="mi s18">link</span>Connect</button>
            </div>
            @if (!chars().length) {
              <div class="emptybox"><span class="mi mo">people</span><span class="body-medium">No characters connected yet.</span>
                <button class="btn outlined small" (click)="connectingChars.set(true)"><span class="mi s18">link</span>Connect characters</button></div>
            }
            @for (x of chars(); track x.character.id) {
              <div class="lrow">
                <button class="lmain" (click)="nav.go(['/character', x.character.id])">
                  <sc-char-avatar [c]="x.character" [size]="40" />
                  <span class="col grow" style="min-width:0;text-align:left"><span class="title-small ellipsis c-surface">{{x.character.name}}</span>
                    <span class="body-small c-variant ellipsis">{{catLabel(x.character)}} · {{x.movie.title}}</span></span>
                </button>
                <button class="icon-btn s40" [attr.aria-label]="'Disconnect ' + x.character.name" (click)="disconnectChar(x.link, x.character)"><span class="mi mo s20">link_off</span></button>
              </div>
            }
          </div>
        </div>
      </div></div>
    }
  </div>
  @if (connectingMovies()) {
    <sc-connect-sheet kind="movie" title="Connect movies" hint="Tick the movies that belong to this universe. They stay exactly as they are."
      searchHint="Find a movie" empty="No movies yet" [items]="movieItems()" [linked]="linkedMovies()" (connect)="connectMovies($event)" (dismiss)="connectingMovies.set(false)" />
  }
  @if (connectingChars()) {
    <sc-connect-sheet kind="character" title="Connect characters" hint="Pick characters from any of your movies. Characters of connected movies are listed first."
      searchHint="Find a character or movie" empty="No characters yet" [items]="charItems()" [linked]="linkedChars()" (connect)="connectChars($event)" (dismiss)="connectingChars.set(false)" />
  }
  @if (newMovie()) { <sc-new-universe-movie (create)="createMovie($event)" (dismiss)="newMovie.set(false)" /> }
  @if (confirmDelete()) {
    <sc-confirm [title]="'Delete “' + (u()?.name ?? '') + '”?'" text="Only the universe and its connections are removed. Every movie and character stays exactly as it is."
      confirmLabel="Delete" [destructive]="true" (confirm)="remove()" (dismiss)="confirmDelete.set(false)" />
  }`,
  styles: [`.pill{display:inline-flex;align-items:center;gap:4px;padding:3px 10px 3px 8px;border-radius:999px;background:var(--secondary-container);color:var(--on-secondary-container);font-size:.75rem;font-weight:500}
    .cols{display:grid;grid-template-columns:1fr;gap:14px;align-items:start} .cols.two{grid-template-columns:1fr 1fr}
    .lrow{display:flex;align-items:center;gap:6px;min-height:56px}
    .lmain{display:flex;align-items:center;gap:12px;flex:1 1 0;min-width:0;border:none;background:none;cursor:pointer;padding:6px;border-radius:12px;color:inherit}
    .lmain:hover{background:color-mix(in srgb, var(--on-surface) 5%, transparent)}
    .ord{width:22px;text-align:center;font-size:.75rem;font-weight:600;color:var(--primary);flex:none}
    .ps{width:34px;height:46px;border-radius:7px;flex:none}
    .emptybox{display:flex;flex-direction:column;align-items:center;gap:8px;padding:18px 8px;border:1px dashed var(--outline-variant);border-radius:16px;color:var(--on-surface-variant);text-align:center}`],
})
export class UniverseScreen implements OnInit, OnDestroy {
  nav = inject(Nav);
  win = inject(WindowSize);
  private studio = inject(StudioRepository);
  private undo = inject(UndoHost);
  idParam = input<string>('', { alias: 'id' });
  private id = computed(() => Number(this.idParam()));
  u = signal<Universe | null>(null);
  movies = live(() => this.studio.universeMovies(this.id()), [] as { link: UniverseMovie; movie: Movie }[]);
  chars = live(() => this.studio.universeCharacters(this.id()), [] as { link: UniverseCharacter; character: Character; movie: Movie }[]);
  allMovies = live(() => this.studio.activeMovies(), [] as Movie[]);
  allChars = live(() => this.studio.allCharactersWithMovies(), [] as { character: Character; movie: Movie }[]);
  connectingMovies = signal(false); connectingChars = signal(false); newMovie = signal(false); confirmDelete = signal(false);
  save = new AutoSave<Universe>(u => this.studio.updateUniverse(u));
  plural = plural;
  private sub: { unsubscribe(): void } | null = null;

  linkedMovies = computed(() => new Set(this.movies().map(x => x.movie.id)));
  linkedChars = computed(() => new Set(this.chars().map(x => x.character.id)));
  movieItems = computed<PickItem[]>(() => this.allMovies().map(m => ({ id: m.id, title: m.title, sub: this.movieSub(m), group: formatName(m.format), poster: m.posterPath })));
  charItems = computed<PickItem[]>(() => {
    const inU = this.linkedMovies();
    return [...this.allChars()].sort((a, b) => Number(inU.has(b.movie.id)) - Number(inU.has(a.movie.id)))
      .map(x => ({ id: x.character.id, title: x.character.name, sub: `${CharacterCategory[x.character.category]} · ${x.movie.title}`, group: x.movie.title, character: x.character }));
  });
  catLabel = (c: Character) => CharacterCategory[c.category];
  movieSub = (m: Movie) => [formatName(m.format), ProjectStatus[m.status]].join(' · ');

  async ngOnInit() {
    const u = await this.studio.getUniverse(this.id());
    if (!u) { this.nav.back(); return; }
    this.u.set(u);
    this.sub = liveQuery(() => db.universes.get(this.id())).subscribe(v => {
      if (!v) { if (!this.deleting) this.nav.back(); return; }
      if (!this.save.hasPending) this.u.set(v);
    });
  }
  private deleting = false;
  ngOnDestroy() { this.sub?.unsubscribe(); this.save.dispose(); }
  edit(p: Partial<Universe>) { const u = this.u(); if (!u) return; const n = { ...u, ...p }; this.u.set(n); this.save.submit(n); }

  async connectMovies(ids: number[]) {
    await this.save.flush();
    const n = await this.studio.addMoviesTo(this.id(), ids);
    if (n) showToast(`${plural(n, 'movie')} connected`);
  }
  async connectChars(ids: number[]) {
    await this.save.flush();
    const n = await this.studio.addCharactersTo(this.id(), ids);
    if (n) showToast(`${plural(n, 'character')} connected`);
  }
  async createMovie(e: { title: string; format: string }) {
    await this.save.flush();
    const id = await this.studio.createMovie(e.title, '', '', '', { format: e.format });
    await this.studio.addMoviesTo(this.id(), [id]);
    this.nav.workspace(id, 'OVERVIEW');
  }
  async disconnectMovie(l: UniverseMovie, m: Movie) {
    await this.studio.removeMovieFrom(l.universeId, l.movieId);
    this.undo.show(`“${m.title}” disconnected. The movie is unchanged.`, () => this.studio.restoreMovieLink(l));
  }
  async disconnectChar(l: UniverseCharacter, c: Character) {
    await this.studio.removeCharacterFrom(l.universeId, l.characterId);
    this.undo.show(`${c.name} disconnected. The character is unchanged.`, () => this.studio.restoreCharacterLink(l));
  }
  async moveMovie(i: number, by: number) {
    const ids = this.movies().map(x => x.movie.id); const j = i + by;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await this.studio.reorderUniverseMovies(this.id(), ids);
  }
  async remove() {
    await this.save.flush();
    this.deleting = true;
    const gone = await this.studio.deleteUniverse(this.id());
    this.nav.back();
    if (gone) this.undo.show(`Universe “${gone.u.name}” deleted`, () => this.studio.restoreUniverse(gone));
  }
}

/** On a movie's Overview: the universes it belongs to, and adding it to one. */
@Component({
  selector: 'sc-movie-universes', standalone: true, imports: [Menu, NewUniverseDialog],
  template: `<div class="soft-card">
    <div class="row gap-8">
      <div class="col grow"><div class="label-large c-primary">Universe</div>
        <div class="body-small c-variant">{{mine().length ? 'This movie is part of:' : 'Connect this movie to a shared cinematic universe.'}}</div></div>
      <button class="btn tonal small" (click)="m.toggle($event)"><span class="mi s18">add</span>Add</button>
      <sc-menu #m>
        @if (others().length) { <div class="menu-heading">Add to universe</div> }
        @for (u of others(); track u.id) { <button class="menu-item" (click)="addTo(u)"><span class="mi mo">public</span><span class="grow ellipsis">{{u.name}}</span></button> }
        @if (others().length) { <div class="menu-divider"></div> }
        <button class="menu-item" (click)="creating.set(true)"><span class="mi mo">add_circle_outline</span>New universe…</button>
      </sc-menu>
    </div>
    @if (mine().length) {
      <div class="row wrap gap-8">
        @for (u of mine(); track u.id) {
          <span class="uchip"><button class="ulink" (click)="nav.go(['/universe', u.id])"><span class="mi mo s16">public</span><span class="ellipsis">{{u.name}}</span></button>
            <button class="ux" [attr.aria-label]="'Remove from ' + u.name" (click)="removeFrom(u)"><span class="mi s16">close</span></button></span>
        }
      </div>
    }
  </div>
  @if (creating()) { <sc-new-universe [preselect]="[movie().id]" (create)="create($event)" (dismiss)="creating.set(false)" /> }`,
  styles: [`.uchip{display:inline-flex;align-items:center;border-radius:999px;background:var(--secondary-container);color:var(--on-secondary-container);max-width:100%;min-height:36px}
    .ulink{display:inline-flex;align-items:center;gap:6px;border:none;background:none;color:inherit;cursor:pointer;padding:6px 4px 6px 12px;font-size:.875rem;font-weight:500;min-width:0}
    .ux{border:none;background:none;color:inherit;cursor:pointer;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;opacity:.75}`],
})
export class MovieUniverses {
  nav = inject(Nav);
  private studio = inject(StudioRepository);
  private undo = inject(UndoHost);
  movie = input.required<Movie>();
  creating = signal(false);
  all = live(() => this.studio.universes(), [] as Universe[]);
  mine = live(() => this.studio.universesOfMovie(this.movie().id), [] as Universe[]);
  others = computed(() => { const have = new Set(this.mine().map(u => u.id)); return this.all().filter(u => !have.has(u.id)); });
  async addTo(u: Universe) { await this.studio.addMoviesTo(u.id, [this.movie().id]); showToast(`Added to ${u.name}`); }
  async removeFrom(u: Universe) {
    const link = await db.universe_movies.get([u.id, this.movie().id]);
    await this.studio.removeMovieFrom(u.id, this.movie().id);
    if (link) this.undo.show(`Removed from ${u.name}. The movie is unchanged.`, () => this.studio.restoreMovieLink(link));
  }
  async create(e: { name: string; description: string; movieIds: number[] }) {
    const id = await this.studio.createUniverse(e.name, e.description, e.movieIds.includes(this.movie().id) ? e.movieIds : [this.movie().id, ...e.movieIds]);
    this.nav.go(['/universe', id]);
  }
}

/** On a character's page: the universes they belong to. */
@Component({
  selector: 'sc-character-universes', standalone: true, imports: [Menu],
  template: `<div class="soft-card">
    <div class="row gap-8">
      <div class="col grow"><div class="label-large c-primary">Universes</div>
        <div class="body-small c-variant">{{mine().length ? 'This character appears in:' : all().length ? 'Connect this character to a universe.' : 'Create a universe from Library › Universes to connect characters.'}}</div></div>
      @if (others().length) {
        <button class="btn tonal small" (click)="m.toggle($event)"><span class="mi s18">add</span>Add</button>
        <sc-menu #m>
          <div class="menu-heading">Add to universe</div>
          @for (u of others(); track u.id) { <button class="menu-item" (click)="addTo(u)"><span class="mi mo">public</span><span class="grow ellipsis">{{u.name}}</span></button> }
        </sc-menu>
      }
    </div>
    @if (mine().length) {
      <div class="row wrap gap-8">
        @for (u of mine(); track u.id) {
          <span class="uchip"><button class="ulink" (click)="nav.go(['/universe', u.id])"><span class="mi mo s16">public</span><span class="ellipsis">{{u.name}}</span></button>
            <button class="ux" [attr.aria-label]="'Remove from ' + u.name" (click)="removeFrom(u)"><span class="mi s16">close</span></button></span>
        }
      </div>
    }
  </div>`,
  styles: [`.uchip{display:inline-flex;align-items:center;border-radius:999px;background:var(--secondary-container);color:var(--on-secondary-container);max-width:100%;min-height:36px}
    .ulink{display:inline-flex;align-items:center;gap:6px;border:none;background:none;color:inherit;cursor:pointer;padding:6px 4px 6px 12px;font-size:.875rem;font-weight:500;min-width:0}
    .ux{border:none;background:none;color:inherit;cursor:pointer;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;opacity:.75}`],
})
export class CharacterUniverses {
  nav = inject(Nav);
  private studio = inject(StudioRepository);
  private undo = inject(UndoHost);
  characterId = input.required<number>();
  all = live(() => this.studio.universes(), [] as Universe[]);
  mine = live(() => this.studio.universesOfCharacter(this.characterId()), [] as Universe[]);
  others = computed(() => { const have = new Set(this.mine().map(u => u.id)); return this.all().filter(u => !have.has(u.id)); });
  async addTo(u: Universe) { await this.studio.addCharactersTo(u.id, [this.characterId()]); showToast(`Added to ${u.name}`); }
  async removeFrom(u: Universe) {
    const link = await db.universe_characters.get([u.id, this.characterId()]);
    await this.studio.removeCharacterFrom(u.id, this.characterId());
    if (link) this.undo.show(`Removed from ${u.name}. The character is unchanged.`, () => this.studio.restoreCharacterLink(link));
  }
}
