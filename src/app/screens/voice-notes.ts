import { Component, computed, inject, OnDestroy, output, signal } from '@angular/core';
import { newIdea } from '../data/models';
import { SettingsService } from '../data/settings';
import { StudioRepository } from '../data/studio';
import { plural, TextStats } from '../domain/utils';
import { copyToClipboard, deviceWord, isIos, isNativeApp, showToast } from '../platform/platform';
import { AutosizeDirective, Dialog, EnglishLettersButton, ScValue, Sheet } from '../ui/common';
import { Dictation, joinSpoken, VOICE_LANGUAGES, voiceLanguageName, voiceProblemText } from '../voice/dictation';

/**
 * Voice to text, as a bottom sheet (opened from Home): pick the language, tap the big mic to start and again to
 * stop, see the words as they come, then copy them or keep them as an idea.
 */
@Component({
  selector: 'sc-voice-notes', standalone: true, imports: [AutosizeDirective, EnglishLettersButton, Dialog, ScValue, Sheet],
  template: `<sc-sheet [tall]="true" (dismiss)="close()">
    <div class="s-title">Voice to text</div>
    <div class="vbody">
      <div class="lbl">Speak in</div>
      <div class="chip-row langs" role="radiogroup" aria-label="Language">
        @for (l of langs; track l[0]) {
          <button class="chip" role="radio" [class.selected-strong]="l[0] === lang()" [attr.aria-checked]="l[0] === lang()" (click)="setLanguage(l[0])">{{l[1]}}</button>
        }
      </div>
      <div class="microw">
        <div class="micbox">
          @if (d.listening()) { <div class="ring" [style.transform]="'scale(' + (1 + d.level() * .35) + ')'"></div> }
          <button class="big" [class.on]="d.listening()" [attr.aria-pressed]="d.listening()" [attr.aria-label]="d.listening() ? 'Stop listening' : 'Start listening'" (click)="mic()">
            <span class="mi" style="font-size:40px">{{d.listening() ? 'stop' : 'mic'}}</span></button>
        </div>
        <div class="col grow" style="min-width:0">
          <div class="state" [class.on]="d.listening()"><span class="dot"></span>{{d.listening() ? 'Mic on · listening' : 'Mic off'}}</div>
          <div class="body-small c-variant">{{hint()}}</div>
        </div>
      </div>
      <div class="textbox" [class.live]="d.listening()">
        @if (d.listening()) {
          <div class="livetext">{{shown()}}@if (!shown()) {<span class="c-variant">Start speaking…</span>}</div>
        } @else {
          <textarea [autosize]="5" [scValue]="text()" (input)="text.set($any($event.target).value)" placeholder="Your words appear here. You can edit them." aria-label="Converted text"></textarea>
        }
      </div>
      <div class="row gap-8" style="justify-content:space-between">
        <span class="body-small c-variant">{{words()}}</span>
        @if (!d.listening() && text()) { <sc-english-letters [text]="text()" (changed)="text.set($event)" /> }
      </div>
      <div class="body-small c-variant">@if (native) {Your {{device}}'s speech service (Google) converts the speech. Story Craft never saves or sends your voice.} @else {Your {{device}}'s browser speech service ({{isIos ? 'Apple' : 'Google'}}) converts the speech. Story Craft never saves your voice.}</div>
    </div>
    <div class="vfoot">
      <button class="btn outlined" [disabled]="!text() || d.listening()" (click)="text.set('')" aria-label="Clear"><span class="mi mo s18">delete_outline</span></button>
      <button class="btn outlined grow" [disabled]="!text().trim() || d.listening()" (click)="copy()"><span class="mi mo s18">content_copy</span>Copy</button>
      <button class="btn filled grow" [disabled]="!text().trim() || d.listening()" (click)="saveIdea()"><span class="mi mo s18">lightbulb</span>Save as idea</button>
    </div>
  </sc-sheet>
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
  styles: [`.vbody{flex:1 1 auto;min-height:0;overflow-y:auto;padding:14px 20px 8px 20px;display:flex;flex-direction:column;gap:12px;overscroll-behavior:contain}
    .lbl{font-size:.75rem;font-weight:600;color:var(--on-surface-variant);text-transform:uppercase;letter-spacing:.04em}
    .langs{padding:0;margin:-4px 0 0 0}
    .microw{display:flex;align-items:center;gap:16px}
    .micbox{width:96px;height:96px;display:flex;align-items:center;justify-content:center;position:relative;flex:none}
    .ring{position:absolute;width:84px;height:84px;border-radius:50%;background:color-mix(in srgb, var(--error) 22%, transparent);transition:transform .08s}
    .big{position:relative;width:84px;height:84px;border-radius:50%;border:none;cursor:pointer;background:var(--primary);color:var(--on-primary);display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,.18);transition:background-color .15s}
    .big.on{background:var(--error);color:var(--on-error,#fff)}
    .state{display:flex;align-items:center;gap:8px;font-weight:600;font-size:1rem;color:var(--on-surface-variant);margin-bottom:2px}
    .state .dot{width:10px;height:10px;border-radius:50%;background:var(--outline)}
    .state.on{color:var(--error)} .state.on .dot{background:var(--error);animation:blink 1s infinite}
    @keyframes blink{50%{opacity:.3}}
    .textbox{border:1px solid var(--outline-variant-strong);border-radius:14px;padding:12px 14px;min-height:140px;background:var(--background)}
    .textbox.live{border-color:var(--error)}
    .textbox textarea{width:100%;border:none;outline:none;background:transparent;resize:none;font-size:1rem;line-height:1.5rem;color:var(--on-surface);padding:0;display:block}
    .livetext{font-size:1rem;line-height:1.5rem;color:var(--on-surface);white-space:pre-wrap}
    .vfoot{flex:none;display:flex;gap:10px;padding:12px 20px 0 20px;border-top:1px solid var(--outline-variant)}
    .vfoot .btn{height:48px;border-radius:12px;justify-content:center}`],
})
export class VoiceNotesSheet implements OnDestroy {
  dismiss = output<void>();
  private settings = inject(SettingsService);
  private studio = inject(StudioRepository);
  native = isNativeApp; langs = VOICE_LANGUAGES; device = deviceWord(); isIos = isIos;
  text = signal('');
  lang = computed(() => this.settings.settings().voiceLanguage);
  d = new Dictation(heard => this.text.set(joinSpoken(this.text(), heard)));
  words = computed(() => plural(TextStats.words(this.text()), 'word'));
  shown = computed(() => joinSpoken(this.text(), this.d.listening() ? this.d.partial() : ''));
  hint = computed(() => {
    const name = voiceLanguageName(this.lang());
    if (this.d.listening()) return `Speak in ${name}. Pauses are fine. Tap the red button to stop.`;
    if (!this.text()) return `Tap the green mic and speak in ${name}.`;
    return 'Tap the mic to add more.';
  });
  problemText = computed(() => { const p = this.d.problem(); return p ? voiceProblemText(p, voiceLanguageName(this.d.language())) : ['', '']; });

  ngOnDestroy() { this.d.cancel(); }
  close() { this.d.cancel(); this.dismiss.emit(); }
  mic() { if (this.d.listening()) this.d.stop(); else this.d.start(this.lang()); }
  setLanguage(tag: string) { if (tag !== this.lang()) { this.d.cancel(); this.settings.setVoiceLanguage(tag); } }
  async copy() { await copyToClipboard(this.text()); }
  async saveIdea() {
    const t = this.text();
    await this.studio.saveIdea(newIdea({ type: 'STORY', title: t.slice(0, 40).split('\n')[0], content: t }));
    showToast('Saved to Ideas');
  }
}
