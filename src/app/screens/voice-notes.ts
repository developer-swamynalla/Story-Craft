import { Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { newIdea } from '../data/models';
import { SettingsService } from '../data/settings';
import { StudioRepository } from '../data/studio';
import { plural, TextStats } from '../domain/utils';
import { copyToClipboard, deviceWord, isIos, isNativeApp, showToast } from '../platform/platform';
import { AutosizeDirective, Dialog, EnglishLettersButton, ScValue } from '../ui/common';
import { Nav } from '../ui/nav';
import { Dictation, VOICE_LANGUAGES, voiceLanguageName, voiceProblemText } from '../voice/dictation';

/** Speak, see the text, then copy it anywhere or keep it as an idea. */
@Component({
  selector: 'sc-voice-notes', standalone: true, imports: [AutosizeDirective, EnglishLettersButton, Dialog, ScValue],
  template: `<div class="screen">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" (click)="d.cancel(); nav.back()"><span class="mi">arrow_back</span></button>
      <div class="title"><div class="main">Voice to text</div></div>
    </div>
    <div class="screen-body scroll-y">
      <div class="col" style="gap:16px;max-width:640px;margin:0 auto;padding:16px;align-items:center">
        <div class="col" style="width:100%">
          <div class="row gap-8"><span class="mi mo s18 c-primary">translate</span><span class="title-small">Speak in</span></div>
          <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:10px" role="radiogroup">
            @for (l of langs; track l[0]) {
              <button class="lang" role="radio" [class.sel]="l[0] === lang()" [attr.aria-checked]="l[0] === lang()" (click)="setLanguage(l[0])">{{l[1]}}</button>
            }
          </div>
        </div>
        <div class="micbox">
          @if (d.listening()) { <div class="ring" [style.transform]="'scale(' + (1 + d.level() * .35) + ')'"></div> }
          <button class="big" [class.on]="d.listening()" [attr.aria-label]="d.listening() ? 'Stop' : 'Start speaking'" (click)="mic()">
            <span class="mi" style="font-size:48px">{{d.listening() ? 'stop' : 'mic'}}</span></button>
        </div>
        <div [class]="d.listening() && d.partial() ? 'body-large c-surface' : 'body-medium c-variant'" style="text-align:center">{{hint()}}</div>
        <div class="card pad" style="width:100%">
          <div class="of r12" style="border-radius:4px"><fieldset><legend></legend></fieldset>
            <div class="in-wrap"><textarea [autosize]="7" [scValue]="text()" (input)="text.set($any($event.target).value)"
              placeholder="Converted text will appear here. You can also edit it." aria-label="Converted text"></textarea></div></div>
          @if (!d.listening()) { <div style="margin-top:8px"><sc-english-letters [text]="text()" (changed)="text.set($event)" /></div> }
          <div class="body-small c-variant" style="margin-top:6px">{{words()}}</div>
          <div class="row" style="flex-wrap:wrap;gap:4px 8px;margin-top:10px">
            <button class="btn tonal" [disabled]="!text().trim()" (click)="copy()"><span class="mi mo s18">content_copy</span>Copy</button>
            <button class="btn outlined" [disabled]="!text().trim()" (click)="saveIdea()"><span class="mi mo s18">lightbulb</span>Save as idea</button>
            <button class="btn outlined" [disabled]="!text()" (click)="text.set('')"><span class="mi mo s18">delete_outline</span>Clear</button>
          </div>
        </div>
        <div class="body-small c-variant" style="text-align:center">@if (native) {Your {{device}}'s speech service (Google) converts the speech. Story Craft never saves or sends your voice.} @else {Your {{device}}'s browser speech service ({{isIos ? 'Apple' : 'Google'}}) converts the speech. Story Craft never saves your voice.}</div>
      </div>
    </div>
  </div>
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
  styles: [`.lang{min-height:40px;padding:0 14px;border-radius:999px;border:1px solid var(--outline-variant);background:var(--surface-container);color:var(--on-surface);
      font-size:.875rem;font-weight:500;cursor:pointer;transition:background-color .2s}
    .lang.sel{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}
    .micbox{width:150px;height:150px;display:flex;align-items:center;justify-content:center;position:relative;flex:none}
    .ring{position:absolute;width:112px;height:112px;border-radius:50%;background:color-mix(in srgb, var(--primary) 18%, transparent);transition:transform .08s}
    .big{position:relative;width:112px;height:112px;border-radius:50%;border:none;cursor:pointer;background:var(--primary);color:var(--on-primary);display:flex;align-items:center;justify-content:center}
    .big.on{background:var(--error);color:var(--on-error)}`],
})
export class VoiceNotesScreen implements OnDestroy {
  nav = inject(Nav);
  private settings = inject(SettingsService);
  private studio = inject(StudioRepository);
  native = isNativeApp; langs = VOICE_LANGUAGES; device = deviceWord(); isIos = isIos;
  text = signal('');
  lang = computed(() => this.settings.settings().voiceLanguage);
  d = new Dictation(heard => this.text.set(this.text().trim() ? this.text().trimEnd() + ' ' + heard : heard));
  words = computed(() => plural(TextStats.words(this.text()), 'word'));
  hint = computed(() => {
    if (this.d.listening() && this.d.partial().trim()) return this.d.partial();
    if (this.d.listening()) return `Listening in ${voiceLanguageName(this.lang())}… tap to stop`;
    if (!this.text()) return 'Tap the microphone and speak. Your words appear below.';
    return 'Tap again to add more.';
  });
  problemText = computed(() => { const p = this.d.problem(); return p ? voiceProblemText(p, voiceLanguageName(this.d.language())) : ['', '']; });

  ngOnDestroy() { this.d.cancel(); }
  mic() { if (this.d.listening()) this.d.stop(); else this.d.start(this.lang()); }
  setLanguage(tag: string) { if (tag !== this.lang()) { this.d.cancel(); this.settings.setVoiceLanguage(tag); } }
  async copy() { await copyToClipboard(this.text()); }
  async saveIdea() {
    const t = this.text();
    await this.studio.saveIdea(newIdea({ type: 'STORY', title: t.slice(0, 40).split('\n')[0], content: t }));
    showToast('Saved to Ideas');
  }
}
