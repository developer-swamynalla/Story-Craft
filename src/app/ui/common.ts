import {
  AfterViewInit, Component, computed, Directive, effect, ElementRef, HostListener, inject, Injectable, input, model, OnDestroy, output, signal, TemplateRef,
  ViewChild, contentChild, NgZone,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ImageStore } from '../data/images';
import { ProjectStatus } from '../data/models';
import { UserProfile } from '../data/settings';
import { Dates, initials, javaHash } from '../domain/utils';
import { SaveStatus } from './autosave';
import { insertSpoken, VoiceInputService } from '../voice/dictation';
import { Transliterate } from '../domain/transliterate';
import { pickImage } from '../platform/platform';

// ---------------------------------------------------------------------------------------------
// Window size: phone, wide (>= 600px: tablets and landscape) and Android tablet (both sides >= 600px)
// ---------------------------------------------------------------------------------------------

@Injectable({ providedIn: 'root' })
export class WindowSize {
  readonly width = signal(window.innerWidth);
  readonly height = signal(window.innerHeight);
  readonly wide = computed(() => this.width() >= 600);
  /** Tablet layouts (two-column Home, even Story grid, side list in the workspace): both sides at least 600px. */
  readonly tablet = computed(() => Math.min(this.width(), this.height()) >= 600);
  /** True while the on-screen keyboard is up (the bottom bar hides, like the app). */
  readonly keyboard = signal(false);
  constructor() {
    const vv = window.visualViewport;
    // In the Android app the page itself shrinks above the keyboard, and the app says when the keyboard is up.
    let nativeKb: boolean | null = null;
    const update = () => {
      this.width.set(window.innerWidth); this.height.set(window.innerHeight);
      if (nativeKb == null && vv) this.keyboard.set(window.innerHeight - vv.height > 150);
    };
    window.addEventListener('resize', update);
    vv?.addEventListener('resize', update);
    window.addEventListener('nativekeyboard', (e: any) => {
      nativeKb = !!e.detail; this.keyboard.set(nativeKb); update();
      // One gentle scroll, only if the box is still hidden after the page has settled.
      if (nativeKb) setTimeout(revealFocused, 120);
    });
    // Hide the bottom bar as soon as a text box is tapped, so the screen changes once rather than twice.
    const isText = (el: Element | null) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'file', 'range', 'color'].includes(el.type)) || (el as HTMLElement | null)?.isContentEditable;
    document.addEventListener('focusin', e => { if (nativeKb != null && isText(e.target as Element)) this.keyboard.set(true); });
    document.addEventListener('focusout', () => setTimeout(() => { if (nativeKb === false && !isText(document.activeElement)) this.keyboard.set(false); }, 200));
  }
}

/** Scrolls the focused text box into view when it sits under the keyboard (or off the top). */
export function revealFocused() {
  const el = document.activeElement as HTMLElement | null;
  if (!el || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable)) return;
  const h = window.visualViewport?.height ?? window.innerHeight;
  const r = el.getBoundingClientRect();
  if (r.bottom <= h - 12 && r.top >= 56) return;
  // A tall box: bring its lower part (where the cursor usually is) into view; a small one: just above the keyboard.
  el.scrollIntoView({ block: r.height > h * 0.5 ? 'end' : 'nearest', behavior: 'smooth' });
}

// ---------------------------------------------------------------------------------------------
// Auto-growing text area (minLines like Compose)
// ---------------------------------------------------------------------------------------------

@Directive({ selector: 'textarea[autosize]', standalone: true })
export class AutosizeDirective implements AfterViewInit {
  minRows = input(1, { alias: 'autosize' });
  private el = inject(ElementRef<HTMLTextAreaElement>);
  constructor() { effect(() => { this.minRows(); queueMicrotask(() => this.resize()); }); }
  ngAfterViewInit() { this.resize(); new ResizeObserver(() => this.resize()).observe(this.el.nativeElement); }
  @HostListener('input') resize() {
    const t = this.el.nativeElement as HTMLTextAreaElement;
    const lh = parseFloat(getComputedStyle(t).lineHeight) || 24;
    const pad = parseFloat(getComputedStyle(t).paddingTop) + parseFloat(getComputedStyle(t).paddingBottom);
    t.style.height = 'auto';
    t.style.height = Math.max(t.scrollHeight, lh * (this.minRows() || 1) + pad) + 'px';
  }
}
/** Lets code refresh an auto-sized box after setting its value. */
export function resizeLater(el: HTMLTextAreaElement | null) { if (el) setTimeout(() => el.dispatchEvent(new Event('input')), 0); }

// ---------------------------------------------------------------------------------------------
// Mic button and text fields
// ---------------------------------------------------------------------------------------------

/** The small microphone shown in long text boxes: opens the shared "Speak to type" popup. */
@Component({
  selector: 'sc-mic', standalone: true,
  template: `<button type="button" class="icon-btn s40" [style.color]="tint() || 'var(--primary)'" aria-label="Voice typing" (mousedown)="$event.preventDefault()" (click)="open()">
    <span class="mi mo s22">mic</span></button>`,
  styles: [':host{display:inline-flex;flex:none}'],
})
export class MicButton {
  heard = output<string>();
  tint = input<string | null>(null);
  private voice = inject(VoiceInputService);
  open() { this.voice.listen(t => this.heard.emit(t)); }
}

/** Rounded search box used on every list (My movies, Ideas, Library): soft pill with an icon and a clear button. */
@Component({
  selector: 'sc-search', standalone: true,
  template: `<label class="search-pill" [class.focused]="focused()">
    <span class="mi s22 c-primary">search</span>
    <input #box type="search" [value]="value()" [placeholder]="placeholder()" (input)="value.set($any($event.target).value)" enterkeyhint="search"
      (focus)="focused.set(true)" (blur)="focused.set(false)" [attr.aria-label]="placeholder()" autocapitalize="none" autocomplete="off" spellcheck="false" />
    @if (value()) { <button type="button" class="icon-btn s36" (mousedown)="$event.preventDefault()" (click)="clear()" aria-label="Clear"><span class="mi s20">close</span></button> }
  </label>`,
  styles: [':host{display:block;min-width:0;width:100%}'],
})
export class SearchBox implements AfterViewInit {
  value = model('');
  placeholder = input('Search');
  autofocus = input(false);
  focused = signal(false);
  @ViewChild('box') box?: ElementRef<HTMLInputElement>;
  ngAfterViewInit() { if (this.autofocus()) setTimeout(() => this.box?.nativeElement.focus(), 60); }
  clear() { this.value.set(''); if (this.box) { this.box.nativeElement.value = ''; this.box.nativeElement.focus(); } }
}

/**
 * Outlined text field with a floating label (Material 3), like the app's MicTextField. Multi-line boxes grow with
 * the text and get a microphone; titles, names and search boxes don't.
 */
@Component({
  selector: 'sc-field', standalone: true, imports: [AutosizeDirective, MicButton],
  template: `
  <div class="of" [class.r12]="rounded()" [class.filledbg]="rounded()" [class.has-label]="!!label()" [class.floated]="floated()" [class.multi]="multi()" [class.with-lead]="!!lead()">
    @if (lead()) { <span class="lead"><span class="mi mo">{{lead()}}</span></span> }
    <div class="in-wrap">
      @if (multi()) {
        <textarea #box [autosize]="minLines()" [value]="value()" [placeholder]="placeholder() || ''" (input)="onInput($event)" (focus)="focused.set(true)" (blur)="focused.set(false)"
          [attr.inputmode]="inputMode()" [attr.autocapitalize]="caps()" [attr.aria-label]="label() || placeholder()"></textarea>
      } @else {
        <input #box [type]="type()" [value]="value()" [placeholder]="placeholder() || ''" (input)="onInput($event)" (focus)="focused.set(true)" (blur)="focused.set(false)"
          [attr.inputmode]="inputMode()" [attr.autocapitalize]="caps()" [attr.aria-label]="label() || placeholder()" (keydown.enter)="enter.emit()" />
      }
    </div>
    @if (multi() && mic()) { <span class="trail"><sc-mic (heard)="insert($event)" /></span> }
    @if (!multi() && value() && clearable()) { <span class="trail"><button class="icon-btn s40" (click)="set('')" aria-label="Clear"><span class="mi s20">close</span></button></span> }
    <fieldset aria-hidden="true"><legend><span>{{label()}}</span></legend></fieldset>
    @if (label()) { <label>{{label()}}</label> }
  </div>`,
  styles: [':host{display:block;min-width:0;width:100%}'],
})
export class Field {
  label = input<string>('');
  value = model<string>('');
  placeholder = input<string>('');
  multi = input(false);
  minLines = input(1);
  mic = input(true);
  lead = input<string>('');
  rounded = input(false);
  clearable = input(false);
  type = input('text');
  inputMode = input<string | null>(null);
  caps = input<string>('sentences');
  enter = output<void>();
  focused = signal(false);
  floated = computed(() => this.focused() || !!this.value() || (!!this.placeholder() && !this.label()));
  @ViewChild('box') box?: ElementRef<HTMLInputElement | HTMLTextAreaElement>;

  onInput(e: Event) { this.value.set((e.target as HTMLInputElement).value); }
  set(v: string) { this.value.set(v); if (this.box) { this.box.nativeElement.value = v; this.box.nativeElement.dispatchEvent(new Event('input')); } }
  focus() { this.box?.nativeElement.focus(); }
  insert(heard: string) {
    const el = this.box?.nativeElement;
    const v = this.value();
    const r = insertSpoken(v, el?.selectionStart ?? v.length, el?.selectionEnd ?? v.length, heard, !this.multi());
    this.set(r.text);
    if (el) setTimeout(() => { el.focus(); el.setSelectionRange(r.cursor, r.cursor); }, 0);
  }
}

/** A light, filled input: a small label above a soft rounded box (Overview and character pages). */
@Component({
  selector: 'sc-soft-field', standalone: true, imports: [AutosizeDirective, MicButton],
  template: `
  <div class="soft-field">
    <div class="lbl">{{label()}}</div>
    <div class="soft-box" [class.multi]="minLines() > 1">
      @if (minLines() > 1) {
        <textarea #box [autosize]="minLines()" [value]="value()" [placeholder]="placeholder()" (input)="value.set($any($event.target).value)" [attr.aria-label]="label()"></textarea>
        <sc-mic (heard)="insert($event)" />
      } @else {
        <input #box [value]="value()" [placeholder]="placeholder()" (input)="onInput($event)" [attr.inputmode]="numeric() ? 'numeric' : null"
          [attr.autocapitalize]="caps()" [attr.aria-label]="label()" />
      }
    </div>
  </div>`,
  styles: [':host{display:block;min-width:0;flex:1 1 0}'],
})
export class SoftField {
  label = input('');
  value = model('');
  placeholder = input('');
  minLines = input(1);
  numeric = input(false);
  caps = input('sentences');
  @ViewChild('box') box?: ElementRef<HTMLInputElement | HTMLTextAreaElement>;
  onInput(e: Event) {
    const el = e.target as HTMLInputElement;
    if (this.numeric()) { const d = el.value.replace(/\D/g, '').slice(0, 4); if (d !== el.value) el.value = d; this.value.set(d); }
    else this.value.set(el.value);
  }
  insert(heard: string) {
    const el = this.box?.nativeElement; const v = this.value();
    const r = insertSpoken(v, el?.selectionStart ?? v.length, el?.selectionEnd ?? v.length, heard, false);
    this.value.set(r.text);
    if (el) { el.value = r.text; el.dispatchEvent(new Event('input')); setTimeout(() => { el.focus(); el.setSelectionRange(r.cursor, r.cursor); }, 0); }
  }
}

// ---------------------------------------------------------------------------------------------
// Menus and pickers
// ---------------------------------------------------------------------------------------------

/** A dropdown menu that opens next to the element that was tapped. */
@Component({
  selector: 'sc-menu', standalone: true,
  template: `@if (open()) {
    <div class="menu-catcher" (click)="close()" (contextmenu)="$event.preventDefault(); close()"></div>
    <div class="menu" [style.top.px]="top()" [style.left.px]="left()" [style.min-width.px]="minWidth()" (click)="close()" role="menu"><ng-content /></div>
  }`,
})
export class Menu {
  open = signal(false);
  top = signal(0); left = signal(0); minWidth = signal(112);
  matchWidth = input(false);
  toggle(e: Event) {
    if (this.open()) { this.close(); return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const w = 220, h = 360;
    this.minWidth.set(this.matchWidth() ? r.width : 112);
    let left = this.matchWidth() ? r.left : r.right - w; left = Math.max(8, Math.min(left, window.innerWidth - Math.max(w, this.minWidth()) - 8));
    let top = r.bottom + 2; if (top + h > window.innerHeight) top = Math.max(8, Math.min(r.top - 2 - h, window.innerHeight - h - 8));
    if (top < 8) top = 8;
    this.left.set(this.matchWidth() ? Math.max(8, r.left) : left); this.top.set(top);
    this.open.set(true);
  }
  close() { this.open.set(false); }
}

/** A dropdown for picking one value (outlined box with a small label). */
@Component({
  selector: 'sc-picker', standalone: true, imports: [Menu],
  template: `
  <button type="button" class="picker" (click)="m.toggle($event)">
    <span class="col grow"><span class="label-small c-variant">{{label()}}</span><span class="body-large ellipsis">{{labelOf()(selected())}}</span></span>
    <span class="mi">arrow_drop_down</span>
  </button>
  <sc-menu #m [matchWidth]="true">
    @for (o of options(); track $index) { <button class="menu-item" (click)="selected.set(o); changed.emit(o)">{{labelOf()(o)}}</button> }
  </sc-menu>`,
  styles: [':host{display:block;min-width:0}'],
})
export class Picker<T = any> {
  label = input('');
  options = input<T[]>([]);
  selected = model<T>(null as any);
  labelOf = input<(o: T) => string>((o: any) => String(o));
  changed = output<T>();
}

/** A filled dropdown that matches the soft fields. */
@Component({
  selector: 'sc-soft-picker', standalone: true, imports: [Menu],
  template: `
  <div class="soft-field">
    <div class="lbl">{{label()}}</div>
    <button type="button" class="soft-picker" (click)="m.toggle($event)">
      <span class="body-large ellipsis grow">{{selected()}}</span><span class="mi c-variant">keyboard_arrow_down</span>
    </button>
    <sc-menu #m [matchWidth]="true">
      @for (o of options(); track o) { <button class="menu-item" (click)="selected.set(o); changed.emit(o)">{{o}}</button> }
    </sc-menu>
  </div>`,
  styles: [':host{display:block;min-width:0;flex:1 1 0}'],
})
export class SoftPicker {
  label = input('');
  options = input<string[]>([]);
  selected = model('');
  changed = output<string>();
}

/** A row of equal choices where the chosen one is filled with the accent colour (no tick marks). */
@Component({
  selector: 'sc-choice-row', standalone: true,
  template: `<div class="choice" role="radiogroup">
    @for (o of options(); track $index) {
      <button type="button" role="radio" [attr.aria-checked]="o === selected()" [class.sel]="o === selected()" (click)="selected.set(o); changed.emit(o)">
        <span class="ellipsis">{{labelOf()(o)}}</span></button>
    }</div>`,
  styles: [`.choice{display:flex;gap:4px;padding:4px;border-radius:999px;background:var(--surface-container-high);width:100%}
    button{flex:1 1 0;min-width:0;min-height:44px;border:none;border-radius:999px;background:transparent;color:var(--on-surface);font-size:.875rem;font-weight:500;cursor:pointer;padding:0 6px;transition:background-color .2s}
    button.sel{background:var(--primary);color:var(--on-primary)}`],
})
export class ChoiceRow<T = any> {
  options = input<T[]>([]);
  selected = model<T>(null as any);
  labelOf = input<(o: T) => string>((o: any) => String(o));
  changed = output<T>();
}

/** Horizontally scrolling filter chips. null means "All". */
@Component({
  selector: 'sc-filter-chips', standalone: true,
  template: `<div class="chip-row">
    <button class="chip" [class.selected]="selected() == null" (click)="select(null)">{{allLabel()}}</button>
    @for (o of options(); track $index) { <button class="chip" [class.selected]="selected() === o" (click)="select(selected() === o ? null : o)">{{labelOf()(o)}}</button> }
  </div>`,
})
export class FilterChips<T = any> {
  options = input<T[]>([]);
  selected = model<T | null>(null);
  labelOf = input<(o: T) => string>((o: any) => String(o));
  allLabel = input('All');
  select(v: T | null) { this.selected.set(v); }
}

// ---------------------------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------------------------

export function statusColor(s: ProjectStatus): string {
  switch (s) {
    case 'NEW_IDEA': return 'var(--teal)';
    case 'PRE_PRODUCTION': return '#8B6FD6';
    case 'COMPLETED': return '#2E9E57';
    case 'ARCHIVED': return 'var(--muted)';
    default: return 'var(--primary)';
  }
}

@Component({
  selector: 'sc-status-chip', standalone: true,
  template: `<span class="status-chip" [style.color]="color()" [style.background]="'color-mix(in srgb, ' + color() + ' 14%, transparent)'">{{label()}}</span>`,
  styles: [':host{display:flex;min-width:0}'],
})
export class StatusChip {
  status = input<ProjectStatus>('NEW_IDEA');
  color = computed(() => statusColor(this.status()));
  label = computed(() => ProjectStatus[this.status()]);
}

@Component({
  selector: 'sc-empty', standalone: true,
  template: `<div class="empty">
    <div class="bubble"><span class="mi mo s34">{{icon()}}</span></div>
    <div class="title-large c-surface" style="margin-top:16px">{{title()}}</div>
    <div class="body-medium c-variant" style="margin-top:6px">{{message()}}</div>
    <div style="margin-top:20px" class="row gap-8"><ng-content /></div>
  </div>`,
})
export class EmptyState { icon = input('movie'); title = input(''); message = input(''); }

/** A stored picture (shown when loaded), or [fallback] content. */
@Component({
  selector: 'sc-img', standalone: true,
  template: `@if (url()) { <img class="img-fill" [src]="url()" [style.object-fit]="fit()" alt="" draggable="false" /> } @else { <ng-content /> }`,
  styles: [':host{display:block;overflow:hidden}'],
})
export class LocalImage {
  path = input<string | null | undefined>(null);
  fit = input('cover');
  url = signal<string | null>(null);
  private images = inject(ImageStore);
  constructor() {
    effect(() => {
      const p = this.path();
      this.url.set(null);
      if (p) this.images.url(p).then(u => { if (this.path() === p) this.url.set(u); });
    });
  }
}

const POSTER_HUES = [['#16956C', '#0A3B2C'], ['#1F7F8F', '#0D2E36'], ['#4256B0', '#1A2350'], ['#8A4A7C', '#341A30'], ['#B07A32', '#40260F']];

/** A movie poster, or the gradient placeholder with initials. */
@Component({
  selector: 'sc-poster', standalone: true, imports: [LocalImage],
  template: `<sc-img [path]="path()" class="fill">
      <div class="ph" [style.background]="bg()">
        @if (ini()) { <span [style.font-size.px]="small() ? 22 : 26" style="font-weight:500;color:rgba(255,255,255,.92)">{{ini()}}</span> }
        @else { <span class="mi" style="color:#fff">movie</span> }
      </div>
    </sc-img>`,
  styles: [':host{display:block;overflow:hidden} .ph{width:100%;height:100%;display:flex;align-items:center;justify-content:center}'],
})
export class Poster {
  path = input<string | null>(null);
  title = input('');
  small = input(false);
  ini = computed(() => initials(this.title()));
  bg = computed(() => {
    const h = javaHash(this.title()); const pair = POSTER_HUES[((h % 5) + 5) % 5];
    return `linear-gradient(135deg, ${pair[0]}, ${pair[1]})`;
  });
}

/** Round profile picture, or initials on the accent colour. */
@Component({
  selector: 'sc-avatar', standalone: true, imports: [LocalImage],
  template: `<div class="av" [style.width.px]="size()" [style.height.px]="size()">
    <sc-img [path]="profile().photoPath" class="fill">
      @if (ini()) { <span class="title-medium" style="color:var(--on-primary-container)">{{ini()}}</span> } @else { <span class="mi" style="color:var(--on-primary-container)">person</span> }
    </sc-img></div>`,
  styles: [`:host{display:inline-flex;flex:none} .av{border-radius:50%;overflow:hidden;background:var(--primary-container);display:flex}
    sc-img{display:flex;align-items:center;justify-content:center}`],
})
export class ProfileAvatar {
  profile = input<UserProfile>({ name: '', mobile: '', email: '', photoPath: null });
  size = input(46);
  ini = computed(() => initials(this.profile().name));
}

@Component({
  selector: 'sc-save-indicator', standalone: true,
  template: `<span class="row gap-4" [style.opacity]="status() === 'SAVED' ? .75 : 1" [style.color]="color()">
    <span class="mi s14">{{icon()}}</span><span class="label-small">{{text()}}</span></span>`,
})
export class SaveIndicator {
  status = input<SaveStatus>('SAVED');
  lastSaved = input(0);
  private tick = signal(0);
  constructor() { const t = setInterval(() => this.tick.update(x => x + 1), 30000); inject(ElementRef); queueMicrotask(() => {}); this.timer = t; }
  private timer: any;
  ngOnDestroy() { clearInterval(this.timer); }
  icon = computed(() => (this.status() === 'SAVED' ? 'check_circle' : this.status() === 'ERROR' ? 'error' : 'sync'));
  color = computed(() => (this.status() === 'SAVED' ? 'var(--on-surface-variant)' : this.status() === 'ERROR' ? 'var(--error)' : 'var(--primary)'));
  text = computed(() => {
    this.tick();
    switch (this.status()) {
      case 'SAVED': return this.lastSaved() > 0 ? `Saved ${Dates.relative(this.lastSaved())}` : 'Saved';
      case 'ERROR': return 'Not saved — retrying';
      default: return 'Saving…';
    }
  });
}

/** Under Telugu text: "Convert to English letters" (బాగున్నారా → bagunnara), then "Back to Telugu". */
@Component({
  selector: 'sc-english-letters', standalone: true,
  template: `@if (telugu() || canGoBack()) {
    <button class="btn outlined small" (click)="toggle()"><span class="mi mo s18">translate</span>{{telugu() ? 'Convert to English letters' : 'Back to Telugu'}}</button>
  }`,
})
export class EnglishLettersButton {
  text = input('');
  changed = output<string>();
  private original = signal<string | null>(null);
  telugu = computed(() => Transliterate.hasTelugu(this.text()));
  canGoBack = computed(() => this.original() != null && !this.telugu() && !!this.text().trim());
  toggle() {
    if (this.telugu()) { this.original.set(this.text()); this.changed.emit(Transliterate.teluguToEnglish(this.text())); }
    else { const o = this.original(); if (o != null) this.changed.emit(o); this.original.set(null); }
  }
}

// ---------------------------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------------------------

/** A Material 3 dialog: title, scrolling body and actions on the right. */
@Component({
  selector: 'sc-dialog', standalone: true,
  template: `<div class="scrim" (click)="dismiss.emit()" (keydown.escape)="dismiss.emit()">
    <div class="dialog" [class.narrow]="narrow()" (click)="$event.stopPropagation()" role="dialog" aria-modal="true" [style.max-width.px]="maxWidth()">
      @if (title()) { <div class="d-title">{{title()}}</div> }
      <div class="d-body"><ng-content /></div>
      <div class="d-actions"><ng-content select="[actions]" /></div>
    </div></div>`,
})
export class Dialog {
  title = input('');
  narrow = input(false);
  maxWidth = input<number | null>(null);
  dismiss = output<void>();
  @HostListener('document:keydown.escape') esc() { this.dismiss.emit(); }
}

@Component({
  selector: 'sc-confirm', standalone: true, imports: [Dialog],
  template: `<sc-dialog [title]="title()" [narrow]="true" (dismiss)="dismiss.emit()">
    <div class="pre">{{text()}}</div>
    <div actions>
      <button class="btn text" (click)="dismiss.emit()">Cancel</button>
      <button class="btn text bold" [class.danger]="destructive()" (click)="confirm.emit(); dismiss.emit()">{{confirmLabel()}}</button>
    </div></sc-dialog>`,
})
export class ConfirmDialog {
  title = input(''); text = input(''); confirmLabel = input('OK'); destructive = input(false);
  confirm = output<void>(); dismiss = output<void>();
}

@Component({
  selector: 'sc-text-input-dialog', standalone: true, imports: [Dialog, Field],
  template: `<sc-dialog [title]="title()" (dismiss)="dismiss.emit()">
    <sc-field [label]="label()" [(value)]="value" [multi]="!singleLine()" [minLines]="singleLine() ? 1 : 3" (enter)="ok()" />
    <div actions>
      <button class="btn text" (click)="dismiss.emit()">Cancel</button>
      <button class="btn text" [disabled]="!value().trim()" (click)="ok()">{{confirmLabel()}}</button>
    </div></sc-dialog>`,
})
export class TextInputDialog {
  title = input(''); label = input(''); initial = input(''); confirmLabel = input('Save'); singleLine = input(true);
  value = signal('');
  confirm = output<string>(); dismiss = output<void>();
  ngOnInit() { this.value.set(this.initial()); }
  ok() { if (!this.value().trim()) return; this.confirm.emit(this.value().trim()); this.dismiss.emit(); }
}

// ---------------------------------------------------------------------------------------------
// Snackbar with Undo
// ---------------------------------------------------------------------------------------------

export interface SnackMessage { id: number; text: string; action?: string; onAction?: () => void; }

/** Shows a snackbar with an Undo action (one at a time, like the app). */
@Injectable({ providedIn: 'root' })
export class UndoHost {
  readonly current = signal<SnackMessage | null>(null);
  private n = 0; private timer: any;
  show(text: string, onUndo: () => void | Promise<void>) { this.post({ id: ++this.n, text, action: 'Undo', onAction: () => { onUndo(); } }); }
  message(text: string) { this.post({ id: ++this.n, text }); }
  private post(m: SnackMessage) {
    this.current.set(m); clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.current()?.id === m.id) this.current.set(null); }, m.action ? 10000 : 4000);
  }
  act() { const m = this.current(); this.current.set(null); m?.onAction?.(); }
  dismiss() { this.current.set(null); }
}

@Component({
  selector: 'sc-snackbar', standalone: true,
  template: `@if (host.current(); as m) {
    <div class="snackbar-host"><div class="snackbar" role="status">
      <span class="grow">{{m.text}}</span>
      @if (m.action) { <button class="btn text" (click)="host.act()">{{m.action}}</button> }
      <button class="icon-btn s40" aria-label="Dismiss" (click)="host.dismiss()"><span class="mi s20">close</span></button>
    </div></div>
  }`,
})
export class Snackbar { host = inject(UndoHost); }

// ---------------------------------------------------------------------------------------------
// Pictures: picker box and full-screen viewer
// ---------------------------------------------------------------------------------------------

/** Zoom arithmetic for the picture viewer (same as the app's ZoomMath). */
export const ZoomMath = {
  fitted(iw: number, ih: number, bw: number, bh: number): [number, number] {
    if (iw <= 0 || ih <= 0 || bw <= 0 || bh <= 0) return [bw, bh];
    const k = Math.min(bw / iw, bh / ih); return [iw * k, ih * k];
  },
  clamp(x: number, y: number, s: number, fw: number, fh: number, bw: number, bh: number): [number, number] {
    const mx = Math.max(0, (fw * s - bw) / 2), my = Math.max(0, (fh * s - bh) / 2);
    return [Math.min(mx, Math.max(-mx, x)), Math.min(my, Math.max(-my, y))];
  },
  zoomAbout(x: number, y: number, old: number, nw: number, fx: number, fy: number): [number, number] {
    return [fx - (fx - x) * nw / old, fy - (fy - y) * nw / old];
  },
};

/**
 * Full-screen picture viewer: pinch or double-tap to zoom (up to 5×), drag to look around, drag down to close.
 * Below it: "Remove" and "Change image".
 */
@Component({
  selector: 'sc-image-viewer', standalone: true,
  template: `<div class="viewer" [style.background]="'rgba(0,0,0,' + (1 - 0.55 * pull()) + ')'">
    <div class="row top-bar" [style.opacity]="1 - pull()">
      <span class="label-medium grow" style="color:rgba(255,255,255,.7);padding-left:8px">Pinch to zoom · drag down to close</span>
      <button class="close" aria-label="Close" (click)="dismiss.emit()"><span class="mi s20">close</span></button>
    </div>
    <div #box class="pic" (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up($event)" (pointercancel)="up($event)"
      (wheel)="wheel($event)" (dblclick)="dbl($event)">
      @if (url()) { <img #img [src]="url()" alt="" draggable="false" (load)="loaded()" [style.transform]="transform()" /> }
    </div>
    <div class="row actions" [style.opacity]="1 - pull()">
      @if (removable()) { <button class="btn outlined white" (click)="remove.emit()"><span class="mi mo s18">delete</span>Remove</button> }
      <button class="btn filled" (click)="change.emit()"><span class="mi mo s18">add_photo_alternate</span>Change image</button>
    </div>
  </div>`,
  styles: [`.viewer{position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;padding:var(--safe-top) 0 var(--safe-bottom) 0;animation:fade .15s}
    .top-bar{padding:8px 12px} .close{width:40px;height:40px;border-radius:50%;border:none;background:rgba(255,255,255,.16);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}
    .pic{flex:1 1 0;min-height:0;overflow:hidden;display:flex;align-items:center;justify-content:center;touch-action:none;user-select:none}
    .pic img{max-width:100%;max-height:100%;object-fit:contain;transform-origin:center center;will-change:transform}
    .actions{justify-content:center;gap:12px;padding:14px 0} .btn.white{color:#fff;border-color:rgba(255,255,255,.45)}`],
})
export class ImageViewer implements OnDestroy {
  path = input<string>('');
  removable = input(true);
  dismiss = output<void>(); change = output<void>(); remove = output<void>();
  url = signal<string | null>(null);
  scale = signal(1); ox = signal(0); oy = signal(0); dragY = signal(0);
  pull = computed(() => Math.min(1, Math.max(0, this.dragY() / 140)));
  transform = computed(() => {
    const shrink = 1 - 0.15 * this.pull();
    return `translate(${this.ox()}px, ${this.oy() + this.dragY()}px) scale(${this.scale() * shrink})`;
  });
  @ViewChild('box') box!: ElementRef<HTMLDivElement>;
  @ViewChild('img') img?: ElementRef<HTMLImageElement>;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; s: number; cx: number; cy: number; ox: number; oy: number } | null = null;
  private pulling = false; private zooming = false; private last: { x: number; y: number } | null = null;
  private images = inject(ImageStore);
  private zone = inject(NgZone);

  constructor() { effect(() => { const p = this.path(); if (p) this.images.url(p).then(u => this.url.set(u)); }); history.pushState({ viewer: true }, ''); window.addEventListener('popstate', this.onBack); }
  private onBack = () => this.dismiss.emit();
  ngOnDestroy() { window.removeEventListener('popstate', this.onBack); if (history.state?.viewer) history.back(); }
  @HostListener('document:keydown.escape') esc() { this.dismiss.emit(); }
  loaded() { this.set(1, 0, 0); }

  private boxSize() { const r = this.box.nativeElement.getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left, t: r.top }; }
  private set(s: number, x: number, y: number) {
    if ([s, x, y].some(Number.isNaN)) return;
    const b = this.boxSize(); const im = this.img?.nativeElement;
    // The picture is drawn "fit" inside the box; its natural size gives the fitted size.
    const [fw, fh] = ZoomMath.fitted(im?.naturalWidth ?? 0, im?.naturalHeight ?? 0, b.w, b.h);
    const [cx, cy] = ZoomMath.clamp(x, y, s, fw, fh, b.w, b.h);
    this.scale.set(s); this.ox.set(s <= 1 ? 0 : cx); this.oy.set(s <= 1 ? 0 : cy);
  }
  dbl(e: MouseEvent) {
    if (this.scale() > 1.05) { this.set(1, 0, 0); return; }
    const b = this.boxSize();
    const [x, y] = ZoomMath.zoomAbout(0, 0, 1, 2.5, e.clientX - b.l - b.w / 2, e.clientY - b.t - b.h / 2);
    this.set(2.5, x, y);
  }
  wheel(e: WheelEvent) {
    e.preventDefault();
    const b = this.boxSize(); const s = Math.min(5, Math.max(1, this.scale() * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const [x, y] = ZoomMath.zoomAbout(this.ox(), this.oy(), this.scale(), s, e.clientX - b.l - b.w / 2, e.clientY - b.t - b.h / 2);
    this.set(s, x, y);
  }
  private lastTap = 0;
  down(e: PointerEvent) {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) {
      this.pulling = false; this.zooming = false; this.last = { x: e.clientX, y: e.clientY };
      if (e.pointerType === 'touch') { const t = Date.now(); if (t - this.lastTap < 300) this.dbl(e as any); this.lastTap = t; }
    }
    if (this.pointers.size === 2) this.startPinch();
  }
  private startPinch() {
    const [a, b] = [...this.pointers.values()];
    const bx = this.boxSize();
    if (this.pulling) { this.pulling = false; this.dragY.set(0); }
    this.zooming = true;
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: this.scale(), cx: (a.x + b.x) / 2 - bx.l - bx.w / 2, cy: (a.y + b.y) / 2 - bx.t - bx.h / 2, ox: this.ox(), oy: this.oy() };
  }
  move(e: PointerEvent) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size >= 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const bx = this.boxSize();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (!d || !this.pinch.d) return;
      const s = Math.min(5, Math.max(1, this.pinch.s * d / this.pinch.d));
      const cx = (a.x + b.x) / 2 - bx.l - bx.w / 2, cy = (a.y + b.y) / 2 - bx.t - bx.h / 2;
      const [x, y] = ZoomMath.zoomAbout(this.pinch.ox, this.pinch.oy, this.pinch.s, s, this.pinch.cx, this.pinch.cy);
      this.set(s, x + (cx - this.pinch.cx), y + (cy - this.pinch.cy));
      return;
    }
    const last = this.last; if (!last) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    this.last = { x: e.clientX, y: e.clientY };
    if (this.scale() > 1 && !this.pulling) { this.set(this.scale(), this.ox() + dx, this.oy() + dy); return; }
    if (!this.zooming && (this.pulling || (dy > 0 && Math.abs(dy) > Math.abs(dx)))) { this.pulling = true; this.dragY.set(Math.max(0, this.dragY() + dy)); }
  }
  up(e: PointerEvent) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 1) { const p = [...this.pointers.values()][0]; this.last = { x: p.x, y: p.y }; }
    if (this.pointers.size === 0) {
      if (this.pulling) { if (this.dragY() > 140) this.dismiss.emit(); else this.animateBack(); }
      this.pulling = false; this.zooming = false; this.last = null;
    }
  }
  private animateBack() {
    const start = this.dragY(); const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 200); this.dragY.set(start * (1 - k) * (1 - k)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
}

/** Image box with pick/remove. No picture: opens the picker. Picture set: shows it big, with "Change image". */
@Component({
  selector: 'sc-image-picker', standalone: true, imports: [LocalImage, ImageViewer],
  template: `<div class="picker-box" [style.width]="w()" [style.height]="h()" [style.border-radius]="radius()" (click)="tap()" role="button" [attr.aria-label]="label()">
      @if (path()) {
        <sc-img [path]="path()" class="fill" />
        <button class="rm" aria-label="Remove image" (click)="$event.stopPropagation(); removed.emit()"><span class="mi mo s16">delete</span></button>
      } @else {
        <div class="col center" style="text-align:center;padding:6px"><span class="mi mo c-primary">add_photo_alternate</span>
          <span class="label-medium c-variant" style="margin-top:4px">{{label()}}</span></div>
      }
    </div>
    @if (preview() && path()) { <sc-image-viewer [path]="path()!" (dismiss)="preview.set(false)" (change)="preview.set(false); pick()" (remove)="preview.set(false); removed.emit()" /> }`,
  styles: [':host{display:block;flex:none}'],
})
export class ImagePickerBox {
  path = input<string | null>(null);
  label = input('Add image');
  w = input('104px'); h = input('150px'); radius = input('var(--r-md)');
  picked = output<string>(); removed = output<void>();
  preview = signal(false);
  private images = inject(ImageStore);
  tap() { if (this.path()) this.preview.set(true); else this.pick(); }
  async pick() {
    const f = await pickImage(); if (!f) return;
    const p = await this.images.importFile(f); if (p) this.picked.emit(p);
  }
}

/** Reusable: a "pick picture" action (returns the stored path). */
export async function pickAndStore(images: ImageStore): Promise<string | null> {
  const f = await pickImage(); return f ? images.importFile(f) : null;
}

// ---------------------------------------------------------------------------------------------
// Swipeable pager (main sections, workspace tabs, library tabs)
// ---------------------------------------------------------------------------------------------

/**
 * A swipeable pager kept in step with a tab or bottom-bar selection: tapping a tab slides to its page, and a swipe
 * reports the page it settles on. Only the current page and its neighbours are kept ready.
 */
@Component({
  selector: 'sc-pager', standalone: true, imports: [NgTemplateOutlet],
  template: `<div #pager class="pager" (scroll)="onScroll()">
    @for (i of pages(); track i) {
      <div class="page">@if (near(i)) { <ng-container [ngTemplateOutlet]="tpl()!" [ngTemplateOutletContext]="{ $implicit: i }" /> }</div>
    }</div>`,
  styles: [':host{display:block;width:100%;height:100%;min-height:0}'],
})
export class Pager implements AfterViewInit {
  count = input(1);
  index = model(0);
  tpl = contentChild(TemplateRef);
  pages = computed(() => Array.from({ length: this.count() }, (_, i) => i));
  private shown = signal(0);
  private everShown = new Set<number>();
  @ViewChild('pager') pager!: ElementRef<HTMLDivElement>;
  private programmatic = false;
  private settleTimer: any;

  constructor() {
    effect(() => {
      const i = this.index();
      if (!this.pager) return;
      const el = this.pager.nativeElement;
      const cur = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
      if (cur !== i) {
        this.programmatic = true; this.shown.set(i);
        el.scrollTo({ left: i * el.clientWidth, behavior: Math.abs(cur - i) > 1 ? 'instant' as ScrollBehavior : 'smooth' });
        clearTimeout(this.settleTimer); this.settleTimer = setTimeout(() => (this.programmatic = false), 450);
      }
    });
  }
  ngAfterViewInit() {
    const el = this.pager.nativeElement;
    el.scrollLeft = this.index() * el.clientWidth;
    this.shown.set(this.index());
    new ResizeObserver(() => { el.scrollLeft = this.index() * el.clientWidth; }).observe(el);
  }
  near(i: number) {
    const n = Math.abs(i - this.shown()) <= 1;
    if (n) this.everShown.add(i);
    return n || (this.everShown.has(i) && Math.abs(i - this.shown()) <= 2);
  }
  onScroll() {
    const el = this.pager.nativeElement;
    const pos = el.scrollLeft / Math.max(1, el.clientWidth);
    const target = Math.round(pos);
    this.shown.set(target);
    if (this.programmatic) return;
    // The selected tab moves together with the swipe.
    if (target !== this.index()) this.index.set(target);
  }
}

/** Keeps a list item draggable by its handle (long-press on touch, drag on mouse) to reorder. */
export class Reorder {
  dragging = signal<number | null>(null);
  offset = signal(0);
  private startY = 0; private timer: any; private items: HTMLElement[] = [];
  constructor(private onMove: (from: number, to: number) => void, private onEnd: () => void) {}
  start(e: PointerEvent, index: number, list: HTMLElement) {
    const begin = () => {
      this.items = Array.from(list.querySelectorAll('[data-reorder]')) as HTMLElement[];
      this.dragging.set(index); this.offset.set(0); this.startY = e.clientY;
      navigator.vibrate?.(10);
    };
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture?.(e.pointerId);
    if (e.pointerType === 'mouse') begin(); else this.timer = setTimeout(begin, 350);
    const move = (m: PointerEvent) => {
      if (this.dragging() == null) { if (Math.abs(m.clientY - e.clientY) > 8) clearTimeout(this.timer); return; }
      m.preventDefault();
      this.offset.set(m.clientY - this.startY);
      const cur = this.dragging()!;
      const el = this.items[cur]; if (!el) return;
      const r = el.getBoundingClientRect(); const mid = r.top + r.height / 2 + 0; // already translated
      for (let j = 0; j < this.items.length; j++) {
        if (j === cur) continue;
        const o = this.items[j].getBoundingClientRect();
        if (mid > o.top && mid < o.bottom) {
          this.onMove(cur, j);
          const shift = j > cur ? o.height + 10 : -(o.height + 10);
          this.startY += shift; this.offset.set(m.clientY - this.startY);
          [this.items[cur], this.items[j]] = [this.items[j], this.items[cur]];
          this.dragging.set(j);
          break;
        }
      }
    };
    const up = () => {
      clearTimeout(this.timer);
      target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up);
      if (this.dragging() != null) this.onEnd();
      this.dragging.set(null); this.offset.set(0);
    };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
  }
}
