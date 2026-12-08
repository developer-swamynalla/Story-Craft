import { Component, computed, ElementRef, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { live } from '../data/db';
import { Character, IntExt, INT_EXTS, nextScriptType, Scene, SCRIPT_TYPES, ScriptElementType, ScriptElementTypeLabel, TIMES_OF_DAY, TimeOfDay } from '../data/models';
import { StudioRepository } from '../data/studio';
import { newElement, ScreenplayFormatter, ScriptCodec, ScriptElement } from '../domain/screenplay';
import { UndoHistory } from '../domain/utils';
import { AutoSave } from '../ui/autosave';
import { Field, FIELD_SIZING, growTextarea, Menu, MicButton, Picker, revealFocused, SaveIndicator, ScValue } from '../ui/common';
import { Nav } from '../ui/nav';
import { insertSpoken } from '../voice/dictation';
import { ExportRequest } from '../export/export-manager';
import { ExportSheet } from './parts';

const PLACEHOLDER: Record<ScriptElementType, string> = {
  ACTION: 'Action — what we see and hear', CHARACTER: 'CHARACTER NAME', VOICE_OVER: 'CHARACTER (V.O.)', PARENTHETICAL: '(beat)',
  DIALOGUE: 'Dialogue', TRANSITION: 'CUT TO:', SHOT: 'CLOSE ON / WIDE SHOT / POV', FLASHBACK: 'FLASHBACK – / END FLASHBACK', MONTAGE: 'MONTAGE – / END MONTAGE',
};
/** Screenplay lines long enough to be worth speaking; short ones (character, transition, camera) are typed. */
const LONG_LINES = new Set<ScriptElementType>(['ACTION', 'DIALOGUE', 'VOICE_OVER', 'FLASHBACK', 'MONTAGE']);
const CAPS = new Set<ScriptElementType>(['CHARACTER', 'VOICE_OVER', 'TRANSITION', 'SHOT', 'FLASHBACK', 'MONTAGE']);

function lineStyle(t: ScriptElementType): string {
  const indent = { CHARACTER: 32, VOICE_OVER: 32, PARENTHETICAL: 22, DIALOGUE: 14 }[t as string] ?? 0;
  const end = t === 'DIALOGUE' || t === 'PARENTHETICAL' ? 12 : 0;
  const bold = ['CHARACTER', 'VOICE_OVER', 'TRANSITION', 'SHOT', 'FLASHBACK', 'MONTAGE'].includes(t);
  return `margin-left:${indent}%;margin-right:${end}%;font-weight:${bold ? 700 : 400};font-style:${t === 'PARENTHETICAL' ? 'italic' : 'normal'};text-align:${t === 'TRANSITION' ? 'right' : 'left'}`;
}

@Component({
  selector: 'sc-scene-script', standalone: true, imports: [Menu, MicButton, Picker, Field, SaveIndicator, ExportSheet, ScValue],
  template: `<div class="screen">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" (click)="flush(); nav.back()"><span class="mi">arrow_back</span></button>
      <div class="title"><div class="main ellipsis">{{scene() ? number(scene()!.sceneNumber) : ''}}</div>
        <sc-save-indicator [status]="scriptSave.status()" [lastSaved]="scriptSave.lastSaved()" /></div>
      <button class="icon-btn" aria-label="Undo" [disabled]="!canUndo()" (click)="undo()"><span class="mi">undo</span></button>
      <button class="icon-btn" aria-label="Redo" [disabled]="!canRedo()" (click)="redo()"><span class="mi">redo</span></button>
      <button class="icon-btn" aria-label="Read screenplay" (click)="flush(); nav.go(['/screenplayRead', scene()?.movieId], { sceneId: id })"><span class="mi mo">menu_book</span></button>
      <button class="icon-btn" aria-label="Scene details" (click)="flush(); nav.go(['/scene', id])"><span class="mi mo">tune</span></button>
      <button class="icon-btn" aria-label="Export scene" (click)="flush(); exporting.set(true)"><span class="mi mo">ios_share</span></button>
    </div>
    <div class="screen-body scroll-y" style="overflow-x:hidden">
      <div style="max-width:820px;margin:0 auto;padding:12px 16px">
        @if (scene(); as s) {
          <button class="headcard" (click)="headingOpen.set(!headingOpen())">
            <div class="mono b">{{number(s.sceneNumber)}}</div>
            <div class="mono b c-primary">{{heading(s)}}</div>
            <div class="label-small c-variant">{{headingOpen() ? 'Tap to close' : 'Tap to edit scene heading'}}</div>
          </button>
          @if (headingOpen()) {
            <div class="col gap-8" style="padding-top:8px">
              <div class="row gap-8">
                <sc-picker class="grow" label="Int / Ext" [options]="intExts" [selected]="s.intExt" [labelOf]="intExtLabel" (changed)="editHeading({ intExt: $event })" />
                <sc-picker class="grow" label="Time" [options]="times" [selected]="s.timeOfDay" [labelOf]="timeLabel" (changed)="editHeading({ timeOfDay: $event })" />
              </div>
              <sc-field label="Location" [value]="s.location" caps="characters" (valueChange)="editHeading({ location: $event })" />
              <div class="row"><span class="grow body-large">Flashback scene</span>
                <button class="switch" role="switch" [class.on]="s.isFlashback" [attr.aria-checked]="s.isFlashback" (click)="editHeading({ isFlashback: !s.isFlashback })"></button></div>
            </div>
          }
          <div style="height:12px"></div>
        }
        @for (el of elements(); track el.id; let i = $index, first = $first, last = $last) {
          <div class="row line" [style.padding-top.px]="el.type === 'DIALOGUE' || el.type === 'PARENTHETICAL' || first ? 0 : 10">
            <div class="grow" style="min-width:0" [style]="style(el.type)">
              <textarea class="sl mono" rows="1" [attr.data-id]="el.id" [class.focused]="focusedId() === el.id"
                [scValue]="el.text" [placeholder]="placeholder(el.type)" [attr.autocapitalize]="caps(el.type) ? 'characters' : 'sentences'"
                (focus)="focusedId.set(el.id)" (input)="onInput(el, $event)" (keydown)="onKey(el, $event)"></textarea>
            </div>
            <div class="slot">@if (focusedId() === el.id && long(el.type)) { <sc-mic (heard)="spoken(el, $event)" /> }</div>
            <div class="slot">@if (focusedId() === el.id) {
              <button class="icon-btn s36" aria-label="Line actions" (mousedown)="$event.preventDefault()" (click)="m.toggle($event)"><span class="mi s20 c-variant">more_vert</span></button>
            }
              <sc-menu #m>
                <div class="menu-heading">{{typeLabel(el.type)}}</div>
                <button class="menu-item" (click)="addAfter(el.id)"><span class="mi">add</span>Insert line below</button>
                @if (!first) { <button class="menu-item" (click)="move(el.id, -1)"><span class="mi mo">arrow_upward</span>Move up</button> }
                @if (!last) { <button class="menu-item" (click)="move(el.id, 1)"><span class="mi mo">arrow_downward</span>Move down</button> }
                <div class="menu-divider"></div>
                <button class="menu-item danger" (click)="remove(el.id)"><span class="mi mo">delete</span>Delete line</button>
              </sc-menu>
            </div>
          </div>
        }
        <button class="btn text" style="margin-top:8px" (click)="addAfter(elements().at(-1)?.id ?? null)"><span class="mi">add</span>Add line</button>
        <div style="height:160px"></div>
      </div>
    </div>
    <div class="divider"></div>
    <div class="toolbar">
      @if (characters().length && (focusedType() === 'CHARACTER' || focusedType() === 'VOICE_OVER' || focusedType() === 'ACTION')) {
        <div class="chip-row" style="padding:6px 8px 0">
          @for (c of characters(); track c.id) { <button class="chip" (mousedown)="$event.preventDefault()" (click)="insertCharacter(c.name)">{{c.name.toUpperCase()}}</button> }
        </div>
      }
      <div class="chip-row" style="padding:6px 8px">
        @for (t of types; track t) {
          <button class="chip" [class.selected]="focusedType() === t" (mousedown)="$event.preventDefault()" (click)="setType(t)">{{typeLabel(t)}}</button>
        }
      </div>
    </div>
  </div>
  @if (exporting()) {
    <sc-export-sheet [title]="scene() ? number(scene()!.sceneNumber) : 'Scene'" [requests]="exportRequests" (dismiss)="exporting.set(false)" />
  }`,
  styles: [`.mono{font-family:ui-monospace,'Courier New',Courier,monospace;font-size:15px;line-height:22px}
    .b{font-weight:700}
    .headcard{display:block;width:100%;text-align:left;border:none;cursor:pointer;background:var(--surface-container);border-radius:8px;padding:12px;color:var(--on-background)}
    .sl{display:block;width:100%;font:inherit;font-family:ui-monospace,'Courier New',Courier,monospace;font-size:15px;line-height:22px;text-align:inherit;box-sizing:border-box;border:none;outline:none;resize:none;overflow:hidden;background:transparent;color:var(--on-background);padding:2px 0;caret-color:var(--primary);border-radius:4px}
    .sl.focused{background:color-mix(in srgb, var(--primary) 6%, transparent)}
    .sl::placeholder{color:var(--on-surface-variant);opacity:.45}
    .line{align-items:flex-start}
    .slot{width:36px;height:30px;display:flex;align-items:center;justify-content:center;flex:none}
    .s36{width:36px;height:36px}
    .toolbar{background:var(--surface-container-lowest);padding-bottom:var(--safe-bottom);flex:none}`],
})
export class SceneScriptScreen implements OnInit, OnDestroy {
  nav = inject(Nav);
  private studio = inject(StudioRepository);
  private host = inject(ElementRef<HTMLElement>);
  idParam = input<string>('', { alias: 'id' });
  id = 0;
  types = SCRIPT_TYPES; intExts = INT_EXTS; times = [...TIMES_OF_DAY] as TimeOfDay[];
  number = ScreenplayFormatter.sceneNumberLabel; heading = (s: Scene) => ScreenplayFormatter.heading(s);
  intExtLabel = (v: IntExt) => IntExt[v]; timeLabel = (t: TimeOfDay) => t.charAt(0) + t.slice(1).toLowerCase();
  typeLabel = (t: ScriptElementType) => ScriptElementTypeLabel[t];
  placeholder = (t: ScriptElementType) => PLACEHOLDER[t];
  style = lineStyle; caps = (t: ScriptElementType) => CAPS.has(t); long = (t: ScriptElementType) => LONG_LINES.has(t);

  scene = signal<Scene | null>(null);
  elements = signal<ScriptElement[]>([]);
  characters = signal<Character[]>([]);
  focusedId = signal<string | null>(null);
  canUndo = signal(false); canRedo = signal(false);
  headingOpen = signal(false); exporting = signal(false);
  focusedType = computed(() => this.elements().find(e => e.id === this.focusedId())?.type ?? null);
  exportRequests: ExportRequest[] = [];

  private history = new UndoHistory<ScriptElement[]>();
  private lastRecord = 0;
  scriptSave = new AutoSave<ScriptElement[]>(els => this.studio.updateSceneScript(this.id, els), 600);
  private headingSave = new AutoSave<Scene>(s => this.studio.updateScene(s), 600);

  async ngOnInit() {
    this.id = Number(this.idParam());
    this.exportRequests = [{ kind: 'SCENE_PDF', itemId: this.id }, { kind: 'SCENE_TXT', itemId: this.id }];
    const s = await this.studio.getScene(this.id);
    if (!s) { this.nav.back(); return; }
    this.scene.set(s);
    const els = ScriptCodec.decode(s.script);
    this.elements.set(els.length ? els : [newElement('ACTION')]);
    const lastEl = this.elements().at(-1)!;
    this.focus(lastEl.id, lastEl.text.length);
    this.characters.set(await this.studio.charactersByName(s.movieId));
  }
  ngOnDestroy() { this.flush(); this.scriptSave.dispose(); this.headingSave.dispose(); }
  flush() { this.scriptSave.flush(); this.headingSave.flush(); }

  editHeading(p: Partial<Scene>) {
    const s = this.scene(); if (!s) return;
    const n = { ...s, ...p }; this.scene.set(n); this.headingSave.submit(n);
  }

  private commit(next: ScriptElement[], coalesce: boolean, relayout = true) {
    const now = Date.now();
    if (!coalesce || now - this.lastRecord > 1500) { this.history.record(this.elements()); this.lastRecord = now; }
    this.elements.set(next); this.scriptSave.submit(next); this.refresh();
    if (relayout) this.resizeAll();
  }
  private refresh() { this.canUndo.set(this.history.canUndo); this.canRedo.set(this.history.canRedo); }

  private box(id: string) { return this.host.nativeElement.querySelector(`textarea[data-id="${id}"]`) as HTMLTextAreaElement | null; }
  /** Only needed on older WebViews (newer ones size each line to its text with CSS, without any script). */
  private resizeAll() {
    if (FIELD_SIZING) return;
    setTimeout(() => this.host.nativeElement.querySelectorAll('textarea.sl').forEach((t: Element) => growTextarea(t as HTMLTextAreaElement)));
  }
  private focus(id: string, at: number, force = false) {
    setTimeout(() => {
      this.resizeAll();
      const b = this.box(id); if (!b) return;
      if (force || document.activeElement !== b) { b.focus({ preventScroll: false }); const p = Math.max(0, Math.min(at, b.value.length)); b.setSelectionRange(p, p); }
      this.focusedId.set(id);
      revealFocused();
    });
  }

  onInput(el: ScriptElement, e: Event) {
    const t = e.target as HTMLTextAreaElement;
    growTextarea(t);
    const list = this.elements(); const i = list.findIndex(x => x.id === el.id); if (i < 0) return;
    // Typing changes one line only: no other line is measured or redrawn.
    if (t.value !== list[i].text) this.commit(list.map((x, k) => (k === i ? { ...x, text: t.value } : x)), true, false);
  }

  /** Enter starts the next line (character → dialogue → character…). In an action block a single Enter is a line break; a second one moves on. */
  onKey(el: ScriptElement, e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const t = e.target as HTMLTextAreaElement;
    const cursor = t.selectionStart, value = t.value;
    const doubled = cursor > 0 && value[cursor - 1] === '\n';
    if (el.type === 'ACTION' && !doubled) return;
    e.preventDefault();
    const list = this.elements(); const i = list.findIndex(x => x.id === el.id); if (i < 0) return;
    const before = value.slice(0, doubled ? cursor - 1 : cursor).replace(/\n+$/, '');
    const after = value.slice(t.selectionEnd);
    const nextEl = newElement(nextScriptType(el.type), after);
    const next = [...list]; next[i] = { ...list[i], text: before }; next.splice(i + 1, 0, nextEl);
    t.value = before;
    this.commit(next, false);
    this.focus(nextEl.id, 0);
  }

  spoken(el: ScriptElement, heard: string) {
    const b = this.box(el.id);
    const r = insertSpoken(el.text, b?.selectionStart ?? el.text.length, b?.selectionEnd ?? el.text.length, heard, false);
    this.commit(this.elements().map(x => (x.id === el.id ? { ...x, text: r.text } : x)), false);
    this.focus(el.id, r.cursor, true);
  }

  setType(type: ScriptElementType) {
    const list = this.elements(); const i = list.findIndex(x => x.id === this.focusedId());
    if (i < 0) { this.addAfter(null, type); return; }
    this.commit(list.map((x, k) => (k === i ? { ...x, type } : x)), false);
    this.focus(list[i].id, list[i].text.length);
  }

  addAfter(id: string | null, type?: ScriptElementType, text = '') {
    const list = this.elements(); let i = list.findIndex(x => x.id === id); if (i < 0) i = list.length - 1;
    const el = newElement(type ?? (list[i] ? nextScriptType(list[i].type) : 'ACTION'), text);
    const next = [...list]; next.splice(i + 1, 0, el);
    this.commit(next, false); this.focus(el.id, text.length);
  }

  /** Inserts a character cue followed by an empty dialogue line. */
  insertCharacter(name: string) {
    const list = this.elements(); const focused = list.find(x => x.id === this.focusedId());
    const dialogue = newElement('DIALOGUE');
    const next = [...list];
    if (focused && (focused.type === 'CHARACTER' || focused.type === 'VOICE_OVER') && !focused.text.trim()) {
      const i = list.indexOf(focused);
      next[i] = { ...focused, text: name.toUpperCase() }; next.splice(i + 1, 0, dialogue);
    } else {
      let i = list.findIndex(x => x.id === this.focusedId()); if (i < 0) i = list.length - 1;
      next.splice(i + 1, 0, newElement('CHARACTER', name.toUpperCase()), dialogue);
    }
    this.commit(next, false); this.focus(dialogue.id, 0);
  }

  remove(id: string) {
    const list = this.elements(); const i = list.findIndex(x => x.id === id); if (i < 0) return;
    let next = list.filter(x => x.id !== id); if (!next.length) next = [newElement('ACTION')];
    this.commit(next, false);
    const f = next[Math.max(0, i - 1)]; if (f) this.focus(f.id, f.text.length);
  }

  move(id: string, delta: number) {
    const list = [...this.elements()]; const i = list.findIndex(x => x.id === id); const j = i + delta;
    if (i < 0 || j < 0 || j >= list.length) return;
    const [x] = list.splice(i, 1); list.splice(j, 0, x);
    this.commit(list, false); this.focus(id, x.text.length);
  }

  undo() { const v = this.history.undo(this.elements()); if (v) this.apply(v); }
  redo() { const v = this.history.redo(this.elements()); if (v) this.apply(v); }
  private apply(v: ScriptElement[]) { this.elements.set(v); this.scriptSave.submit(v); this.refresh(); this.resizeAll(); }
}

/**
 * Properly formatted screenplay reading mode, laid out like a printed page: Courier-style type on a paper-white
 * sheet, with standard indents for character cues, dialogue and transitions.
 */
@Component({
  selector: 'sc-screenplay-reader', standalone: true, imports: [ExportSheet],
  template: `<div class="screen" style="background:var(--surface-container-lowest)">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" (click)="nav.back()"><span class="mi">arrow_back</span></button>
      <div class="title"><div class="main ellipsis">{{movie()?.title ?? 'Screenplay'}}</div></div>
      <button class="icon-btn" aria-label="Export screenplay" [disabled]="!movie()" (click)="exporting.set(true)"><span class="mi mo">ios_share</span></button>
    </div>
    <div class="screen-body scroll-y">
      <div style="max-width:720px;margin:0 auto;padding:0 10px">
        <div class="paper" style="margin-top:12px;padding:64px 24px">
          <div class="sp b" style="font-size:16px;text-align:center">{{(movie()?.title ?? '').toUpperCase()}}</div>
          @if (movie()?.alternativeTitle?.trim()) { <div class="sp" style="text-align:center">({{movie()!.alternativeTitle}})</div> }
          @if (scenes()?.length === 0) { <div class="sp" style="text-align:center;margin-top:24px">No scenes written yet.</div> }
        </div>
        @for (s of scenes() ?? []; track s.id) {
          <div class="paper scene" [attr.data-scene]="s.id" [class.click]="!readOnly()" (click)="open(s)">
            @for (l of lines(s); track $index) {
              @switch (l.kind) {
                @case ('BLANK') { <div style="height:10px"></div> }
                @case ('ACTION') { <div class="sp">{{l.text}}</div> }
                @case ('CHARACTER') { <div class="sp" style="margin-left:36%">{{l.text}}</div> }
                @case ('PARENTHETICAL') { <div class="sp" style="margin-left:27%;margin-right:20%">{{l.text}}</div> }
                @case ('DIALOGUE') { <div class="sp" style="margin-left:17%;margin-right:15%">{{l.text}}</div> }
                @case ('TRANSITION') { <div class="sp" style="text-align:right">{{l.text}}</div> }
                @default { <div class="sp b">{{l.text}}</div> }
              }
            }
          </div>
        }
        <div class="paper" style="padding:24px">@if (scenes()?.length) { <div class="sp b" style="text-align:center">THE END</div> }</div>
        <div style="height:48px"></div>
      </div>
    </div>
  </div>
  @if (exporting() && movie(); as m) {
    <sc-export-sheet [title]="m.title" [requests]="[{ kind: 'SCREENPLAY_PDF', movieId: m.id }, { kind: 'SCREENPLAY_TXT', movieId: m.id }]" (dismiss)="exporting.set(false)" />
  }`,
  styles: [`.paper{background:#FDFBF6;color:#151515}
    .scene{padding:8px 16px 18px 22px}
    .scene.click{cursor:pointer}
    .sp{font-family:ui-monospace,'Courier New',Courier,monospace;font-size:13px;line-height:18px;white-space:pre-wrap;overflow-wrap:anywhere}
    .b{font-weight:700}`],
})
export class ScreenplayReaderScreen {
  nav = inject(Nav);
  private studio = inject(StudioRepository);
  private host = inject(ElementRef<HTMLElement>);
  movieIdParam = input<string>('', { alias: 'movieId' });
  sceneId = input<string>('');
  ro = input<string>('');
  readOnly = computed(() => this.ro() === 'true');
  exporting = signal(false);
  private scrolled = false;
  movie = live(() => this.studio.getMovie(Number(this.movieIdParam())), undefined);
  scenes = live(async () => {
    const list = await this.studio.scenes(Number(this.movieIdParam()));
    if (!this.scrolled && this.sceneId()) {
      this.scrolled = true;
      setTimeout(() => this.host.nativeElement.querySelector(`[data-scene="${this.sceneId()}"]`)?.scrollIntoView({ block: 'start' }), 50);
    }
    return list;
  }, null as Scene[] | null);
  lines = (s: Scene) => ScreenplayFormatter.sceneLines(s);
  open(s: Scene) { if (!this.readOnly()) this.nav.go(['/sceneScript', s.id]); }
}
