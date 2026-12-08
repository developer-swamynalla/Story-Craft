import {
  AfterViewInit, Component, computed, Directive, effect, ElementRef, HostListener, inject, Injectable, input, model, OnDestroy, output, signal, TemplateRef,
  ViewChild, contentChild, NgZone, WritableSignal,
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
  /** The window height without the keyboard, so layouts never switch (tablet ↔ phone) when the keyboard opens. */
  readonly height = signal(window.innerHeight);
  readonly wide = computed(() => this.width() >= 600);
  /** Tablet layouts (two-column Home, even Story grid, side list in the workspace): both sides at least 600px. */
  readonly tablet = computed(() => Math.min(this.width(), this.height()) >= 600);
  /** True while the on-screen keyboard is up (the bottom bar hides, like the app). */
  readonly keyboard = signal(false);
  /** Height of the Android keyboard in CSS px (0 on the web, where the browser resizes the page itself). */
  readonly keyboardHeight = signal(0);
  constructor() {
    const vv = window.visualViewport;
    // In the Android app the keyboard height comes from the app (the page itself is not resized, so it never jumps).
    let nativeKb: boolean | null = null;
    const update = () => {
      const w = window.innerWidth, h = window.innerHeight;
      // While typing, a shorter window is the keyboard, not a new screen size: keep the old height.
      const typing = isText(document.activeElement);
      if (w !== this.width()) { this.width.set(w); this.height.set(h); }
      else if (!typing || h > this.height()) this.height.set(h);
      if (nativeKb == null && vv) this.keyboard.set(window.innerHeight - vv.height > 150 || (typing && h < this.height() - 150));
    };
    window.addEventListener('resize', update, { passive: true });
    vv?.addEventListener('resize', update, { passive: true });
    window.addEventListener('nativekeyboard', (e: any) => {
      const d = e.detail; const up = typeof d === 'object' && d ? !!d.up : !!d; const px = typeof d === 'object' && d ? Number(d.height) || 0 : 0;
      nativeKb = up; this.keyboard.set(up); this.keyboardHeight.set(up ? px : 0);
      // One gentle scroll, only if the box is hidden behind the keyboard once the page has settled.
      if (up) requestAnimationFrame(() => requestAnimationFrame(revealFocused));
    });
    // Hide the bottom bar as soon as a text box is tapped, so the screen changes once rather than twice.
    document.addEventListener('focusin', e => {
      if (!isText(e.target as Element)) return;
      if (nativeKb != null) this.keyboard.set(true);
      // Moving to another box while the keyboard is already open: bring it out from under the keyboard or a bottom bar.
      if (nativeKb || (nativeKb == null && this.keyboard())) setTimeout(revealFocused, 80);
    });
    document.addEventListener('focusout', () => setTimeout(() => { if (nativeKb === false && !isText(document.activeElement)) this.keyboard.set(false); }, 200));
  }
}

function isText(el: Element | null): boolean {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'file', 'range', 'color', 'submit'].includes(el.type))
    || !!(el as HTMLElement | null)?.isContentEditable;
}

/** The bottom of the visible area: above the Android keyboard, or the browser's visual viewport. */
function visibleBottom(): number {
  const kb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kb')) || 0;
  return Math.min(window.visualViewport?.height ?? window.innerHeight, window.innerHeight - kb);
}

/** Scrolls the focused text box into view when it sits under the keyboard (or off the top). Never moves anything when it is visible. */
export function revealFocused() {
  const el = document.activeElement as HTMLElement | null;
  if (!el || !isText(el)) return;
  const scroller = scrollParent(el);
  // The visible area is the scrolling part of the screen above the keyboard: a top bar, or a bottom bar such as
  // New movie's Cancel / Create (which sits just above the keyboard), must not cover the box.
  const box = scroller?.getBoundingClientRect();
  const bottom = Math.min(visibleBottom(), box?.bottom ?? Infinity);
  const top = Math.max(56, box?.top ?? 0);
  const r = el.getBoundingClientRect();
  // For a tall box, the caret's line is what matters: approximate it with the box's last visible line.
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 24;
  const caretBottom = r.height > (bottom - top) * 0.5 ? Math.min(r.bottom, r.top + caretOffset(el, lh) + lh) : r.bottom;
  if (caretBottom <= bottom - 12 && r.top >= top) return;
  if (!scroller) { el.scrollIntoView({ block: 'nearest' }); return; }
  const delta = caretBottom > bottom - 12 ? caretBottom - (bottom - 24) : r.top - (top + 16);
  scroller.scrollBy({ top: delta, behavior: 'smooth' });
}

/** Rough top offset of the caret inside a text box (line count before the caret × line height). */
function caretOffset(el: HTMLElement, lh: number): number {
  if (!(el instanceof HTMLTextAreaElement)) return 0;
  const before = el.value.slice(0, el.selectionStart ?? el.value.length);
  const cols = Math.max(10, Math.floor(el.clientWidth / (lh * 0.45)));
  return before.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / cols)), 0) * lh - lh;
}

export function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** True when the browser sizes text boxes to their content by itself (Chrome 123+, current Android WebView). */
export const FIELD_SIZING = typeof CSS !== 'undefined' && !!CSS.supports?.('field-sizing', 'content');
if (FIELD_SIZING) document.documentElement.classList.add('field-sizing');

/**
 * Sets an input's text from code without touching it while the user types: the box is only written when its text
 * really differs (writing the same text again can break the keyboard's word composition and move the caret).
 */
@Directive({ selector: 'input[scValue], textarea[scValue]', standalone: true })
export class ScValue {
  scValue = input<string | null | undefined>('');
  private el = inject(ElementRef<HTMLInputElement | HTMLTextAreaElement>);
  constructor() {
    effect(() => {
      const v = this.scValue() ?? ''; const el = this.el.nativeElement as HTMLInputElement;
      if (el.value !== v) { el.value = v; el.dispatchEvent(new Event('sc-value')); }
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Auto-growing text area (minLines like Compose)
// ---------------------------------------------------------------------------------------------

@Directive({ selector: 'textarea[autosize]', standalone: true })
export class AutosizeDirective implements AfterViewInit, OnDestroy {
  minRows = input(1, { alias: 'autosize' });
  private el = inject(ElementRef<HTMLTextAreaElement>);
  private ro?: ResizeObserver;
  private lastWidth = 0;
  private metrics: { lh: number; pad: number } | null = null;
  constructor() { effect(() => { this.minRows(); queueMicrotask(() => this.setMin()); }); }
  ngAfterViewInit() {
    const t = this.el.nativeElement as HTMLTextAreaElement;
    t.rows = 1;
    this.setMin();
    if (!FIELD_SIZING) {
      this.resize();
      // Only a new width can change the height; reacting to every size change would loop.
      this.ro = new ResizeObserver(e => { const w = e[0]?.contentRect.width ?? 0; if (Math.abs(w - this.lastWidth) > 1) { this.lastWidth = w; this.resize(); } });
      this.ro.observe(t);
      t.addEventListener('sc-value', () => this.resize());
    }
  }
  ngOnDestroy() { this.ro?.disconnect(); }
  private measure() {
    if (!this.metrics) {
      const cs = getComputedStyle(this.el.nativeElement);
      this.metrics = { lh: parseFloat(cs.lineHeight) || 24, pad: parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) };
    }
    return this.metrics;
  }
  /** The smallest height: [minRows] lines. With field sizing the browser grows the box with the text, with no script at all. */
  private setMin() {
    const t = this.el.nativeElement as HTMLTextAreaElement; if (!t.isConnected) return;
    const m = this.measure();
    t.style.minHeight = m.lh * (this.minRows() || 1) + m.pad + 'px';
  }
  @HostListener('input') resize() {
    if (FIELD_SIZING) return;
    growTextarea(this.el.nativeElement);
  }
}

/**
 * Fallback for older WebViews: fits a text box to its text while keeping the page still (measuring with height:auto
 * would briefly shrink the page and make the scroll position jump).
 */
export function growTextarea(t: HTMLTextAreaElement) {
  if (FIELD_SIZING) return;
  const sc = scrollParent(t); const top = sc?.scrollTop ?? 0;
  const prev = t.style.height;
  t.style.height = 'auto';
  const h = t.scrollHeight;
  t.style.height = prev;
  if (prev !== h + 'px') t.style.height = h + 'px';
  if (sc && sc.scrollTop !== top) sc.scrollTop = top;
}
/** Lets code refresh an auto-sized box after setting its value. */
export function resizeLater(el: HTMLTextAreaElement | null) { if (el) setTimeout(() => el.dispatchEvent(new Event('sc-value')), 0); }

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
  open() {
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.voice.listen(t => this.heard.emit(t));
  }
}

/** Rounded search box used on every list (My movies, Ideas, Library): soft pill with an icon and a clear button. */
@Component({
  selector: 'sc-search', standalone: true, imports: [ScValue],
  template: `<label class="search-pill" [class.focused]="focused()">
    <span class="mi s20 c-primary">search</span>
    <input #box type="search" [scValue]="value()" [placeholder]="placeholder()" (input)="value.set($any($event.target).value)" enterkeyhint="search"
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
  selector: 'sc-field', standalone: true, imports: [AutosizeDirective, MicButton, ScValue],
  template: `
  <div class="of" [class.r12]="rounded()" [class.filledbg]="rounded()" [class.has-label]="!!label()" [class.floated]="floated()" [class.multi]="multi()" [class.with-lead]="!!lead()">
    @if (lead()) { <span class="lead"><span class="mi mo">{{lead()}}</span></span> }
    <div class="in-wrap">
      @if (multi()) {
        <textarea #box [autosize]="minLines()" [scValue]="value()" [placeholder]="placeholder() || ''" (input)="onInput($event)" (focus)="focused.set(true)" (blur)="focused.set(false)"
          [attr.inputmode]="inputMode()" [attr.autocapitalize]="caps()" [attr.aria-label]="label() || placeholder()"></textarea>
      } @else {
        <input #box [type]="type()" [scValue]="value()" [placeholder]="placeholder() || ''" (input)="onInput($event)" [attr.enterkeyhint]="enterHint()" (focus)="focused.set(true)" (blur)="focused.set(false)"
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
  enterHint = input<string | null>(null);
  enter = output<void>();
  focused = signal(false);
  floated = computed(() => this.focused() || !!this.value() || (!!this.placeholder() && !this.label()));
  @ViewChild('box') box?: ElementRef<HTMLInputElement | HTMLTextAreaElement>;

  onInput(e: Event) { this.value.set((e.target as HTMLInputElement).value); }
  set(v: string) { this.value.set(v); if (this.box && this.box.nativeElement.value !== v) { this.box.nativeElement.value = v; this.box.nativeElement.dispatchEvent(new Event('sc-value')); } }
  focus() { this.box?.nativeElement.focus(); }
  insert(heard: string) {
    const el = this.box?.nativeElement;
    const v = this.value();
    const r = insertSpoken(v, el?.selectionStart ?? v.length, el?.selectionEnd ?? v.length, heard, !this.multi());
    this.set(r.text);
    if (el) setTimeout(() => { try { el.setSelectionRange(r.cursor, r.cursor); } catch { /* not a text box */ } }, 0);
  }
}

/** A light, filled input: a small label above a soft rounded box (Overview and character pages). */
@Component({
  selector: 'sc-soft-field', standalone: true, imports: [AutosizeDirective, MicButton, ScValue],
  template: `
  <div class="soft-field">
    <div class="lbl">{{label()}}</div>
    <div class="soft-box" [class.multi]="minLines() > 1">
      @if (minLines() > 1) {
        <textarea #box [autosize]="minLines()" [scValue]="value()" [placeholder]="placeholder()" (input)="value.set($any($event.target).value)" [attr.aria-label]="label()"></textarea>
        <sc-mic (heard)="insert($event)" />
      } @else {
        <input #box [scValue]="value()" [placeholder]="placeholder()" (input)="onInput($event)" [attr.inputmode]="numeric() ? 'numeric' : null" [attr.enterkeyhint]="'next'"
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
    if (el) { el.value = r.text; el.dispatchEvent(new Event('sc-value')); setTimeout(() => { try { el.setSelectionRange(r.cursor, r.cursor); } catch { /* not a text box */ } }, 0); }
  }
}

// ---------------------------------------------------------------------------------------------
// Menus and pickers
// ---------------------------------------------------------------------------------------------

/**
 * A dropdown menu that opens next to the element that was tapped. It is drawn on top of the whole app (moved to
 * <body>), so no card, tab page or dialog can cut it off. It opens below the button when there is room, otherwise
 * above, is never taller than the space it has, and stays inside the screen. Arrow keys move between items, Escape
 * or a tap outside closes it, and the chosen item (class "sel") is scrolled into view.
 */
@Component({
  selector: 'sc-menu', standalone: true,
  template: `@if (open()) {
    <div #layer class="menu-layer">
      <div class="menu-catcher" (click)="close()" (contextmenu)="$event.preventDefault(); close()"></div>
      <div #panel class="menu" [class.up]="up()" [class.placed]="placed()" [class.fit]="matchWidth()" [style.top.px]="top()" [style.left.px]="left()"
        [style.min-width.px]="minWidth()" [style.max-height.px]="maxHeight()" [attr.role]="role()" (click)="onClick($event)" (keydown)="onKey($event)">
        <ng-content /></div>
    </div>
  }`,
})
export class Menu implements OnDestroy {
  open = signal(false);
  top = signal(0); left = signal(0); minWidth = signal(160); maxHeight = signal(400); up = signal(false); placed = signal(false);
  matchWidth = input(false);
  role = input('menu');
  closed = output<void>();
  private anchor: HTMLElement | null = null;
  private byKeyboard = false;
  private layer?: HTMLElement;
  private onScroll = (e: Event) => { if (this.layer && !this.layer.contains(e.target as Node)) this.close(); };
  private onResize = () => this.close();
  private onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape' && this.open()) { e.stopImmediatePropagation(); e.preventDefault(); this.close(); this.anchor?.focus?.(); } };

  @ViewChild('layer') set layerRef(r: ElementRef<HTMLElement> | undefined) {
    if (!r) return;
    this.layer = r.nativeElement;
    document.body.appendChild(this.layer);
    requestAnimationFrame(() => this.place());
  }
  @ViewChild('panel') panel?: ElementRef<HTMLElement>;

  toggle(e: Event) {
    if (this.open()) { this.close(); return; }
    this.anchor = (e.currentTarget as HTMLElement) ?? null;
    this.byKeyboard = (e as MouseEvent).detail === 0;
    // A text box losing focus closes the keyboard first, so the menu is placed in the final layout.
    const a = document.activeElement as HTMLElement | null;
    if (a && a !== this.anchor && (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement)) a.blur();
    this.placed.set(false);
    this.open.set(true);
    document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    window.addEventListener('resize', this.onResize);
    document.addEventListener('keydown', this.onEsc, true);
  }

  /** Puts the menu below (or above) its button, inside the visible screen, after measuring its real size. */
  private place() {
    const el = this.panel?.nativeElement; const a = this.anchor;
    if (!el || !a || !this.open()) return;
    const r = a.getBoundingClientRect();
    const kb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kb')) || 0;
    const safeTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0;
    const vw = window.innerWidth, vh = Math.min(window.visualViewport?.height ?? window.innerHeight, window.innerHeight - kb);
    const m = 8;
    const width = this.matchWidth() ? Math.max(r.width, 160) : Math.max(180, el.offsetWidth);
    this.minWidth.set(this.matchWidth() ? Math.min(r.width, vw - 2 * m) : 180);
    el.style.maxHeight = 'none';
    const natural = el.scrollHeight;
    const below = vh - r.bottom - m - 4, above = r.top - m - 4 - safeTop;
    const up = natural > below && above > below;
    const room = Math.max(120, up ? above : below);
    const h = Math.min(natural, room);
    this.up.set(up);
    this.maxHeight.set(room);
    el.style.maxHeight = '';
    this.top.set(up ? Math.max(m + safeTop, r.top - 4 - h) : Math.min(r.bottom + 4, vh - m - h));
    let left = this.matchWidth() ? r.left : r.right - width;
    left = Math.max(m, Math.min(left, vw - Math.min(width, vw - 2 * m) - m));
    this.left.set(left);
    this.placed.set(true);
    requestAnimationFrame(() => {
      const sel = el.querySelector<HTMLElement>('.menu-item.sel');
      if (sel) el.scrollTop = Math.max(0, sel.offsetTop - el.clientHeight / 2 + sel.offsetHeight / 2);
      if (this.byKeyboard) (sel ?? el.querySelector<HTMLElement>('.menu-item'))?.focus();
    });
  }

  onClick(e: Event) {
    // Tapping an item (not a heading or a divider) closes the menu.
    if ((e.target as HTMLElement).closest('.menu-item, [data-close]')) this.close();
  }
  onKey(e: KeyboardEvent) {
    const items = Array.from(this.panel?.nativeElement.querySelectorAll<HTMLElement>('.menu-item:not([disabled])') ?? []);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === 'Tab') this.close();
  }
  close() {
    if (!this.open()) return;
    document.removeEventListener('scroll', this.onScroll, true);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('keydown', this.onEsc, true);
    this.layer?.remove(); this.layer = undefined;
    this.open.set(false);
    this.closed.emit();
  }
  ngOnDestroy() { this.close(); }
}

/**
 * A dropdown for picking one value: an outlined box with its label on the border, exactly like the text fields
 * next to it. The list marks the chosen value with a tick.
 */
@Component({
  selector: 'sc-picker', standalone: true, imports: [Menu],
  template: `
  <button type="button" class="of has-label floated picker-of" [class.open]="m.open()" [class.is-empty]="isEmpty()" (click)="m.toggle($event)"
    aria-haspopup="listbox" [attr.aria-expanded]="m.open()" [attr.aria-label]="label() + ': ' + text()">
    @if (lead()) { <span class="mi mo s20 c-variant" style="margin-right:10px">{{lead()}}</span> }
    <span class="pv ellipsis">{{text()}}</span>
    <span class="mi caret">expand_more</span>
    <fieldset aria-hidden="true"><legend><span>{{label()}}</span></legend></fieldset>
    <label>{{label()}}</label>
  </button>
  <sc-menu #m [matchWidth]="true" role="listbox">
    @for (o of options(); track $index) {
      <button type="button" class="menu-item" role="option" [class.sel]="o === selected()" [attr.aria-selected]="o === selected()" (click)="pick(o)">
        <span class="grow ellipsis">{{labelOf()(o)}}</span>@if (o === selected()) { <span class="mi s20 check">check</span> }</button>
    }
  </sc-menu>`,
  styles: [':host{display:block;min-width:0}'],
})
export class Picker<T = any> {
  label = input('');
  options = input<T[]>([]);
  selected = model<T>(null as any);
  labelOf = input<(o: T) => string>((o: any) => String(o));
  placeholder = input('Choose');
  lead = input('');
  changed = output<T>();
  isEmpty = computed(() => this.selected() == null || this.selected() === '');
  text = computed(() => (this.isEmpty() ? this.placeholder() : this.labelOf()(this.selected())));
  pick(o: T) { if (o !== this.selected()) { this.selected.set(o); this.changed.emit(o); } }
}

/** A filled dropdown that matches the soft fields (same height, same label, same focus colour). */
@Component({
  selector: 'sc-soft-picker', standalone: true, imports: [Menu],
  template: `
  <div class="soft-field" [class.active]="m.open()">
    @if (label()) { <div class="lbl">{{label()}}</div> }
    <button type="button" class="soft-picker" [class.open]="m.open()" (click)="m.toggle($event)" aria-haspopup="listbox" [attr.aria-expanded]="m.open()"
      [attr.aria-label]="label() + ': ' + (labelOf()(selected()) || placeholder())">
      <span class="ellipsis grow" [class.ph]="!selected()">{{labelOf()(selected()) || placeholder()}}</span><span class="mi caret">expand_more</span>
    </button>
    <sc-menu #m [matchWidth]="true" role="listbox">
      @for (o of options(); track o) {
        <button type="button" class="menu-item" role="option" [class.sel]="o === selected()" [attr.aria-selected]="o === selected()" (click)="pick(o)">
          @if (iconOf()(o); as ic) { <span class="mi mo s20">{{ic}}</span> }
          <span class="col grow" style="min-width:0"><span class="ellipsis">{{labelOf()(o)}}</span>
            @if (hintOf()(o); as h) { <span class="body-small c-variant clamp-2" style="white-space:normal">{{h}}</span> }</span>
          @if (o === selected()) { <span class="mi s20 check">check</span> }</button>
      }
    </sc-menu>
  </div>`,
  styles: [':host{display:block;min-width:0;flex:1 1 0}'],
})
export class SoftPicker {
  label = input('');
  options = input<string[]>([]);
  selected = model('');
  placeholder = input('Choose');
  labelOf = input<(o: string) => string>((o: string) => o);
  iconOf = input<(o: string) => string>(() => '');
  hintOf = input<(o: string) => string>(() => '');
  changed = output<string>();
  pick(o: string) { if (o !== this.selected()) { this.selected.set(o); this.changed.emit(o); } }
}

/** A row of equal choices where the chosen one is filled with the accent colour (no tick marks). */
@Component({
  selector: 'sc-choice-row', standalone: true,
  template: `<div class="choice" role="radiogroup">
    @for (o of options(); track $index) {
      <button type="button" role="radio" [attr.aria-checked]="o === selected()" [class.sel]="o === selected()" (click)="selected.set(o); changed.emit(o)">
        <span class="ellipsis">{{labelOf()(o)}}</span></button>
    }</div>`,
  styles: [`.choice{display:flex;gap:2px;padding:3px;border-radius:999px;background:var(--surface-container-high);width:100%;height:var(--control-h);box-sizing:border-box}
    button{flex:1 1 0;min-width:0;height:100%;border:none;border-radius:999px;background:transparent;color:var(--on-surface);font-size:.875rem;font-weight:500;cursor:pointer;padding:0 6px;transition:background-color .2s}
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

/**
 * Draws an overlay (popup, sheet, picture viewer) on top of the whole app by moving it to <body>. Without this, an
 * overlay opened from inside a swipe page or a card is clipped by it and lands in the wrong place.
 */
@Directive({ selector: '[scPortal]', standalone: true })
export class Portal implements OnDestroy {
  private el = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  constructor() { queueMicrotask(() => { if (this.el.isConnected || this.el.parentNode) document.body.appendChild(this.el); }); }
  ngOnDestroy() { this.el.remove(); }
}

/**
 * Drag a popup down to close it. A drag starts on the top strip (handle and title) or, on touch, anywhere in the
 * popup when its content is scrolled to the top and the finger moves down. The popup follows the finger and the
 * backdrop fades; letting go past a third of its height (or with a quick flick) closes it, otherwise it springs back.
 */
@Directive({ selector: '[scDragClose]', standalone: true })
export class DragClose implements OnDestroy {
  readonly scDragClose = output<void>();
  private el = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  private startY = 0; private startX = 0; private lastY = 0; private lastT = 0; private v = 0;
  private dragging = false; private armed = false; private pointerId: number | null = null;
  private readonly onTouchStart = (e: TouchEvent) => this.begin(e.touches[0].clientX, e.touches[0].clientY, e.target as HTMLElement, true);
  private readonly onTouchMove = (e: TouchEvent) => { if (this.move(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault(); };
  private readonly onTouchEnd = () => this.end();
  private readonly onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    if (!this.inTopStrip(e.clientY, e.target as HTMLElement)) return;
    this.begin(e.clientX, e.clientY, e.target as HTMLElement, false); this.pointerId = e.pointerId;
  };
  private readonly onPointerMove = (e: PointerEvent) => { if (this.pointerId === e.pointerId) this.move(e.clientX, e.clientY); };
  private readonly onPointerUp = (e: PointerEvent) => { if (this.pointerId === e.pointerId) { this.pointerId = null; this.end(); } };

  constructor() {
    this.el.addEventListener('touchstart', this.onTouchStart, { passive: true });
    this.el.addEventListener('touchmove', this.onTouchMove, { passive: false });
    this.el.addEventListener('touchend', this.onTouchEnd);
    this.el.addEventListener('touchcancel', this.onTouchEnd);
    this.el.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
  }
  ngOnDestroy() {
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
  }
  private inTopStrip(y: number, t: HTMLElement) {
    if (t.closest('.d-close')) return false;
    return y - this.el.getBoundingClientRect().top < 64 || !!t.closest('.handle, .d-title, .s-title');
  }
  private begin(x: number, y: number, target: HTMLElement, touch: boolean) {
    this.dragging = false; this.armed = false;
    if (target.closest('.d-close, .menu, input, textarea, select, [contenteditable=true]')) return;
    if (!this.inTopStrip(y, target)) {
      // Elsewhere only on touch, and only when nothing between the finger and the popup is scrolled down.
      if (!touch) return;
      for (let p: HTMLElement | null = target; p && p !== this.el; p = p.parentElement) {
        if (p.scrollTop > 0) return;
        if (p instanceof HTMLTextAreaElement && p.scrollHeight > p.clientHeight) return;
      }
      if (this.el.scrollTop > 0) return;
    }
    this.armed = true; this.startX = x; this.startY = y; this.lastY = y; this.lastT = performance.now(); this.v = 0;
  }
  /** Returns true while the popup is being dragged (so the page doesn't scroll). */
  private move(x: number, y: number): boolean {
    if (!this.armed) return false;
    const dy = y - this.startY, dx = x - this.startX;
    if (!this.dragging) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { this.armed = false; return false; }
      if (dy < -6) { this.armed = false; return false; }
      if (dy < 8) return false;
      this.dragging = true;
      this.el.style.transition = 'none';
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
    const now = performance.now(); this.v = (y - this.lastY) / Math.max(1, now - this.lastT); this.lastY = y; this.lastT = now;
    const d = Math.max(0, dy);
    this.el.style.transform = `translateY(${d}px)`;
    this.fade(d / Math.max(200, this.el.offsetHeight));
    return true;
  }
  private end() {
    if (!this.dragging) { this.armed = false; return; }
    this.dragging = false; this.armed = false;
    const d = Math.max(0, this.lastY - this.startY), h = this.el.offsetHeight;
    const close = d > Math.min(160, h / 3) || (this.v > 0.6 && d > 30);
    this.el.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
    if (close) {
      this.el.style.transform = `translateY(${h + 40}px)`; this.fade(1, true);
      setTimeout(() => this.scDragClose.emit(), 200);
    } else {
      this.el.style.transform = ''; this.fade(0, true);
      setTimeout(() => { this.el.style.transition = ''; }, 240);
    }
  }
  private fade(p: number, animate = false) {
    const scrim = this.el.closest('.scrim, .sheet-scrim') as HTMLElement | null;
    if (!scrim) return;
    scrim.style.transition = animate ? 'background-color .22s' : 'none';
    scrim.style.backgroundColor = p <= 0 ? '' : `rgba(0,0,0,${(0.45 * (1 - Math.min(1, p))).toFixed(3)})`;
  }
}

/** True when [el] is the top-most open popup or sheet (so Escape / Back closes only that one). */
export function isTopOverlay(el: Element | null): boolean {
  const all = document.querySelectorAll('body > .scrim, body > .sheet-scrim, body > .viewer-host');
  return !!el && all[all.length - 1] === el;
}

// ---------------------------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------------------------

/**
 * A popup, drawn as a bottom sheet: a round close button floating above it, the title over a divider, a scrolling
 * body and full-width buttons at the bottom (the last one is the main action). Cancel buttons are hidden because the
 * close button does the same.
 */
@Component({
  selector: 'sc-dialog', standalone: true, imports: [Portal, DragClose],
  template: `<div #scrim scPortal class="scrim" (click)="dismiss.emit()">
    <div class="dialog" [class.narrow]="narrow()" (click)="$event.stopPropagation()" role="dialog" aria-modal="true" [style.max-width.px]="maxWidth()" (scDragClose)="dismiss.emit()">
      <button type="button" class="d-close" aria-label="Close" (click)="dismiss.emit()"><span class="mi">close</span></button>
      <div class="handle" aria-hidden="true"></div>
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
  @ViewChild('scrim') scrim?: ElementRef<HTMLElement>;
  @HostListener('document:keydown.escape') esc() { if (isTopOverlay(this.scrim?.nativeElement ?? null)) this.dismiss.emit(); }
}

@Component({
  selector: 'sc-confirm', standalone: true, imports: [Dialog],
  template: `<sc-dialog [title]="title()" [narrow]="true" (dismiss)="dismiss.emit()">
    <div class="pre">{{text()}}</div>
    <div actions>
      <button class="btn text d-cancel" (click)="dismiss.emit()">Cancel</button>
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
      <button class="btn text d-cancel" (click)="dismiss.emit()">Cancel</button>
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
  selector: 'sc-image-viewer', standalone: true, imports: [Portal],
  template: `<div scPortal class="viewer viewer-host" [style.background]="'rgba(0,0,0,' + (1 - 0.55 * pull()) + ')'">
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

/** A bottom sheet (scrim, rounded top, round close button above it). Tapping outside or Escape closes it. */
@Component({
  selector: 'sc-sheet', standalone: true, imports: [Portal, DragClose],
  template: `<div #scrim scPortal class="sheet-scrim" (click)="dismiss.emit()"><div class="sheet-holder" [class.tall]="tall()" (click)="$event.stopPropagation()" (scDragClose)="dismiss.emit()">
    <button type="button" class="d-close" aria-label="Close" (click)="dismiss.emit()"><span class="mi">close</span></button>
    <div class="sheet" [class.tall]="tall()" role="dialog" aria-modal="true"><div class="handle"></div><ng-content /></div></div></div>`,
})
export class Sheet {
  tall = input(false);
  dismiss = output<void>();
  @ViewChild('scrim') scrim?: ElementRef<HTMLElement>;
  @HostListener('document:keydown.escape') esc() { if (isTopOverlay(this.scrim?.nativeElement ?? null)) this.dismiss.emit(); }
}

/** One kind of filter shown in the Filters popup (null value = no filter, "All"). */
export interface FilterGroup<T = any> { title: string; options: T[]; value: WritableSignal<T | null>; labelOf?: (o: T) => string; allLabel?: string; }

/**
 * Filters, compact: one "Filters" button (with a badge counting the active ones) that opens a popup with every
 * filter group, and the active filters as small removable pills next to it. Replaces rows of filter chips.
 */
@Component({
  selector: 'sc-filter-bar', standalone: true, imports: [Sheet],
  template: `<div class="fbar">
    <button type="button" class="fbtn" [class.on]="count() > 0" (click)="open.set(true)" aria-haspopup="dialog" [attr.aria-label]="count() ? 'Filters, ' + count() + ' on' : 'Filters'">
      <span class="mi s18">tune</span>Filters@if (count()) { <span class="badge">{{count()}}</span> }
    </button>
    <div class="active">
      @for (a of active(); track a.g.title) {
        <button type="button" class="apill" (click)="a.g.value.set(null)" [attr.aria-label]="'Remove filter ' + a.label">{{a.label}}<span class="mi s16">close</span></button>
      }
      @if (count() > 1) { <button type="button" class="clear" (click)="clear()">Clear all</button> }
    </div>
    <ng-content />
  </div>
  @if (open()) {
    <sc-sheet (dismiss)="open.set(false)">
      <div class="s-title">Filters</div>
      <div class="fbody">
        @for (g of groups(); track g.title) {
          @if (g.options.length) {
            <div class="gtitle">{{g.title}}</div>
            <div class="opts" role="radiogroup" [attr.aria-label]="g.title">
              <button type="button" class="opt" role="radio" [class.sel]="g.value() == null" [attr.aria-checked]="g.value() == null" (click)="g.value.set(null)">{{g.allLabel ?? 'All'}}</button>
              @for (o of g.options; track $index) {
                <button type="button" class="opt" role="radio" [class.sel]="g.value() === o" [attr.aria-checked]="g.value() === o" (click)="g.value.set(g.value() === o ? null : o)">
                  @if (g.value() === o) { <span class="mi s16">check</span> }{{label(g, o)}}</button>
              }
            </div>
          }
        }
      </div>
      <div class="ffoot">
        <button class="btn outlined" [disabled]="!count()" (click)="clear()">Clear all</button>
        <button class="btn filled grow" (click)="open.set(false)">Show results</button>
      </div>
    </sc-sheet>
  }`,
  styles: [`:host{display:block;flex:none}
    .fbar{display:flex;align-items:center;gap:8px;padding:4px 16px 6px 16px;min-width:0}
    .fbtn{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 14px 0 12px;border-radius:999px;border:1px solid var(--outline-variant-strong);background:var(--surface-container-lowest,var(--surface));color:var(--on-surface);font-size:.875rem;font-weight:600;cursor:pointer;flex:none}
    .fbtn.on{border-color:var(--primary);background:color-mix(in srgb, var(--primary) 10%, transparent);color:var(--primary)}
    .badge{min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--primary);color:var(--on-primary);font-size:.75rem;display:inline-flex;align-items:center;justify-content:center}
    .active{display:flex;align-items:center;gap:6px;overflow-x:auto;scrollbar-width:none;min-width:0;flex:1 1 auto}
    .active::-webkit-scrollbar{display:none}
    .apill{display:inline-flex;align-items:center;gap:4px;height:30px;padding:0 8px 0 12px;border-radius:999px;border:none;background:var(--secondary-container);color:var(--on-secondary-container);font-size:.8125rem;font-weight:500;cursor:pointer;white-space:nowrap;flex:none}
    .clear{border:none;background:none;color:var(--primary);font-size:.8125rem;font-weight:600;cursor:pointer;white-space:nowrap;padding:0 4px;flex:none}
    .fbody{padding:6px 20px 8px 20px;overflow-y:auto}
    .gtitle{font-size:.75rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--on-surface-variant);margin:12px 0 8px 0}
    .opts{display:flex;flex-wrap:wrap;gap:8px}
    .opt{display:inline-flex;align-items:center;gap:4px;height:36px;padding:0 14px;border-radius:999px;border:1px solid var(--outline-variant-strong);background:transparent;color:var(--on-surface);font-size:.875rem;font-weight:500;cursor:pointer}
    .opt.sel{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}
    .ffoot{display:flex;gap:10px;padding:14px 20px 0 20px;border-top:1px solid var(--outline-variant);margin-top:8px}
    .ffoot .btn{height:48px;border-radius:14px;justify-content:center}`],
})
export class FilterBar {
  groups = input<FilterGroup[]>([]);
  open = signal(false);
  active = computed(() => this.groups().filter(g => g.value() != null).map(g => ({ g, label: this.label(g, g.value()) })));
  count = computed(() => this.active().length);
  label(g: FilterGroup, o: any) { return g.labelOf ? g.labelOf(o) : String(o); }
  clear() { for (const g of this.groups()) g.value.set(null); }
}
