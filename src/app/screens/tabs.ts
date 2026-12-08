import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { db, live } from '../data/db';
import {
  Character, CHARACTER_CATEGORIES, CharacterCategory, Dialogue, DIALOGUE_CATEGORIES, DialogueCategory, Movie, newDialogue, newProductionItem,
  newTimelineEvent, newWorldEntry, PRODUCTION_CATEGORIES, ProductionCategory, ProductionCategoryInfo, ProductionItem, PROJECT_STATUSES,
  ProjectStatus, Relationship, Scene, sectionHint, sectionLabel, STORY_SHOWN, StorySection, StorySectionRow, TimelineEvent, WORLD_CATEGORIES,
  WorldCategory, WorldEntry,
} from '../data/models';
import { StudioRepository } from '../data/studio';
import { ScreenplayFormatter, ScriptCodec } from '../domain/screenplay';
import { Dates, decimal, formatNumber, Ordering, plural, TextStats, twoDigits } from '../domain/utils';
import { AutoSave } from '../ui/autosave';
import {
  ChoiceRow, ConfirmDialog, Dialog, EmptyState, Field, SearchBox, FilterBar, FilterGroup, ImagePickerBox, Menu, MicButton, Picker, Reorder, SaveIndicator, SoftField,
  SoftPicker, statusColor, UndoHost, WindowSize, ScValue,
} from '../ui/common';
import { Nav } from '../ui/nav';
import { CharacterAvatar, DialogueCard, DialogueEditDialog, ExportSheet } from './parts';
import { MovieUniverses } from './universes';
import { FormatDetailsEditor } from './format-details';
import { insertSpoken } from '../voice/dictation';
import { DEFAULT_FORMAT, detailValue, FILM_FORMATS, FilmFormat, FORMAT_NAMES, FormatField, formatName, formatOf, parseDetails, encodeDetails, partsHiddenBy, storyParts, visibleFields } from '../domain/formats';

export const FORMAT_SUGGESTIONS = FORMAT_NAMES;

/** Borderless single-line input for the Overview header (title and alternative title), so it reads like a page heading. */
@Component({
  selector: 'sc-plain-input', standalone: true, imports: [ScValue],
  template: `<input [scValue]="value()" [placeholder]="placeholder()" (input)="changed.emit($any($event.target).value)" [class]="cls()" [attr.aria-label]="placeholder()"
    autocapitalize="words" enterkeyhint="done" (keydown.enter)="$any($event.target).blur()" /><div class="line"></div>`,
  styles: [`:host{display:block;min-width:0} input{width:100%;border:none;outline:none;background:transparent;padding:2px 0;color:var(--on-surface);display:block;caret-color:var(--primary);text-overflow:ellipsis}
    input::placeholder{color:var(--on-surface-variant);opacity:.6} input.variant{color:var(--on-surface-variant)}
    .line{height:1px;background:var(--outline-variant);margin-top:4px;transition:background-color .15s} :host(:focus-within) .line{height:2px;margin-top:3px;background:var(--primary)}`],
})
export class PlainInput {
  value = input(''); placeholder = input(''); cls = input('');
  changed = output<string>();
}

/** The movie's front page: poster, title and status up top, then details and the story in brief. */
@Component({
  selector: 'sc-overview-tab', standalone: true, imports: [ImagePickerBox, PlainInput, SaveIndicator, SoftField, SoftPicker, Menu, FormatDetailsEditor, ConfirmDialog, MovieUniverses],
  template: `<div class="scroll-y fill"><div class="max-1100" style="padding:12px 16px">
    <div [class.cols]="win.wide()" class="col gap-14">
      <div class="col gap-14" style="flex:1 1 0;min-width:0">
        <div class="soft-card">
          <div class="row top">
            <sc-image-picker [path]="movie().posterPath" label="Add poster" [w]="win.wide() ? '132px' : '104px'" [h]="win.wide() ? '190px' : '150px'"
              (picked)="edit.emit({ posterPath: $event })" (removed)="edit.emit({ posterPath: null })" />
            <div class="col grow gap-10" style="margin-left:14px;align-self:stretch">
              <sc-plain-input [value]="movie().title" placeholder="Movie title" cls="title-large" (changed)="edit.emit({ title: $event })" />
              <sc-plain-input [value]="movie().alternativeTitle" placeholder="Add an alternative title" cls="body-medium variant" (changed)="edit.emit({ alternativeTitle: $event })" />
              <button class="status" [class.open]="sm.open()" [style.color]="color()" [style.background]="'color-mix(in srgb, ' + color() + ' 14%, transparent)'" (click)="sm.toggle($event)" aria-label="Project status" aria-haspopup="listbox">
                <span class="dot" [style.background]="color()"></span><span class="label-large ellipsis" style="text-align:left">{{statusLabel(movie().status)}}</span><span class="mi s20 caret" [style.color]="color()">expand_more</span></button>
              <sc-menu #sm role="listbox">@for (s of statuses; track s) {
                <button class="menu-item" [class.sel]="s === movie().status" (click)="edit.emit({ status: s })"><span class="sdot" [style.background]="colorOf(s)"></span><span class="grow">{{statusLabel(s)}}</span>
                  @if (s === movie().status) { <span class="mi s20 check">check</span> }</button> }</sc-menu>
              <div class="spacer"></div>
              <sc-save-indicator [status]="save().status()" [lastSaved]="save().lastSaved()" />
            </div>
          </div>
        </div>
        <div class="soft-card">
          <div class="label-large c-primary">Project details</div>
          <div class="g2">
            <sc-soft-field label="Genre" [value]="movie().genre" placeholder="Thriller" caps="words" (valueChange)="edit.emit({ genre: $event })" />
            <sc-soft-field label="Language" [value]="movie().language" placeholder="Telugu" caps="words" (valueChange)="edit.emit({ language: $event })" />
          </div>
          <sc-soft-picker label="Format" [options]="formats" [selected]="fmtName()" [iconOf]="fmtIcon" [hintOf]="fmtHint" (changed)="askFormat($event)" />
          <sc-format-details [format]="fmtName()" [details]="movie().formatDetails ?? ''" [runtime]="movie().runtimeMinutes?.toString() ?? ''"
            (detailsChange)="edit.emit({ formatDetails: $event })" (runtimeChange)="runtime($event)" />
          <sc-soft-field label="Tags" [value]="movie().tags" placeholder="family, rain, village" (valueChange)="edit.emit({ tags: $event })" />
        </div>
        <sc-movie-universes [movie]="movie()" />
        <div class="row gap-6" style="padding:0 4px"><span class="mi mo s16 c-variant">schedule</span>
          <span class="body-small c-variant">Created {{created()}} · Edited {{edited()}}</span></div>
      </div>
      <div class="col gap-14" style="flex:1.2 1 0;min-width:0">
        <div class="soft-card">
          <div class="label-large c-primary">The story in brief</div>
          <sc-soft-field label="Story concept" [value]="movie().concept" [minLines]="3" placeholder="The idea, the world and the central question of your film." (valueChange)="edit.emit({ concept: $event })" />
          <sc-soft-field label="Short synopsis" [value]="movie().shortSynopsis" [minLines]="4" (valueChange)="edit.emit({ shortSynopsis: $event })" />
          <sc-soft-field label="Director's notes" [value]="movie().directorNotes" [minLines]="4" (valueChange)="edit.emit({ directorNotes: $event })" />
        </div>
      </div>
    </div>
    <div style="height:80px"></div>
  </div></div>
  @if (pendingFormat(); as f) {
    <sc-confirm [title]="'Switch to ' + f.name + '?'" [text]="f.text" confirmLabel="Switch" (confirm)="setFormat(f.name)" (dismiss)="pendingFormat.set(null)" />
  }`,
  styles: [`:host{display:block;height:100%} .cols{flex-direction:row !important;align-items:flex-start;gap:16px !important}
    .status{display:inline-flex;align-items:center;gap:8px;align-self:flex-start;border:none;border-radius:999px;padding:6px 8px 6px 12px;cursor:pointer;max-width:100%;min-height:36px}
    .dot,.sdot{width:8px;height:8px;border-radius:50%;flex:none} .sdot{width:10px;height:10px}
    .g2{display:grid;grid-template-columns:1fr 1fr;gap:10px}`],
})
export class OverviewTab {
  win = inject(WindowSize);
  private studio = inject(StudioRepository);
  movie = input.required<Movie>();
  save = input.required<AutoSave<Movie>>();
  edit = output<Partial<Movie>>();
  formats = FORMAT_SUGGESTIONS;
  statuses = PROJECT_STATUSES;
  statusLabel = (s: ProjectStatus) => ProjectStatus[s];
  color = computed(() => statusColor(this.movie().status));
  colorOf = statusColor;
  fmtName = computed(() => formatName(this.movie().format));
  fmtIcon = (n: string) => formatOf(n).icon;
  fmtHint = (n: string) => formatOf(n).blurb;
  created = computed(() => Dates.date(this.movie().createdAt));
  edited = computed(() => Dates.relative(this.movie().updatedAt));
  pendingFormat = signal<{ name: string; text: string } | null>(null);
  runtime(v: string) { const d = v.replace(/\D/g, '').slice(0, 4); this.edit.emit({ runtimeMinutes: d ? Number(d) : null }); }
  /** Switching format never deletes anything; if story parts with writing would move aside, say so first. */
  async askFormat(name: string) {
    const rows = await this.studio.story(this.movie().id);
    const has = new Set(rows.filter(r => r.content.trim()).map(r => r.section));
    const hidden = partsHiddenBy(this.movie(), { format: name }, s => has.has(s));
    if (!hidden.length) { this.setFormat(name); return; }
    const names = hidden.map(p => p.label);
    const list = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
    this.pendingFormat.set({ name, text: `${list} ${names.length === 1 ? 'has' : 'have'} writing that a ${name.toLowerCase()} doesn't use. Nothing is deleted: ${names.length === 1 ? 'it stays' : 'they stay'} saved and ${names.length === 1 ? 'is' : 'are'} shown at the end of the Story tab. Switching back puts ${names.length === 1 ? 'it' : 'them'} in place again.` });
  }
  setFormat(name: string) { this.edit.emit({ format: name }); }
}

@Component({
  selector: 'sc-story-tab', standalone: true, imports: [],
  template: `<div class="scroll-y fill">
    @if (win.tablet()) {
      <div class="max-1200 col gap-20" style="padding:20px 24px">
        <div class="card row" style="padding:20px;border-radius:var(--r-lg)">
          <div class="col grow">
            <div class="row gap-8"><span class="title-large">Story</span><span class="fmt"><span class="mi mo s16">{{fmt().icon}}</span>{{fmtName()}}</span></div>
            <div class="body-medium c-variant" style="margin-top:4px">{{written()}} of {{structure().length}} parts written · {{words()}} · ~{{minutes()}} min read</div>
            <div class="linear" style="max-width:420px;margin-top:12px"><div [style.width.%]="structure().length ? written() / structure().length * 100 : 0"></div></div>
          </div>
          <button class="btn outlined" style="margin-left:20px" (click)="nav.go(['/storyRead', movieId()])"><span class="mi mo s18">menu_book</span>Read full story</button>
          <button class="btn filled" style="margin-left:10px" (click)="write()"><span class="mi mo s18">edit_note</span>Write</button>
        </div>
        <div class="grid" [style.grid-template-columns]="'repeat(' + (win.width() >= 900 + 196 ? 3 : 2) + ', 1fr)'" style="gap:14px">
          @for (p of shown(); track p.key; let i = $index) {
            <div class="card click" style="padding:16px" (click)="open(p.key)" [class.extra]="p.extra">
              <div class="row"><span class="num" [class.done]="!!text(p.key).trim()">{{p.extra ? '•' : two(i + 1)}}</span><span class="title-medium ellipsis grow" style="margin-left:12px">{{p.label}}</span></div>
              <div class="body-medium clamp-3" style="margin-top:10px;min-height:3.75rem" [class.hint]="!text(p.key).trim()">{{text(p.key).trim() || p.hint}}</div>
              <div class="spacer" style="min-height:10px"></div>
              <div class="label-small" style="margin-top:10px" [class.c-primary]="!!text(p.key).trim()" [class.c-variant]="!text(p.key).trim()">{{p.extra ? 'From an earlier format · kept' : footer(p.key)}}</div>
            </div>
          }
        </div>
      </div>
    } @else {
      <div style="padding:16px 16px 96px 16px">
        <div class="row gap-8"><span class="label-large c-primary">Story writing studio</span><span class="fmt"><span class="mi mo s16">{{fmt().icon}}</span>{{fmtName()}}</span></div>
        <div class="body-medium c-variant" style="margin-top:2px">{{words()}} · {{written()}} of {{structure().length}} parts written · ~{{minutes()}} min read</div>
        <div class="row wrap gap-8" style="margin:10px 0 12px 0">
          <button class="btn tonal" (click)="nav.go(['/storyRead', movieId()])"><span class="mi mo s18">menu_book</span>Read full story</button>
          <button class="btn tonal" (click)="write()"><span class="mi mo s18">edit_note</span>Write</button>
        </div>
        <div class="grid" [style.grid-template-columns]="'repeat(auto-fill, minmax(' + (win.wide() ? 300 : 280) + 'px, 1fr))'">
          @for (p of shown(); track p.key; let i = $index) {
            <div class="card click pad" (click)="open(p.key)" [class.extra]="p.extra">
              <div class="row"><span class="label-large c-primary" style="min-width:20px">{{p.extra ? '•' : two(i + 1)}}</span><span class="title-medium grow" style="margin-left:10px">{{p.label}}</span>
                @if (text(p.key).trim()) { <span class="mi mo s18 c-primary" aria-label="Written">check_circle</span> }</div>
              <div class="body-medium clamp-4 pre" style="margin-top:6px" [class.hint]="!text(p.key).trim()">{{text(p.key).trim() ? text(p.key) : p.hint}}</div>
              @if (p.extra) { <div class="label-small c-variant" style="margin-top:8px">From an earlier format · kept</div> }
              @else if (text(p.key).trim()) { <div class="label-small c-variant" style="margin-top:8px">{{footer(p.key)}}</div> }
            </div>
          }
        </div>
      </div>
    }
  </div>`,
  styles: [`:host{display:block;height:100%} .hint{color:var(--on-surface-variant);opacity:.75}
    .num{width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--surface-container-highest);color:var(--on-surface-variant);font-size:.75rem;font-weight:500;flex:none}
    .num.done{background:var(--primary);color:var(--on-primary)}
    .fmt{display:inline-flex;align-items:center;gap:4px;padding:2px 10px 2px 8px;border-radius:999px;background:var(--secondary-container);color:var(--on-secondary-container);font-size:.75rem;line-height:1.25rem;font-weight:500;white-space:nowrap}
    .card.extra{border-style:dashed}`],
})
export class StoryTab {
  nav = inject(Nav);
  win = inject(WindowSize);
  private studio = inject(StudioRepository);
  movieId = input.required<number>();
  movie = input<Movie | null>(null);
  sections = live<StorySectionRow[]>(() => this.studio.story(this.movieId()), []);
  bySection = computed(() => new Map(this.sections().map(s => [s.section, s])));
  fmt = computed(() => formatOf(this.movie()?.format));
  fmtName = computed(() => formatName(this.movie()?.format));
  /** The format's own parts. */
  structure = computed(() => storyParts(this.movie()));
  /** Its parts, plus any part with writing from an earlier format (kept, never lost). */
  shown = computed(() => storyParts(this.movie(), s => !!this.text(s).trim()));
  all = computed(() => this.sections().map(s => s.content).join(' '));
  words = computed(() => plural(this.sections().reduce((n, s) => n + TextStats.words(s.content), 0), 'word'));
  written = computed(() => this.structure().filter(p => this.text(p.key).trim()).length);
  minutes = computed(() => TextStats.readingMinutes(this.all()));
  two = twoDigits;
  text(s: StorySection) { return this.bySection().get(s)?.content ?? ''; }
  footer(s: StorySection) { const e = this.bySection().get(s); return e && e.content.trim() ? `${plural(TextStats.words(e.content), 'word')} · edited ${Dates.relative(e.updatedAt)}` : 'Not started'; }
  open(s: StorySection) { this.nav.go(['/story', this.movieId(), s]); }
  write() { this.open(this.structure().find(p => !this.text(p.key).trim())?.key ?? this.structure()[0]?.key ?? 'NARRATION'); }
}

/** Scenes (details) and Screenplay (writing) share one list of scenes, so both tabs always match. */
@Component({
  selector: 'sc-scene-list', standalone: true, imports: [EmptyState, Menu, ConfirmDialog],
  template: `<div class="scroll-y fill"><div style="padding:16px 16px 96px 16px">
    <div class="label-large c-primary">{{screenplay() ? 'Screenplay' : 'Scene management'}}</div>
    <div class="body-medium c-variant">{{summary()}}</div>
    <div class="body-small c-variant">Long-press ⠿ and drag to reorder.</div>
    <div class="row wrap gap-8" style="margin:10px 0">
      <button class="btn tonal" (click)="add()"><span class="mi s18">add</span>Scene</button>
      @if (screenplay()) { <button class="btn outlined" [disabled]="!list().length" (click)="nav.go(['/screenplayRead', movieId()])"><span class="mi mo s18">menu_book</span>Read</button> }
      <button class="btn outlined" [disabled]="!list().length" (click)="renumber(true)"><span class="mi mo s18">format_list_numbered</span>Renumber</button>
    </div>
    @if (scenes() && !list().length) {
      <sc-empty icon="view_agenda" title="No scenes yet" message="Add your first scene. Scene details and its screenplay are kept together, so both tabs always match." />
    }
    <div #listEl class="col gap-10">
      @for (s of list(); track s.id; let i = $index) {
        <div class="card click pad12 row top" data-reorder [class.lifted]="reorder.dragging() === i"
          [style.transform]="reorder.dragging() === i ? 'translateY(' + reorder.offset() + 'px)' : null" (click)="open(s)">
          <span class="mi mo c-variant handle" aria-label="Drag to reorder" (pointerdown)="reorder.start($event, i, listEl)" (click)="$event.stopPropagation()">drag_indicator</span>
          <div class="col grow">
            <div class="row" style="min-width:0"><span class="label-large c-primary" style="flex:none">{{num(s)}}</span>
              @if (s.title.trim()) { <span class="title-small ellipsis">&nbsp;&nbsp;·&nbsp;&nbsp;{{s.title}}</span> }</div>
            <div class="body-medium mono ellipsis" style="font-weight:700">{{heading(s)}}</div>
            <div class="body-small c-variant clamp-2" [class.mono]="screenplay()">{{preview(s)}}</div>
            @if (meta(s)) { <div class="label-small ellipsis" style="margin-top:4px;color:var(--secondary)">{{meta(s)}}</div> }
          </div>
          <button class="icon-btn" aria-label="Scene actions" (click)="$event.stopPropagation(); m.toggle($event)"><span class="mi mo">more_vert</span></button>
          <sc-menu #m>
            <button class="menu-item" (click)="nav.go(['/scene', s.id])"><span class="mi mo">tune</span>Scene details</button>
            <button class="menu-item" (click)="nav.go(['/sceneScript', s.id])"><span class="mi mo">description</span>Write screenplay</button>
            <button class="menu-item" (click)="studio.duplicateScene(s.id)"><span class="mi mo">content_copy</span>Duplicate</button>
            @if (i > 0) { <button class="menu-item" (click)="moveBy(i, -1)"><span class="mi mo">arrow_upward</span>Move up</button> }
            @if (i < list().length - 1) { <button class="menu-item" (click)="moveBy(i, 1)"><span class="mi mo">arrow_downward</span>Move down</button> }
            <button class="menu-item" (click)="deleting.set(s)"><span class="mi mo">delete</span>Delete</button>
          </sc-menu>
        </div>
      }
    </div>
  </div></div>
  @if (deleting(); as s) {
    <sc-confirm [title]="'Delete ' + num(s) + '?'" text="This removes the scene details and its screenplay. You can undo right after deleting." confirmLabel="Delete" [destructive]="true"
      (confirm)="remove(s)" (dismiss)="deleting.set(null)" />
  }`,
  styles: [`:host{display:block;height:100%} .handle{padding:2px 8px 0 0;touch-action:none;cursor:grab;user-select:none}
    .lifted{position:relative;z-index:5;box-shadow:0 8px 20px rgba(0,0,0,.18);transition:none}`],
})
export class SceneList {
  nav = inject(Nav);
  studio = inject(StudioRepository);
  private undo = inject(UndoHost);
  movieId = input.required<number>();
  screenplay = input(false);
  scenes = live<Scene[] | null>(() => this.studio.scenes(this.movieId()), null);
  chars = live<Character[]>(() => this.studio.characters(this.movieId()), []);
  links = live(() => this.studio.sceneCharacters(this.movieId()), [] as { sceneId: number; characterId: number }[]);
  private drag = signal<Scene[] | null>(null);
  list = computed(() => this.drag() ?? this.scenes() ?? []);
  deleting = signal<Scene | null>(null);
  reorder = new Reorder((from, to) => this.drag.set(Ordering.move(this.drag() ?? this.list(), from, to)), () => this.commit());
  summary = computed(() => {
    const l = this.list();
    if (this.screenplay()) { const p = ScreenplayFormatter.estimatePages(l); return `${plural(l.length, 'scene')} · ${p < 1 ? 'under 1 page' : '~' + plural(Math.round(p), 'page')}`; }
    return `${plural(l.length, 'scene')} · ${decimal(l.reduce((n, s) => n + (s.durationMinutes ?? 0), 0), 0)} min planned`;
  });
  num = (s: Scene) => ScreenplayFormatter.sceneNumberLabel(s.sceneNumber);
  heading = (s: Scene) => ScreenplayFormatter.heading(s);
  preview(s: Scene) {
    if (this.screenplay()) return ScriptCodec.decode(s.script).filter(e => e.text.trim()).slice(0, 3).map(e => e.text).join('  ') || 'Tap to write this scene.';
    return s.description.trim() || s.purpose.trim() || 'Tap to add scene details.';
  }
  meta(s: Scene) {
    const names = this.links().filter(l => l.sceneId === s.id).map(l => this.chars().find(c => c.id === l.characterId)?.name).filter(Boolean);
    const out: string[] = [];
    if (names.length) out.push(names.join(', '));
    if (s.emotionalTone.trim()) out.push(s.emotionalTone);
    if (s.durationMinutes != null) out.push(`${decimal(s.durationMinutes, 1)} min`);
    return out.join(' · ');
  }
  open(s: Scene) { this.nav.go([this.screenplay() ? '/sceneScript' : '/scene', s.id]); }
  async add() { const id = await this.studio.createScene(this.movieId()); this.nav.go([this.screenplay() ? '/sceneScript' : '/scene', id]); }
  private async commit() {
    const order = this.drag(); if (!order) return;
    await this.studio.reorderScenes(this.movieId(), order.map(s => s.id), false);
    this.drag.set(null);
    this.undo.show('Order saved. Scene numbers unchanged — renumber?', () => this.renumber(false));
  }
  moveBy(i: number, d: number) { const l = this.list(); if (i + d < 0 || i + d >= l.length) return; this.drag.set(Ordering.move(l, i, i + d)); this.commit(); }
  async renumber(tell: boolean) { await this.studio.renumberScenes(this.movieId()); if (tell) this.undo.message(`Scenes renumbered 1–${this.list().length}`); }
  async remove(s: Scene) {
    const chars = await this.studio.sceneCharacterIds(s.id);
    await this.studio.deleteScene(s);
    this.undo.show(`${this.num(s)} deleted`, () => this.studio.restoreScene(s, chars));
  }
}

export const RELATION_TYPES = ['Family', 'Parent / Child', 'Siblings', 'Spouse', 'Lovers', 'Friends', 'Best friends', 'Rivals', 'Enemies',
  'Mentor / Student', 'Boss / Employee', 'Colleagues', 'Allies', 'Betrayer', 'Other'];

@Component({
  selector: 'sc-relationship-dialog', standalone: true, imports: [Dialog, Picker, Field],
  template: `<sc-dialog [title]="initial().id === 0 ? 'New relationship' : 'Edit relationship'" (dismiss)="dismiss.emit()">
    <div class="col gap-10">
      <sc-picker label="Character" [options]="characters()" [(selected)]="from" [labelOf]="name" />
      <sc-picker label="Related to" [options]="characters()" [(selected)]="to" [labelOf]="name" />
      <sc-picker label="Relationship" [options]="types" [selected]="types.includes(type()) ? type() : 'Other'" (changed)="type.set($event)" />
      @if (type() === 'Other' || !types.includes(type())) { <sc-field label="Describe the relationship type" [(value)]="custom" /> }
      <sc-field label="Notes" [(value)]="desc" [multi]="true" [minLines]="2" />
    </div>
    <div actions><button class="btn text d-cancel" (click)="dismiss.emit()">Cancel</button><button class="btn text" [disabled]="from()?.id === to()?.id" (click)="ok()">Save</button></div>
  </sc-dialog>`,
})
export class RelationshipDialog implements OnInit {
  initial = input.required<Relationship>();
  characters = input<Character[]>([]);
  saved = output<Relationship>(); dismiss = output<void>();
  types = RELATION_TYPES;
  from = signal<Character | null>(null); to = signal<Character | null>(null);
  type = signal('Family'); custom = signal(''); desc = signal('');
  name = (c: Character | null) => c?.name ?? '';
  ngOnInit() {
    const r = this.initial(), cs = this.characters();
    this.from.set(cs.find(c => c.id === r.fromCharacterId) ?? cs[0]);
    this.to.set(cs.find(c => c.id === r.toCharacterId) ?? cs[1] ?? cs[0]);
    this.type.set(r.relationType.trim() || 'Family');
    this.custom.set(RELATION_TYPES.includes(r.relationType) || !r.relationType.trim() ? '' : r.relationType);
    this.desc.set(r.description);
  }
  ok() {
    const t = this.type() === 'Other' && this.custom().trim() ? this.custom().trim() : this.type();
    this.saved.emit({ ...this.initial(), fromCharacterId: this.from()!.id, toCharacterId: this.to()!.id, relationType: t, description: this.desc().trim() });
    this.dismiss.emit();
  }
}

@Component({
  selector: 'sc-new-character', standalone: true, imports: [Dialog, Field, Picker],
  template: `<sc-dialog title="New character" (dismiss)="dismiss.emit()">
    <div class="col gap-10"><sc-field label="Name" [(value)]="name" caps="words" /><sc-picker label="Category" [options]="cats" [(selected)]="cat" [labelOf]="catLabel" /></div>
    <div actions><button class="btn text d-cancel" (click)="dismiss.emit()">Cancel</button><button class="btn text" [disabled]="!name().trim()" (click)="create.emit({ name: name().trim(), cat: cat() }); dismiss.emit()">Create</button></div>
  </sc-dialog>`,
})
export class NewCharacterDialog {
  name = signal(''); cat = signal<CharacterCategory>('SUPPORTING');
  cats = CHARACTER_CATEGORIES; catLabel = (c: CharacterCategory) => CharacterCategory[c];
  create = output<{ name: string; cat: CharacterCategory }>(); dismiss = output<void>();
}

@Component({
  selector: 'sc-characters-tab', standalone: true, imports: [FilterBar, EmptyState, CharacterAvatar, NewCharacterDialog, RelationshipDialog, ConfirmDialog, ExportSheet],
  template: `<div class="scroll-y fill"><div style="padding:12px 0 96px 0">
    <div class="px-16">
      <div class="label-large c-primary">Character database</div>
      <div class="body-medium c-variant">{{plural(characters()?.length ?? 0, 'character')}} · {{plural(rels().length, 'relationship')}}</div>
      <div class="row wrap gap-8" style="margin:10px 0">
        <button class="btn tonal" (click)="adding.set(true)"><span class="mi s18">add</span>Character</button>
        <button class="btn outlined" [disabled]="(characters()?.length ?? 0) < 2" (click)="editingRel.set({ id: 0, movieId: movieId(), fromCharacterId: 0, toCharacterId: 0, relationType: '', description: '' })"><span class="mi mo s18">hub</span>Relationship</button>
        <button class="icon-btn" aria-label="Export profiles" [disabled]="!characters()?.length" (click)="exporting.set(true)"><span class="mi mo">ios_share</span></button>
      </div>
    </div>
    <sc-filter-bar [groups]="filters()" />
    @if (characters() && !shown().length) {
      <sc-empty icon="people" [title]="filter() ? 'No ' + catLabel(filter()!).toLowerCase() + ' characters' : 'No characters yet'" message="Build each character's full profile: background, goals, fears, secrets and arc." />
    }
    <div class="grid px-16" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px;margin-top:10px">
      @for (c of shown(); track c.id) {
        <div class="card click pad12 row" (click)="nav.go(['/character', c.id])">
          <sc-char-avatar [c]="c" />
          <div class="col grow" style="margin-left:12px">
            <div class="row"><span class="title-medium ellipsis">{{c.name}}</span>@if (c.isFavorite) { <span class="mi s16" style="color:var(--gold);margin-left:4px">star</span> }</div>
            <div class="label-small c-primary">{{catLabel(c.category)}}</div>
            @if (line(c)) { <div class="body-small c-variant ellipsis">{{line(c)}}</div> }
          </div>
        </div>
      }
    </div>
    @if (rels().length) {
      <div class="label-large c-primary px-16" style="padding-top:16px;padding-bottom:8px">Relationships</div>
      <div class="grid px-16" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px">
        @for (r of rels(); track r.id) {
          @if (byId().get(r.fromCharacterId); as a) { @if (byId().get(r.toCharacterId); as b) {
            <div class="card click pad12 row" (click)="editingRel.set(r)">
              <sc-char-avatar [c]="a" [size]="36" /><span class="c-primary">&nbsp;&nbsp;⟷&nbsp;&nbsp;</span><sc-char-avatar [c]="b" [size]="36" />
              <div class="col grow" style="margin-left:10px">
                <div class="title-small ellipsis">{{a.name}} &amp; {{b.name}}</div>
                <div class="label-medium c-primary">{{r.relationType}}</div>
                @if (r.description.trim()) { <div class="body-small c-variant clamp-2">{{r.description}}</div> }
              </div>
              <button class="icon-btn" aria-label="Delete relationship" (click)="$event.stopPropagation(); deleteRel.set(r)"><span class="mi mo">delete</span></button>
            </div>
          } }
        }
      </div>
    }
  </div></div>
  @if (adding()) { <sc-new-character (create)="create($event)" (dismiss)="adding.set(false)" /> }
  @if (editingRel(); as r) { <sc-relationship-dialog [initial]="r" [characters]="characters() ?? []" (saved)="studio.saveRelationship($event)" (dismiss)="editingRel.set(null)" /> }
  @if (deleteRel(); as r) {
    <sc-confirm title="Delete relationship?" [text]="byId().get(r.fromCharacterId)?.name + ' & ' + byId().get(r.toCharacterId)?.name + ': ' + r.relationType" confirmLabel="Delete" [destructive]="true"
      (confirm)="removeRel(r)" (dismiss)="deleteRel.set(null)" />
  }
  @if (exporting()) { <sc-export-sheet title="Character profiles" [requests]="[{ kind: 'CHARACTERS_PDF', movieId: movieId() }]" (dismiss)="exporting.set(false)" /> }`,
  styles: [':host{display:block;height:100%}'],
})
export class CharactersTab {
  nav = inject(Nav);
  studio = inject(StudioRepository);
  private undo = inject(UndoHost);
  movieId = input.required<number>();
  characters = live<Character[] | null>(() => this.studio.characters(this.movieId()), null);
  rels = live<Relationship[]>(() => this.studio.relationships(this.movieId()), []);
  byId = computed(() => new Map((this.characters() ?? []).map(c => [c.id, c])));
  filter = signal<CharacterCategory | null>(null);
  filters = computed<FilterGroup[]>(() => [{ title: 'Role', options: this.cats, value: this.filter, labelOf: this.catLabel }]);
  shown = computed(() => (this.characters() ?? []).filter(c => this.filter() == null || c.category === this.filter()));
  adding = signal(false); editingRel = signal<Relationship | null>(null); deleteRel = signal<Relationship | null>(null); exporting = signal(false);
  cats = CHARACTER_CATEGORIES; catLabel = (c: CharacterCategory) => CharacterCategory[c]; plural = plural;
  line(c: Character) { return [c.age.trim() ? `Age ${c.age}` : null, c.occupation.trim() || null].filter(Boolean).join(' · ') || c.personality; }
  async create(e: { name: string; cat: CharacterCategory }) { const id = await this.studio.createCharacter(this.movieId(), e.name, e.cat); this.nav.go(['/character', id]); }
  async removeRel(r: Relationship) { await this.studio.deleteRelationship(r); this.undo.show('Relationship deleted', () => this.studio.saveRelationship({ ...r, id: 0 })); }
}

@Component({
  selector: 'sc-dialogues-tab', standalone: true, imports: [SearchBox, FilterBar, EmptyState, DialogueCard, DialogueEditDialog, ConfirmDialog],
  template: `<div class="scroll-y fill"><div class="col gap-10" style="padding:12px 0 96px 0">
    <div class="px-16">
      <div class="label-large c-primary">Dialogue writing studio</div>
      <div class="body-medium c-variant">{{plural(dialogues()?.length ?? 0, 'dialogue')}} · {{plural(favCount(), 'favourite')}}</div>
      <div class="row gap-8" style="margin:10px 0 8px 0">
        <button class="btn tonal" (click)="newOne()"><span class="mi s18">add</span>Dialogue</button>
        <button class="chip" [class.selected]="favOnly()" (click)="favOnly.set(!favOnly())"><span class="mi s16" [class.mo]="!favOnly()">{{favOnly() ? 'star' : 'star_border'}}</span>Favourites</button>
      </div>
      <sc-search placeholder="Search by keyword or character" [(value)]="query" />
    </div>
    <sc-filter-bar [groups]="filters()" />
    @if (dialogues() && !shown().length) {
      <sc-empty icon="chat_bubble_outline" title="No dialogues here yet" message="Collect punch lines, emotional moments, comedy and villain dialogues — character-wise and searchable." />
    }
    @for (d of shown(); track d.id) {
      <sc-dialogue-card class="px-16" [d]="d" [characterName]="names().get(d.characterId ?? -1) ?? null" [scene]="sceneOf(d)"
        (open)="editing.set(d)" (favorite)="studio.saveDialogue({ ...d, isFavorite: !d.isFavorite })" (remove)="deleting.set(d)" />
    }
  </div></div>
  @if (editing(); as d) { <sc-dialogue-edit [initial]="d" [characters]="characters()" [scenes]="scenes()" (saved)="studio.saveDialogue($event)" (dismiss)="editing.set(null)" /> }
  @if (deleting(); as d) {
    <sc-confirm title="Delete this dialogue?" [text]="'“' + d.text.slice(0, 80) + '”'" confirmLabel="Delete" [destructive]="true" (confirm)="remove(d)" (dismiss)="deleting.set(null)" />
  }`,
  styles: [':host{display:block;height:100%}'],
})
export class DialoguesTab {
  studio = inject(StudioRepository);
  private undo = inject(UndoHost);
  movieId = input.required<number>();
  dialogues = live<Dialogue[] | null>(() => this.studio.dialogues(this.movieId()), null);
  characters = live<Character[]>(() => this.studio.characters(this.movieId()), []);
  scenes = live<Scene[]>(() => this.studio.scenes(this.movieId()), []);
  names = computed(() => new Map(this.characters().map(c => [c.id, c.name])));
  charIds = computed(() => this.characters().map(c => c.id));
  category = signal<DialogueCategory | null>(null); charFilter = signal<number | null>(null); favOnly = signal(false); query = signal('');
  filters = computed<FilterGroup[]>(() => [
    { title: 'Type', options: this.cats, value: this.category, labelOf: this.catLabel },
    { title: 'Character', options: this.charIds(), value: this.charFilter, labelOf: this.charName, allLabel: 'All characters' },
  ]);
  editing = signal<Dialogue | null>(null); deleting = signal<Dialogue | null>(null);
  cats = DIALOGUE_CATEGORIES; catLabel = (c: DialogueCategory) => DialogueCategory[c]; plural = plural;
  charName = (id: number) => this.names().get(id) ?? '';
  favCount = computed(() => (this.dialogues() ?? []).filter(d => d.isFavorite).length);
  shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return (this.dialogues() ?? []).filter(d => (this.category() == null || d.category === this.category()) && (this.charFilter() == null || d.characterId === this.charFilter()) &&
      (!this.favOnly() || d.isFavorite) && (!q || d.text.toLowerCase().includes(q) || d.context.toLowerCase().includes(q) || (this.names().get(d.characterId ?? -1) ?? '').toLowerCase().includes(q)));
  });
  sceneOf(d: Dialogue) { return this.scenes().find(s => s.id === d.sceneId) ?? null; }
  newOne() { this.editing.set(newDialogue({ movieId: this.movieId(), text: '', characterId: this.charFilter(), category: this.category() ?? 'GENERAL' })); }
  async remove(d: Dialogue) { await this.studio.deleteDialogue(d); this.undo.show('Dialogue deleted', () => this.studio.restoreDialogue(d)); }
}

@Component({
  selector: 'sc-world-tab', standalone: true, imports: [FilterBar, EmptyState, Dialog, Picker, Field, ConfirmDialog],
  template: `<div class="col fill">
    <div class="seg">
      @for (o of [0, 1]; track o) {
        <button [class.sel]="mode() === o" (click)="mode.set(o)"><span class="mi mo s18">{{o === 0 ? 'public' : 'timeline'}}</span>{{o === 0 ? 'World & Research' : 'Story Timeline'}}</button>
      }
    </div>
    <div class="grow scroll-y" style="min-height:0">
      @if (mode() === 0) {
        <div class="col gap-10" style="padding-bottom:96px">
          <div class="px-16 col gap-10">
            <div><div class="label-large c-primary">World building & research</div><div class="body-medium c-variant">{{plural(entries()?.length ?? 0, 'entry', 'entries')}}</div></div>
            <div><button class="btn tonal" (click)="editEntry(null)"><span class="mi s18">add</span>Entry</button></div>
          </div>
          <sc-filter-bar [groups]="filters()" />
          @if (entries() && !shownEntries().length) {
            <sc-empty icon="public" title="Build your world" message="Universe, fictional locations, history, rules, politics, organizations, families, mythology, technology and key story facts." />
          }
          @for (e of shownEntries(); track e.id) {
            <div class="px-16"><div class="card click pad14" (click)="editEntry(e)">
              <div class="row"><div class="col grow"><div class="label-large c-primary">{{catLabel(e.category)}}</div><div class="title-medium">{{e.title}}</div></div>
                <button class="icon-btn" aria-label="Delete" (click)="$event.stopPropagation(); delEntry.set(e)"><span class="mi mo s20">delete</span></button></div>
              @if (e.content.trim()) { <div class="body-medium c-variant clamp-4 pre">{{e.content}}</div> }
            </div></div>
          }
        </div>
      } @else {
        <div style="padding-bottom:96px">
          <div class="row px-16" style="padding-bottom:8px">
            <div class="col grow"><div class="label-large c-primary">Movie timeline</div><div class="body-small c-variant">Order events chronologically — long-press ⠿ to drag.</div></div>
            <button class="btn tonal" (click)="editEvent(null)"><span class="mi s18">add</span>Event</button>
          </div>
          @if (events() && !evList().length) { <sc-empty icon="timeline" title="No events yet" message="Lay out the backstory and the story's events in chronological order." /> }
          <div #tl class="col">
            @for (e of evList(); track e.id; let i = $index) {
              <div class="row top px-16" data-reorder [style.transform]="reorder.dragging() === i ? 'translateY(' + reorder.offset() + 'px)' : null" [style.z-index]="reorder.dragging() === i ? 5 : null" style="position:relative;align-items:stretch">
                <div class="rail-col"><div class="ln" style="height:14px" [style.opacity]="i === 0 ? 0 : 1"></div><div class="dotp"></div><div class="ln grow" [style.opacity]="i === evList().length - 1 ? 0 : 1"></div></div>
                <div class="card click pad12 grow" style="margin-bottom:10px" (click)="editEvent(e)">
                  <div class="row"><div class="col grow">
                    @if (e.whenLabel.trim()) { <div class="label-small c-primary">{{e.whenLabel.toUpperCase()}}</div> }
                    <div class="title-medium">{{e.title}}</div></div>
                    <span class="mi mo c-variant" style="padding:4px;touch-action:none;cursor:grab" aria-label="Drag" (pointerdown)="reorder.start($event, i, tl)" (click)="$event.stopPropagation()">drag_indicator</span></div>
                  @if (e.description.trim()) { <div class="body-small c-variant clamp-3 pre">{{e.description}}</div> }
                  <div class="row">
                    @if (i > 0) { <button class="icon-btn s40" aria-label="Earlier" (click)="$event.stopPropagation(); moveEv(i, -1)"><span class="mi mo s18">arrow_upward</span></button> }
                    @if (i < evList().length - 1) { <button class="icon-btn s40" aria-label="Later" (click)="$event.stopPropagation(); moveEv(i, 1)"><span class="mi mo s18">arrow_downward</span></button> }
                    <span class="spacer"></span>
                    <button class="icon-btn s40" aria-label="Delete" (click)="$event.stopPropagation(); delEvent.set(e)"><span class="mi mo s18">delete</span></button>
                  </div>
                </div>
              </div>
            }
          </div>
        </div>
      }
    </div>
  </div>
  @if (entry(); as e) {
    <sc-dialog [title]="e.id === 0 ? 'New entry' : 'Edit entry'" (dismiss)="entry.set(null)">
      <div class="col gap-10">
        <sc-picker label="Section" [options]="cats" [(selected)]="eCat" [labelOf]="catLabel" />
        <sc-field label="Title" [(value)]="eTitle" />
        <sc-field label="Details" [(value)]="eContent" [multi]="true" [minLines]="6" />
      </div>
      <div actions><button class="btn text d-cancel" (click)="entry.set(null)">Cancel</button><button class="btn text" [disabled]="!eTitle().trim()" (click)="saveEntry(e)">Save</button></div>
    </sc-dialog>
  }
  @if (event(); as e) {
    <sc-dialog [title]="e.id === 0 ? 'New event' : 'Edit event'" (dismiss)="event.set(null)">
      <div class="col gap-10">
        <sc-field label="When (year, era, “20 years earlier”…)" [(value)]="vWhen" />
        <sc-field label="Event" [(value)]="vTitle" />
        <sc-field label="Description" [(value)]="vDesc" [multi]="true" [minLines]="4" />
      </div>
      <div actions><button class="btn text d-cancel" (click)="event.set(null)">Cancel</button><button class="btn text" [disabled]="!vTitle().trim()" (click)="saveEvent(e)">Save</button></div>
    </sc-dialog>
  }
  @if (delEntry(); as e) {
    <sc-confirm [title]="'Delete “' + e.title + '”?'" text="This world-building entry will be removed." confirmLabel="Delete" [destructive]="true" (confirm)="removeEntry(e)" (dismiss)="delEntry.set(null)" />
  }
  @if (delEvent(); as e) {
    <sc-confirm [title]="'Delete “' + e.title + '”?'" text="This timeline event will be removed." confirmLabel="Delete" [destructive]="true" (confirm)="removeEvent(e)" (dismiss)="delEvent.set(null)" />
  }`,
  styles: [`:host{display:block;height:100%}
    .seg{display:flex;margin:10px 16px;border:1px solid var(--outline);border-radius:999px;overflow:hidden;flex:none}
    .seg button{flex:1 1 0;height:calc(var(--control-h) - 2px);border:none;background:transparent;display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;color:var(--on-surface);font-size:.875rem;font-weight:500}
    .seg button+button{border-left:1px solid var(--outline)}
    .seg button.sel{background:var(--secondary-container);color:var(--on-secondary-container)}
    .rail-col{width:28px;display:flex;flex-direction:column;align-items:center;flex:none}
    .ln{width:2px;background:var(--outline)} .dotp{width:14px;height:14px;border-radius:50%;background:var(--primary);flex:none}`],
})
export class WorldTab {
  private studio = inject(StudioRepository);
  private undo = inject(UndoHost);
  movieId = input.required<number>();
  mode = signal(0);
  entries = live<WorldEntry[] | null>(() => this.studio.world(this.movieId()), null);
  events = live<TimelineEvent[] | null>(() => this.studio.timeline(this.movieId()), null);
  private drag = signal<TimelineEvent[] | null>(null);
  evList = computed(() => this.drag() ?? this.events() ?? []);
  reorder = new Reorder((f, t) => this.drag.set(Ordering.move(this.drag() ?? this.evList(), f, t)), async () => {
    const o = this.drag(); if (o) { await this.studio.reorderTimeline(this.movieId(), o.map(e => e.id)); this.drag.set(null); }
  });
  category = signal<WorldCategory | null>(null);
  filters = computed<FilterGroup[]>(() => [{ title: 'Category', options: this.cats, value: this.category, labelOf: this.catLabel }]);
  shownEntries = computed(() => (this.entries() ?? []).filter(e => this.category() == null || e.category === this.category()));
  cats = WORLD_CATEGORIES; catLabel = (c: WorldCategory) => WorldCategory[c]; plural = plural;
  entry = signal<WorldEntry | null>(null); eCat = signal<WorldCategory>('UNIVERSE'); eTitle = signal(''); eContent = signal('');
  event = signal<TimelineEvent | null>(null); vWhen = signal(''); vTitle = signal(''); vDesc = signal('');
  delEntry = signal<WorldEntry | null>(null); delEvent = signal<TimelineEvent | null>(null);
  editEntry(e: WorldEntry | null) {
    const x = e ?? newWorldEntry({ movieId: this.movieId(), category: this.category() ?? 'UNIVERSE', title: '' });
    this.eCat.set(x.category); this.eTitle.set(x.title); this.eContent.set(x.content); this.entry.set(x);
  }
  saveEntry(e: WorldEntry) { this.studio.saveWorldEntry({ ...e, title: this.eTitle().trim(), content: this.eContent(), category: this.eCat() }); this.entry.set(null); }
  editEvent(e: TimelineEvent | null) {
    const x = e ?? newTimelineEvent({ movieId: this.movieId(), position: 0, title: '' });
    this.vWhen.set(x.whenLabel); this.vTitle.set(x.title); this.vDesc.set(x.description); this.event.set(x);
  }
  saveEvent(e: TimelineEvent) { this.studio.saveTimelineEvent({ ...e, whenLabel: this.vWhen().trim(), title: this.vTitle().trim(), description: this.vDesc() }); this.event.set(null); }
  moveEv(i: number, d: number) { const l = this.evList(); if (i + d < 0 || i + d >= l.length) return; this.studio.reorderTimeline(this.movieId(), Ordering.move(l, i, i + d).map(e => e.id)); }
  async removeEntry(e: WorldEntry) { await this.studio.deleteWorldEntry(e); this.undo.show('Entry deleted', () => this.studio.restoreWorldEntry(e)); }
  async removeEvent(e: TimelineEvent) { await this.studio.deleteTimelineEvent(e); this.undo.show('Event deleted', () => this.studio.restoreTimelineEvent(e)); }
}

const money = (v: number) => formatNumber(v, 2);
const TITLE_LABEL: Record<ProductionCategory, string> = {
  CAST: 'Actor name', CREW: 'Crew member', LOCATION: 'Location', PROP: 'Prop', COSTUME: 'Costume', VEHICLE: 'Vehicle', KEY_SCENE: 'Scene to shoot',
  SCHEDULE: 'Shooting day / block', CHECKLIST: 'Task', BUDGET: 'Budget line', NOTE: 'Note title',
};

@Component({
  selector: 'sc-production-tab', standalone: true, imports: [FilterBar, EmptyState, Dialog, Picker, Field, ConfirmDialog],
  template: `<div class="scroll-y fill"><div class="col gap-8" style="padding:12px 0 96px 0">
    <div class="px-16"><div class="card pad">
      <div class="label-large c-primary">Production planning</div>
      <div class="row" style="margin-top:6px">
        <div class="col grow"><div class="headline-small c-primary">{{done()}} / {{all().length}}</div><div class="label-medium c-variant">items completed</div></div>
        <div class="col grow"><div class="headline-small c-primary">{{money(budget())}}</div><div class="label-medium c-variant">estimated budget</div></div>
      </div>
      <div class="linear" style="margin-top:10px;height:4px"><div [style.width.%]="all().length ? done() / all().length * 100 : 0"></div></div>
      <div style="margin-top:10px"><button class="btn tonal" (click)="open(null)"><span class="mi s18">add</span>Add item</button></div>
    </div></div>
    <sc-filter-bar [groups]="filters()" />
    @if (items() && !shown().length) {
      <sc-empty icon="videocam" title="Nothing planned here yet" message="Track cast, crew, locations, props, costumes, vehicles, key scenes, schedule, checklist, budget and notes." />
    }
    @for (g of groups(); track g.cat) {
      <div class="row px-16" style="padding-top:4px;padding-bottom:4px">
        <span class="label-large c-primary grow">{{catLabel(g.cat)}} · {{countDone(g.items)}}/{{g.items.length}}</span>
        @if (hasCost(g.cat)) { <span class="label-medium">{{money(sum(g.items))}}</span> }
      </div>
      @for (p of g.items; track p.id) {
        <div class="px-16"><div class="card click row" style="padding:6px" (click)="open(p)">
          <input type="checkbox" class="checkbox" style="margin:15px" [checked]="p.isDone" (click)="$event.stopPropagation()" (change)="studio.saveProductionItem({ ...p, isDone: $any($event.target).checked })" />
          <div class="col grow">
            <div class="title-small clamp-2" [style.text-decoration]="p.isDone ? 'line-through' : null" [class.c-variant]="p.isDone">{{p.title}}</div>
            @if (meta(p)) { <div class="label-small c-variant">{{meta(p)}}</div> }
            @if (p.details.trim()) { <div class="body-small c-variant clamp-2">{{p.details}}</div> }
          </div>
          <button class="icon-btn" aria-label="Delete" (click)="$event.stopPropagation(); deleting.set(p)"><span class="mi mo s20">delete</span></button>
        </div></div>
      }
    }
  </div></div>
  @if (editing(); as p) {
    <sc-dialog [title]="p.id === 0 ? 'New item' : 'Edit item'" (dismiss)="editing.set(null)">
      <div class="col gap-10">
        <sc-picker label="Category" [options]="cats" [(selected)]="fCat" [labelOf]="catLabel" />
        <sc-field [label]="titleLabel(fCat())" [(value)]="fTitle" />
        <sc-field [label]="personLabel(fCat())" [(value)]="fPerson" />
        @if (hasDate(fCat()) || fCat() === 'KEY_SCENE') { <sc-field label="Date / day" [(value)]="fDate" /> }
        @if (hasCost(fCat())) { <sc-field label="Estimated cost" [value]="fCost()" (valueChange)="fCost.set($event.replace(regexCost, ''))" inputMode="decimal" /> }
        <sc-field label="Details" [(value)]="fDetails" [multi]="true" [minLines]="3" />
      </div>
      <div actions><button class="btn text d-cancel" (click)="editing.set(null)">Cancel</button><button class="btn text" [disabled]="!fTitle().trim()" (click)="save(p)">Save</button></div>
    </sc-dialog>
  }
  @if (deleting(); as p) {
    <sc-confirm [title]="'Delete “' + p.title + '”?'" [text]="'This ' + catLabel(p.category).toLowerCase() + ' item will be removed.'" confirmLabel="Delete" [destructive]="true" (confirm)="remove(p)" (dismiss)="deleting.set(null)" />
  }`,
  styles: [':host{display:block;height:100%}'],
})
export class ProductionTab {
  studio = inject(StudioRepository);
  private undo = inject(UndoHost);
  movieId = input.required<number>();
  items = live<ProductionItem[] | null>(() => this.studio.production(this.movieId()), null);
  all = computed(() => this.items() ?? []);
  category = signal<ProductionCategory | null>(null);
  filters = computed<FilterGroup[]>(() => [{ title: 'Category', options: this.cats, value: this.category, labelOf: this.chipLabel }]);
  shown = computed(() => this.all().filter(p => this.category() == null || p.category === this.category()));
  done = computed(() => this.all().filter(p => p.isDone).length);
  budget = computed(() => this.sum(this.all()));
  groups = computed(() => PRODUCTION_CATEGORIES.map(cat => ({ cat, items: this.shown().filter(p => p.category === cat) })).filter(g => g.items.length));
  cats = PRODUCTION_CATEGORIES; money = money; regexCost = /[^\d.]/g;
  catLabel = (c: ProductionCategory) => ProductionCategoryInfo[c][0];
  hasCost = (c: ProductionCategory) => ProductionCategoryInfo[c][1];
  hasDate = (c: ProductionCategory) => ProductionCategoryInfo[c][2];
  personLabel = (c: ProductionCategory) => ProductionCategoryInfo[c][3];
  titleLabel = (c: ProductionCategory) => TITLE_LABEL[c];
  chipLabel = (c: ProductionCategory) => `${ProductionCategoryInfo[c][0]} (${this.all().filter(p => p.category === c).length})`;
  sum(l: ProductionItem[]) { return l.reduce((n, p) => n + (p.cost ?? 0), 0); }
  countDone(l: ProductionItem[]) { return l.filter(p => p.isDone).length; }
  meta(p: ProductionItem) { return [p.person, p.dateLabel, p.cost != null ? money(p.cost) : ''].filter(s => s.trim()).join(' · '); }
  editing = signal<ProductionItem | null>(null); deleting = signal<ProductionItem | null>(null);
  fCat = signal<ProductionCategory>('CHECKLIST'); fTitle = signal(''); fPerson = signal(''); fDate = signal(''); fCost = signal(''); fDetails = signal('');
  open(p: ProductionItem | null) {
    const x = p ?? newProductionItem({ movieId: this.movieId(), category: this.category() ?? 'CHECKLIST', title: '' });
    this.fCat.set(x.category); this.fTitle.set(x.title); this.fPerson.set(x.person); this.fDate.set(x.dateLabel);
    this.fCost.set(x.cost == null ? '' : x.cost % 1 === 0 ? String(Math.trunc(x.cost)) : String(x.cost)); this.fDetails.set(x.details); this.editing.set(x);
  }
  save(p: ProductionItem) {
    const c = parseFloat(this.fCost());
    this.studio.saveProductionItem({ ...p, category: this.fCat(), title: this.fTitle().trim(), person: this.fPerson().trim(), dateLabel: this.fDate().trim(), cost: isNaN(c) ? null : c, details: this.fDetails() });
    this.editing.set(null);
  }
  async remove(p: ProductionItem) { await this.studio.deleteProductionItem(p); this.undo.show('Item deleted', () => this.studio.restoreProductionItem(p)); }
}

void db; void insertSpoken; void MicButton;
