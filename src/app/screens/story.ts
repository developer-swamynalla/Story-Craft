import { Component, computed, ElementRef, inject, input, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { db, live } from '../data/db';
import { Movie, STORY_SHOWN, StorySection, StorySectionRow } from '../data/models';
import { storyParts, StoryPart } from '../domain/formats';
import { SettingsService } from '../data/settings';
import { StudioRepository } from '../data/studio';
import { Dates, plural, TextStats, twoDigits, UndoHistory } from '../domain/utils';
import { AutoSave } from '../ui/autosave';
import { Field, growTextarea, Menu, revealFocused, SaveIndicator, ScValue, WindowSize } from '../ui/common';
import { TopBar } from '../ui/shell';
import { Nav } from '../ui/nav';
import { immersive, keepScreenOn } from '../platform/platform';
import { insertSpoken, VoiceInputService } from '../voice/dictation';
import { editorFamily } from './settings';

interface TV { text: string; start: number; end: number; }

@Component({
  selector: 'sc-story-editor', standalone: true, imports: [Menu, Field, SaveIndicator, ScValue],
  template: `<div class="screen">
    @if (!fullScreen()) {
      <div class="topbar">
        <button class="icon-btn" aria-label="Back" (click)="save.flush(); nav.back()"><span class="mi">arrow_back</span></button>
        <div class="title" style="padding-right:4px">
          <button class="secbtn" [class.open]="secMenu.open()" (click)="secMenu.toggle($event)" aria-label="Choose section"><span class="main">{{label(section())}}</span><span class="mi caret">expand_more</span></button>
          <div class="sub ellipsis">{{movieTitle()}}</div>
        </div>
        <sc-menu #secMenu role="listbox">@for (p of parts(); track p.key; let i = $index) {
          <button class="menu-item" [class.sel]="p.key === section()" (click)="switchTo(p.key)"><span class="label-large" style="width:22px;opacity:.7">{{two(i + 1)}}</span><span class="grow ellipsis">{{p.label}}</span>
            @if (p.key === section()) { <span class="mi s20 check">check</span> }</button> }</sc-menu>
        <button class="icon-btn" aria-label="Undo" [disabled]="!canUndo() || reading()" (click)="undo()"><span class="mi">undo</span></button>
        <button class="icon-btn" aria-label="Redo" [disabled]="!canRedo() || reading()" (click)="redo()"><span class="mi">redo</span></button>
        @if (!reading()) { <button class="icon-btn" aria-label="Voice typing" (mousedown)="$event.preventDefault()" (click)="dictate()"><span class="mi">mic</span></button> }
        <button class="icon-btn" aria-label="Save now" (click)="save.flush()"><span class="mi mo">save</span></button>
        @if (win.wide()) {
          <button class="icon-btn" aria-label="Search in text" (click)="searching.set(!searching())"><span class="mi mo">search</span></button>
          <button class="icon-btn" [attr.aria-label]="reading() ? 'Edit' : 'Reading mode'" (click)="reading.set(!reading())"><span class="mi mo">{{reading() ? 'edit' : 'menu_book'}}</span></button>
          <button class="icon-btn" aria-label="Full screen" (click)="setFull(true)"><span class="mi mo">fullscreen</span></button>
        } @else {
          <button class="icon-btn" aria-label="More options" (click)="more.toggle($event)"><span class="mi">more_vert</span></button>
          <sc-menu #more>
            <button class="menu-item" (click)="searching.set(!searching())"><span class="mi mo">search</span>Find in text</button>
            <button class="menu-item" (click)="reading.set(!reading())"><span class="mi mo">{{reading() ? 'edit' : 'menu_book'}}</span>{{reading() ? 'Back to editing' : 'Reading mode'}}</button>
            <button class="menu-item" (click)="setFull(true)"><span class="mi mo">fullscreen</span>Full screen</button>
          </sc-menu>
        }
      </div>
    }
    @if (searching()) {
      <div class="row" style="background:var(--surface-container);padding:6px 12px">
        <sc-field class="grow" [placeholder]="'Find in ' + label(section())" [(value)]="query" (valueChange)="matchIndex.set(0)" (enter)="goTo(matchIndex() + 1)" />
        <span class="label-medium" style="padding:0 8px">{{matches().length ? (matchIndex() + 1) + '/' + matches().length : '0/0'}}</span>
        <button class="icon-btn" aria-label="Previous" [disabled]="!matches().length" (click)="goTo(matchIndex() - 1)"><span class="mi">keyboard_arrow_up</span></button>
        <button class="icon-btn" aria-label="Next" [disabled]="!matches().length" (click)="goTo(matchIndex() + 1)"><span class="mi">keyboard_arrow_down</span></button>
        <button class="icon-btn" aria-label="Close search" (click)="searching.set(false); query.set('')"><span class="mi">close</span></button>
      </div>
    }
    <div class="screen-body scroll-y" #scroller>
      <div style="max-width:760px;margin:0 auto;padding:16px 24px" [style.padding-top]="fullScreen() ? 'calc(var(--safe-top) + 16px)' : null">
        @if (!fullScreen()) {
          <div class="body-small c-variant" style="margin-bottom:12px">{{hint(section())}}</div>
          @if (currentPart()?.extra) { <div class="note body-small"><span class="mi mo s18">info</span>Not part of the {{format()}} structure. Your writing here is kept; empty this part to hide it.</div> }
        }
        @if (reading()) {
          <div class="pre" [style]="editorStyle()">@if (!text().trim()) {<span>Nothing written yet.</span>} @else {@for (p of pieces(); track $index) {@if (p.hit) {<mark>{{p.t}}</mark>} @else {<span>{{p.t}}</span>}}}</div>
        } @else if (loaded()) {
          <textarea #box class="editor" [style]="editorStyle()" [scValue]="text()" placeholder="Begin writing…" autocapitalize="sentences"
            (input)="onInput()" (keydown)="onKey($event)"></textarea>
        }
        <div style="height:240px"></div>
      </div>
      @if (fullScreen()) {
        <button class="icon-btn exitfs" aria-label="Exit full screen" (click)="setFull(false)"><span class="mi mo">fullscreen_exit</span></button>
      }
    </div>
    <div class="divider"></div>
    <div class="row gap-8 foot">
      <button class="icon-btn" aria-label="Previous section" [disabled]="idx() <= 0" (click)="switchTo(parts()[idx() - 1].key)"><span class="mi">keyboard_arrow_left</span></button>
      <div class="col grow">
        <div class="label-medium">{{counts()}}</div>
        <div class="row" style="min-width:0"><sc-save-indicator [status]="save.status()" [lastSaved]="save.lastSaved()" />
          @if (updatedAt() > 0) { <span class="label-small c-variant ellipsis">&nbsp;&nbsp;· edited {{edited()}}</span> }</div>
      </div>
      <button class="icon-btn" aria-label="Next section" [disabled]="idx() >= parts().length - 1" (click)="switchTo(parts()[idx() + 1].key)"><span class="mi">keyboard_arrow_right</span></button>
    </div>
  </div>`,
  styles: [`.secbtn{display:flex;align-items:center;border:none;background:none;padding:0;cursor:pointer;color:var(--on-surface);max-width:100%;min-width:0}
    .secbtn .main{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .editor{width:100%;border:none;outline:none;background:transparent;resize:none;padding:0;overflow:hidden;display:block;caret-color:var(--primary);color:var(--on-background)}
    .editor::placeholder{color:var(--on-surface-variant);opacity:.5}
    .foot{background:var(--surface-container-lowest);padding:4px 8px calc(4px + var(--safe-bottom)) 8px;flex:none}
    .exitfs{position:absolute;top:calc(var(--safe-top) + 4px);right:4px;opacity:.6}
    mark{background:color-mix(in srgb, var(--primary) 35%, transparent);color:inherit}
    .note{display:flex;gap:8px;align-items:flex-start;background:var(--surface-container);border-radius:12px;padding:10px 12px;margin-bottom:14px;color:var(--on-surface-variant)}`],
})
export class StoryEditorScreen implements OnInit, OnDestroy {
  nav = inject(Nav);
  win = inject(WindowSize);
  private studio = inject(StudioRepository);
  private settings = inject(SettingsService);
  private voice = inject(VoiceInputService);
  movieIdParam = input<string>('', { alias: 'movieId' });
  sectionParam = input<string>('', { alias: 'section' });
  two = twoDigits;
  section = signal<StorySection>('INTRODUCTION' as StorySection);
  /** The movie (for its format's story structure) and which parts already have writing. */
  movie = signal<Movie | null>(null);
  private writtenParts = signal(new Set<StorySection>());
  parts = computed<(StoryPart & { extra?: boolean })[]>(() => storyParts(this.movie(), s => this.writtenParts().has(s) || s === this.section()));
  currentPart = computed(() => this.parts().find(p => p.key === this.section()));
  format = computed(() => (this.movie()?.format ?? '').trim() || 'Feature Film');
  label = (s: StorySection) => this.parts().find(p => p.key === s)?.label ?? s;
  hint = (s: StorySection) => this.parts().find(p => p.key === s)?.hint ?? '';
  text = signal(''); loaded = signal(false); updatedAt = signal(0); movieTitle = signal('');
  canUndo = signal(false); canRedo = signal(false);
  fullScreen = signal(false); reading = signal(false); searching = signal(false); query = signal(''); matchIndex = signal(0);
  private history = new UndoHistory<TV>();
  private lastRecord = 0;
  private box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private movieId = 0;
  save = new AutoSave<{ section: StorySection; text: string }>(async p => {
    await this.studio.saveStorySection(this.movieId, p.section, p.text);
    this.updatedAt.set(Date.now());
  }, 600);
  idx = computed(() => this.parts().findIndex(p => p.key === this.section()));
  matches = computed(() => TextStats.findAll(this.text(), this.query()));
  counts = computed(() => `${plural(TextStats.words(this.text()), 'word')} · ${plural(this.text().length, 'character')}`);
  edited = computed(() => Dates.dateTime(this.updatedAt()));
  editorStyle = computed(() => {
    const s = this.settings.settings();
    return `font-family:${editorFamily(s.editorFont)};font-size:${s.editorFontSize}px;line-height:${s.editorFontSize * 1.65}px`;
  });
  pieces = computed(() => {
    const t = this.text(), q = this.query(); const out: { t: string; hit: boolean }[] = []; let last = 0;
    if (q) for (const i of this.matches()) { out.push({ t: t.slice(last, i), hit: false }, { t: t.slice(i, i + q.length), hit: true }); last = i + q.length; }
    out.push({ t: t.slice(last), hit: false });
    return out;
  });

  async ngOnInit() {
    this.movieId = Number(this.movieIdParam());
    const m = (await this.studio.getMovie(this.movieId)) ?? null;
    this.movie.set(m);
    this.writtenParts.set(new Set((await this.studio.story(this.movieId)).filter(r => r.content.trim()).map(r => r.section)));
    const all = storyParts(m, x => this.writtenParts().has(x));
    const s = (all.find(x => x.key === this.sectionParam())?.key ?? (STORY_SHOWN.includes(this.sectionParam() as StorySection) ? this.sectionParam() : all[0].key)) as StorySection;
    if (this.settings.current().keepScreenOn) keepScreenOn(true);
    await this.load(s);
  }
  private async load(s: StorySection) {
    this.loaded.set(false);
    this.section.set(s);
    this.movieTitle.set(this.movie()?.title ?? (await this.studio.getMovie(this.movieId))?.title ?? '');
    const e = await this.studio.getStorySection(this.movieId, s);
    this.text.set(e?.content ?? ''); this.updatedAt.set(e?.updatedAt ?? 0);
    this.history.clear(); this.refresh();
    this.loaded.set(true);
    setTimeout(() => { this.grow(); const b = this.box()?.nativeElement; if (b) { b.focus({ preventScroll: true }); b.setSelectionRange(b.value.length, b.value.length); } });
  }
  async switchTo(s: StorySection) {
    if (s === this.section()) return;
    await this.save.flush();
    // Keep the list of written parts current, so a part emptied here drops out if its format doesn't use it.
    const cur = this.section(); const has = !!this.text().trim();
    this.writtenParts.update(set => { const n = new Set(set); if (has) n.add(cur); else n.delete(cur); return n; });
    await this.load(s);
  }

  /** Older WebViews only: newer ones grow the editor with CSS, so typing runs no layout code at all. */
  private grow() { const b = this.box()?.nativeElement; if (b) growTextarea(b); }
  private current(): TV { const b = this.box()?.nativeElement; return { text: this.text(), start: b?.selectionStart ?? this.text().length, end: b?.selectionEnd ?? this.text().length }; }
  private prev: TV = { text: '', start: 0, end: 0 };
  onKey(e: KeyboardEvent) {
    this.prev = this.current();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.save.flush(); }
  }
  onInput() {
    const b = this.box()!.nativeElement; const v = b.value; const old = this.text();
    const now = Date.now();
    // Coalesce typing into undo steps: new step after a pause, a space/newline, or a large edit.
    const big = Math.abs(v.length - old.length) > 1;
    const boundary = v.length > old.length && /\s/.test(v.charAt(b.selectionStart - 1));
    if (now - this.lastRecord > 1500 || big || boundary) { this.history.record(this.prev.text === old ? this.prev : { text: old, start: old.length, end: old.length }); this.lastRecord = now; }
    this.text.set(v); this.prev = this.current();
    this.save.submit({ section: this.section(), text: v });
    this.grow(); this.refresh();
  }
  private apply(v: TV) {
    this.text.set(v.text);
    const b = this.box()?.nativeElement; if (b) { b.value = v.text; b.setSelectionRange(v.start, v.end); this.grow(); }
    this.save.submit({ section: this.section(), text: v.text }); this.refresh();
  }
  undo() { const p = this.history.undo(this.current()); if (p) this.apply(p); }
  redo() { const n = this.history.redo(this.current()); if (n) this.apply(n); }
  private refresh() { this.canUndo.set(this.history.canUndo); this.canRedo.set(this.history.canRedo); }

  /** Voice typing: the shared popup; on OK the words go in at the cursor, as if typed (so undo works too). */
  dictate() {
    const cur = this.current();
    this.voice.listen(heard => {
      this.history.record(cur);
      const r = insertSpoken(this.text(), cur.start, cur.end, heard, false);
      this.apply({ text: r.text, start: r.cursor, end: r.cursor });
      setTimeout(() => this.box()?.nativeElement.focus());
    });
  }
  goTo(i: number) {
    const m = this.matches(); if (!m.length) return;
    const idx = ((i % m.length) + m.length) % m.length; this.matchIndex.set(idx);
    if (!this.reading()) {
      const b = this.box()?.nativeElement; if (!b) return;
      b.focus(); b.setSelectionRange(m[idx], m[idx] + this.query().length);
      // Scroll the match into view: measure with a mirror of the text up to the match.
      const lines = this.text().slice(0, m[idx]).split('\n').length;
      const lh = this.settings.current().editorFontSize * 1.65;
      const sc = b.closest('.scroll-y') as HTMLElement; if (sc) sc.scrollTop = Math.max(0, b.offsetTop + (lines - 3) * lh);
    }
  }
  setFull(on: boolean) { this.fullScreen.set(on); immersive(on); }
  ngOnDestroy() { this.save.flush(); this.save.dispose(); keepScreenOn(false); if (this.fullScreen()) immersive(false); }
}

/** Distraction-free reading mode for the complete story, in order. */
@Component({
  selector: 'sc-story-reader', standalone: true, imports: [TopBar],
  template: `<div class="screen">
    <sc-topbar title="Reading mode" (goBack)="nav.back()">
      <button class="icon-btn" aria-label="Smaller text" (click)="size.set(max(12, size() - 1))"><span class="mi">text_decrease</span></button>
      <button class="icon-btn" aria-label="Larger text" (click)="size.set(min(32, size() + 1))"><span class="mi">text_increase</span></button>
    </sc-topbar>
    <div class="screen-body scroll-y"><div style="max-width:760px;margin:0 auto;padding:24px 24px 96px 24px">
      <div class="display-small" style="text-align:center">{{(movie()?.title ?? '').toUpperCase()}}</div>
      @if (brief()) { <div class="c-variant" style="text-align:center;margin-top:10px;font-size:17px;line-height:1.5">“{{brief()}}”</div> }
      <div class="label-medium c-primary" style="text-align:center;margin-top:8px">{{total()}} words · ~{{minutes()}} min read</div>
      <div style="height:28px"></div>
      @if (!written().length) { <div [style]="body()">No story written yet. Open a section from the Story tab to begin.</div> }
      @for (p of written(); track p.key) {
        <div style="padding-bottom:28px">
          <div class="row"><span class="label-large c-primary grow">{{p.label}}</span>
            @if (!ro()) { <button class="icon-btn" [attr.aria-label]="'Edit ' + p.label" (click)="nav.go(['/story', movieId(), p.key])"><span class="mi mo c-variant">edit</span></button> }</div>
          <div class="divider"></div>
          <div class="pre" style="margin-top:12px" [style]="body()">{{content(p.key)}}</div>
        </div>
      }
    </div></div>
  </div>`,
})
export class StoryReaderScreen {
  nav = inject(Nav);
  private studio = inject(StudioRepository);
  private settings = inject(SettingsService);
  movieIdParam = input<string>('', { alias: 'movieId' });
  roParam = input<string | undefined>(undefined, { alias: 'ro' });
  movieId = computed(() => Number(this.movieIdParam()));
  ro = computed(() => this.roParam() === 'true');
  movie = live<Movie | undefined>(() => db.movies.get(this.movieId()), undefined);
  story = live<StorySectionRow[]>(() => this.studio.story(this.movieId()), []);
  size = signal(this.settings.current().editorFontSize);
  max = Math.max; min = Math.min;
  by = computed(() => new Map(this.story().map(s => [s.section, s.content])));
  /** The written parts in the order of the movie's format. */
  written = computed(() => storyParts(this.movie(), s => !!(this.by().get(s) ?? '').trim()).filter(p => (this.by().get(p.key) ?? '').trim()));
  brief = computed(() => { const m = this.movie(); return m ? (m.logline.trim() || m.concept.trim()) : ''; });
  total = computed(() => this.story().reduce((n, s) => n + TextStats.words(s.content), 0));
  minutes = computed(() => TextStats.readingMinutes(this.story().map(s => s.content).join(' ')));
  body = computed(() => `font-family:${editorFamily(this.settings.settings().editorFont)};font-size:${this.size()}px;line-height:${this.size() * 1.7}px;color:var(--on-background)`);
  content(s: StorySection) { return (this.by().get(s) ?? '').trim(); }
}
