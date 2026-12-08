import { Component, computed, effect, inject, input, OnInit, output, signal } from '@angular/core';
import { SettingsService, ThemePalette } from '../data/settings';
import { brandOf } from './theme';
import { Dictation, joinSpoken, VOICE_LANGUAGES, voiceLanguageName, voiceProblemText, VoiceInputService } from '../voice/dictation';
import { AutosizeDirective, Dialog, EnglishLettersButton, ScValue } from './common';
import { deviceWord, isNativeApp, micAllowed, requestMic, toastText } from '../platform/platform';

/** The Story Craft camera-on-a-stand mark, drawn from the same shapes as the app icon. */
export const CAMERA_STAND = 'M30,38a8,8 0 1,0 16,0a8,8 0 1,0 -16,0z M44.5,40.5a6,6 0 1,0 12,0a6,6 0 1,0 -12,0z ' +
  'M32.5,47h19a3.5,3.5 0 0 1 3.5,3.5v9a3.5,3.5 0 0 1 -3.5,3.5h-19a3.5,3.5 0 0 1 -3.5,-3.5v-9a3.5,3.5 0 0 1 3.5,-3.5z ' +
  'M34,63h3.2l-5,15l-3,-1.1z M46.8,63h3.2l5,13.9l-3,1.1z';
export const CAMERA_BEAM = 'M55,55L81,40L81,70z';

/**
 * The welcome on start: the camera settles with a gentle shake, its light comes on, and the name fades in, in the
 * chosen colour theme. On the first start it then asks, in plain words, for the microphone (voice to text).
 */
@Component({
  selector: 'sc-intro', standalone: true,
  template: `@if (visible()) {
  <div class="intro" [class.leaving]="leaving()" [style.background]="'linear-gradient(' + brand().deep + ',' + brand().deeper + ')'" (click)="$event.stopPropagation()">
    <div class="col center inner">
      <div class="spacer"></div>
      <svg viewBox="0 0 108 108" class="mark" [class.small]="ask()">
        <path [attr.d]="beam" [attr.fill]="brand().glow" class="beam" />
        <path [attr.d]="stand" [attr.fill]="brand().glow" />
      </svg>
      <div class="title-medium welcome">Welcome to</div>
      <div class="name" [style.color]="brand().glow">Story Craft</div>
      @if (ask()) {
        <div class="perm col gap-14">
          <div class="title-large" style="color:#1F2328">Before you start</div>
          <div class="row top gap-12">
            <div class="pi" [style.background]="brand().glow + '73'"><span class="mi mo s22" [style.color]="brand().deep">mic</span></div>
            <div class="col"><div class="title-small" style="color:#1F2328">Microphone</div>
              <div class="body-small" style="color:#5B6460">For voice to text in Telugu, Hindi, English and more. Your {{device}}'s speech service hears you; Story Craft never saves{{native ? ' or sends' : ''}} your voice.</div></div>
          </div>
          <div class="row top gap-12">
            <div class="pi" [style.background]="brand().glow + '73'"><span class="mi mo s22" [style.color]="brand().deep">image</span></div>
            <div class="col"><div class="title-small" style="color:#1F2328">Photos and files</div>
              <div class="body-small" style="color:#5B6460">You pick them yourself through {{native ? "Android's picker" : "the " + device + "'s file picker"}}, so no permission is needed.</div></div>
          </div>
          <button class="btn filled w-full" style="height:50px" [style.background]="brand().deep" [style.color]="'#fff'" (click)="allow()">Allow microphone</button>
          <button class="btn text w-full" [style.color]="brand().deep" (click)="done()">Not now</button>
        </div>
      }
      <div class="spacer"></div>
      <div class="label-medium credit">Developed by Swamy Nalla ✯</div>
    </div>
  </div>
  }`,
  styles: [`
    .intro { position: fixed; inset: 0; z-index: 500; transition: opacity .4s; }
    .intro.leaving { opacity: 0; pointer-events: none; }
    .inner { height: 100%; padding: var(--safe-top) 24px var(--safe-bottom) 24px; }
    .mark { width: 290px; height: 290px; transform-origin: 40% 72%; animation: appear .35s cubic-bezier(.4,0,.2,1) both, shake .9s linear both; transition: width .3s, height .3s; }
    .mark.small { width: 190px; height: 190px; }
    .beam { opacity: 0; animation: beam .45s .65s forwards; }
    .welcome { color: rgba(255,255,255,.8); animation: rise .5s .5s both; }
    .name { font-size: 34px; line-height: 42px; font-weight: 600; text-align: center; margin-top: 2px; animation: rise .5s .5s both; }
    .credit { color: rgba(255,255,255,.7); padding-bottom: 20px; opacity: 0; animation: show .45s .9s forwards; }
    .perm { max-width: 420px; width: 100%; background: #fff; border-radius: 26px; padding: 20px; margin-top: 28px; animation: up .45s both; }
    .pi { width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex: none; }
    @keyframes appear { from { opacity: 0; scale: .9; } }
    @keyframes shake { 0%, 27% { rotate: 0deg; } 37% { rotate: -3.5deg; } 48% { rotate: 3.5deg; } 59% { rotate: -2.5deg; } 70% { rotate: 2.5deg; } 81% { rotate: -1deg; } 91% { rotate: 1deg; } 100% { rotate: 0deg; } }
    @keyframes beam { to { opacity: .55; } }
    @keyframes rise { from { opacity: 0; transform: translateY(14px); } }
    @keyframes show { to { opacity: 1; } }
  `],
})
export class IntroOverlay implements OnInit {
  native = isNativeApp;
  private settings = inject(SettingsService);
  palette = input<ThemePalette>('EMERALD');
  brand = computed(() => brandOf(this.palette()));
  visible = signal(true);
  leaving = signal(false);
  ask = signal(false);
  stand = CAMERA_STAND; beam = CAMERA_BEAM;
  device = deviceWord();

  async ngOnInit() {
    await new Promise(r => setTimeout(r, 1800));
    const needs = !this.settings.current().permissionsAsked;
    if (needs && !(await micAllowed()) && Dictation.supported) this.ask.set(true);
    else { if (needs) this.settings.setPermissionsAsked(); this.close(); }
  }
  async allow() { await requestMic(); this.done(); }
  done() { this.settings.setPermissionsAsked(); this.close(); }
  private close() { this.leaving.set(true); setTimeout(() => this.visible.set(false), 400); }
}

/** Starts a new sentence with a capital letter (Latin scripts only; other scripts have no capitals). */
export function tidySpoken(before: string, heard: string): string {
  const t = heard.trim();
  if (!t) return t;
  const newSentence = !before.trim() || /[.!?]\s*$/.test(before);
  return newSentence && /^[a-z]/.test(t) ? t[0].toUpperCase() + t.slice(1) : t;
}

/** The shared "Speak to type" popup: language chips, a big mic, the words heard so far (editable), OK / Cancel. */
@Component({
  selector: 'sc-voice-host', standalone: true, imports: [Dialog, EnglishLettersButton, AutosizeDirective, ScValue],
  template: `
  @if (voice.target()) {
    <sc-dialog title="Speak to type" [maxWidth]="560" (dismiss)="cancel()">
      <div class="col gap-14">
        <div class="label-large c-variant">Language</div>
        <div class="row wrap" style="gap:2px 8px">
          @for (l of langs; track l[0]) {
            <button class="chip" [class.selected-strong]="l[0] === lang()" (click)="setLanguage(l[0])">{{l[1]}}</button>
          }
        </div>
        <div class="row gap-14">
          <div class="mic-wrap">
            @if (d.listening()) { <div class="ring" [style.transform]="'scale(' + (1 + d.level() * .25) + ')'"></div> }
            <button class="bigmic" (click)="mic()" [attr.aria-label]="d.listening() ? 'Stop listening' : 'Start listening'">
              <span class="mi s28">{{d.listening() ? 'stop' : 'mic'}}</span></button>
          </div>
          <div class="body-medium grow c-surface">{{hint()}}</div>
        </div>
        @if (d.listening()) {
          <div class="live body-large" [class.c-variant]="!shown()">{{shown() || 'Your words will appear here'}}</div>
        } @else {
          <div class="of r12" style="border-radius:4px"><fieldset><legend></legend></fieldset>
            <div class="in-wrap"><textarea [autosize]="3" [scValue]="transcript()" (input)="transcript.set($any($event.target).value)" placeholder="Your words will appear here"></textarea></div></div>
          <div class="row gap-8" style="justify-content:space-between">
            <sc-english-letters [text]="transcript()" (changed)="transcript.set($event)" />
            @if (transcript().trim()) { <button class="btn text" (click)="transcript.set('')"><span class="mi mo s18">backspace</span>Clear</button> }
          </div>
        }
      </div>
      <div actions>
        <button class="btn text d-cancel" (click)="cancel()">Cancel</button>
        <button class="btn filled" [disabled]="!shown().trim()" (click)="ok()">OK</button>
      </div>
    </sc-dialog>
  }
  @if (d.problem(); as p) {
    <sc-dialog [title]="problemText()[0]" [narrow]="true" (dismiss)="d.problem.set(null)">
      <div>{{problemText()[1]}}</div>
      <div actions>
        @if (native && p === 'LANGUAGE') {
          <button class="btn text" (click)="d.start(d.language())">Try again</button>
          <button class="btn text" (click)="d.useSystemScreen()">Try Google's screen</button>
        } @else {
          <button class="btn text" (click)="d.problem.set(null)">Close</button>
          @if (native && p === 'NO_SERVICE') { <button class="btn text" (click)="d.problem.set(null); d.openSpeechHelp()">Open Google app</button> }
          @else if (native && p === 'MIC_BLOCKED') { <button class="btn text" (click)="d.problem.set(null); d.openAppSettings()">App settings</button> }
          @else if (p === 'MIC_DENIED') { <button class="btn text" (click)="d.start(d.language())">Allow</button> }
          @else if (p !== 'NO_SERVICE' && p !== 'MIC_BLOCKED') { <button class="btn text" (click)="d.start(d.language())">Try again</button> }
        }
      </div>
    </sc-dialog>
  }`,
  styles: [`
    .mic-wrap { width: 72px; height: 72px; position: relative; display: flex; align-items: center; justify-content: center; flex: none; }
    .ring { position: absolute; width: 56px; height: 56px; border-radius: 50%; background: color-mix(in srgb, var(--primary) 18%, transparent); transition: transform .08s; }
    .bigmic { width: 56px; height: 56px; border-radius: 50%; border: none; background: var(--primary); color: var(--on-primary); display: flex;
      align-items: center; justify-content: center; cursor: pointer; position: relative; }
    .live { min-height: 96px; border-radius: var(--r-md); background: var(--surface-container-highest); padding: 14px; color: var(--on-surface); }
  `],
})
export class VoiceHost {
  native = isNativeApp;
  voice = inject(VoiceInputService);
  private settings = inject(SettingsService);
  langs = VOICE_LANGUAGES;
  lang = signal('en-IN');
  transcript = signal('');
  d = new Dictation(heard => this.transcript.set(joinSpoken(this.transcript(), tidySpoken(this.transcript(), heard))));
  shown = computed(() => joinSpoken(this.transcript(), this.d.listening() ? this.d.partial() : ''));
  hint = computed(() => {
    const name = voiceLanguageName(this.lang());
    if (this.d.listening()) return this.shown().trim() ? `Keep speaking in ${name}. Short pauses are fine. Tap stop when you're done.` : `Listening in ${name}… speak now.`;
    if (!this.transcript().trim()) return `Tap the mic and speak in ${name}.`;
    return 'Tap the mic to add more, fix the words below, then tap OK.';
  });
  problemText = computed(() => { const p = this.d.problem(); return p ? voiceProblemText(p, voiceLanguageName(this.d.language())) : ['', '']; });

  constructor() {
    let last: any = null;
    effect(() => {
      const t = this.voice.target();
      if (t && t !== last) { this.transcript.set(''); this.lang.set(this.settings.current().voiceLanguage); queueMicrotask(() => this.d.start(this.lang())); }
      last = t;
    });
  }
  mic() { if (this.d.listening()) this.d.stop(); else this.d.start(this.lang()); }
  setLanguage(tag: string) {
    if (tag === this.lang()) return;
    const was = this.d.listening();
    if (was) { this.transcript.set(joinSpoken(this.transcript(), this.d.partial())); this.d.cancel(); }
    this.lang.set(tag); this.settings.setVoiceLanguage(tag);
    if (was) this.d.start(tag);
  }
  ok() {
    const text = this.shown();
    const deliver = this.voice.target();
    this.d.cancel(); this.voice.target.set(null);
    if (text.trim() && deliver) deliver(text);
  }
  cancel() { this.d.cancel(); this.voice.target.set(null); }
}

/** Short messages near the bottom (like Android's toasts). */
@Component({
  selector: 'sc-toast', standalone: true,
  template: `@if (text(); as t) { <div class="toast-host"><div class="toast">{{t}}</div></div> }`,
})
export class Toast { text = toastText; }

/** A top app bar: back arrow, title (and small subtitle), actions on the right. */
@Component({
  selector: 'sc-topbar', standalone: true,
  template: `<div class="topbar" [class.scrolled]="scrolled()">
    @if (back()) { <button class="icon-btn" aria-label="Back" (click)="goBack.emit()"><span class="mi">arrow_back</span></button> }
    <div class="title" [class.first]="!back()">
      <div class="main">{{title()}}</div>
      @if (sub()) { <div class="sub ellipsis">{{sub()}}</div> }
    </div>
    <ng-content />
  </div>`,
  styles: [':host{display:block;flex:none}'],
})
export class TopBar {
  title = input('');
  sub = input('');
  back = input(true);
  scrolled = input(false);
  goBack = output<void>();
}
