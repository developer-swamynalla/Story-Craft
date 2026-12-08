import { Injectable, signal } from '@angular/core';
import { registerPlugin } from '@capacitor/core';
import { deviceWord, isIos, isNativeApp } from '../platform/platform';

/** The Android app's voice typing (DictationPlugin.java), the same as the native Story Craft 2.4.0. */
export const NativeDictation = registerPlugin<any>('Dictation');
let activeNative: Dictation | null = null;
if (isNativeApp) {
  NativeDictation.addListener('state', (e: any) => activeNative?.onNativeState(e));
  NativeDictation.addListener('result', (e: any) => activeNative?.onNativeResult(e.text));
  NativeDictation.addListener('problem', (e: any) => activeNative?.problem.set(e.problem));
}

/** Languages offered for dictation, as BCP-47 tags. */
export const VOICE_LANGUAGES: [string, string][] = [
  ['en-IN', 'English (India)'], ['te-IN', 'Telugu'], ['hi-IN', 'Hindi'], ['ta-IN', 'Tamil'], ['kn-IN', 'Kannada'], ['ml-IN', 'Malayalam'],
  ['mr-IN', 'Marathi'], ['bn-IN', 'Bengali'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'],
];
export const voiceLanguageName = (tag: string) => VOICE_LANGUAGES.find(l => l[0] === tag)?.[1] ?? tag;

export type VoiceProblem = 'NO_SERVICE' | 'MIC_DENIED' | 'MIC_BLOCKED' | 'LANGUAGE' | 'NOTHING_HEARD' | 'BUSY' | 'AUDIO';

export function voiceProblemText(p: VoiceProblem, lang: string): [string, string] {
  if (isNativeApp) switch (p) {
    case 'NO_SERVICE': return ['Speech service not found', "Voice to text needs Google's speech service. Install or update the Google app from the Play Store, then try again."];
    case 'MIC_DENIED': return ['Microphone needed', `Allow the microphone so your ${deviceWord()}'s speech service can hear you. Story Craft never saves or sends your voice.`];
    case 'MIC_BLOCKED': return ['Microphone is turned off', 'The microphone permission is off for Story Craft. Open App settings, tap Permissions, then allow Microphone.'];
    case 'LANGUAGE': return [`${lang} speech isn't available right now`, `Your ${deviceWord()}'s speech service couldn't convert ${lang}. Check the internet connection, because ${lang} often works only online. To use it without internet, open the Google app, tap your profile photo, then Settings › Voice › Offline speech recognition, and download ${lang}.`];
    case 'NOTHING_HEARD': return ["Didn't catch that", `Nothing was heard. Tap the microphone and speak a little closer to the ${deviceWord()}.`];
    case 'BUSY': return ['Speech service is busy', 'Another app is using the speech service. Wait a moment and try again.'];
    case 'AUDIO': return ['Microphone is in use', 'Another app may be using the microphone, such as a call or recorder. Close it and try again.'];
  }
  const dev = deviceWord();
  switch (p) {
    case 'NO_SERVICE': if (isNativeApp) return ['Speech service not found', `Voice typing uses Google's speech service. Install or turn on the Google app (or "Speech Recognition and Synthesis by Google") from the Play Store, then try again.`];
      return ['Voice typing not available in this browser',
      isIos ? 'Open Story Craft in Safari on iPhone or iPad (iOS 14.5 or newer) to use voice typing, or use the microphone key on your keyboard.'
        : 'Voice to text needs Google Chrome or Microsoft Edge. Open Story Craft in Chrome, or use the microphone key on your keyboard.'];
    case 'MIC_DENIED': return ['Microphone needed', `Allow the microphone so your ${dev}'s speech service can hear you. Story Craft never saves or sends your voice.`];
    case 'MIC_BLOCKED': return ['Microphone is turned off', 'The microphone is blocked for this site. Tap the lock or settings icon next to the address, allow Microphone, then try again.'];
    case 'LANGUAGE': return [`${lang} speech isn't available right now`, `The browser's speech service couldn't convert ${lang}. Check the internet connection, because voice typing in the browser works only online.`];
    case 'NOTHING_HEARD': return ["Didn't catch that", `Nothing was heard. Tap the microphone and speak a little closer to the ${dev}.`];
    case 'BUSY': return ['Speech service is busy', 'Another tab or app is using the speech service. Wait a moment and try again.'];
    case 'AUDIO': return ['Microphone is in use', 'Another app may be using the microphone, such as a call or recorder. Close it and try again.'];
  }
}

/**
 * Voice to text through the browser's own speech service (Google's in Chrome, Apple's in Safari).
 * The app records nothing itself: the speech service listens and returns text.
 */
export class Dictation {
  readonly listening = signal(false);
  readonly partial = signal('');
  readonly level = signal(0);
  readonly problem = signal<VoiceProblem | null>(null);
  readonly language = signal('en-IN');
  private rec: any = null;
  private session = 0;
  private heardAny = false;
  private finalText = '';
  private audio: { ctx: AudioContext; stream: MediaStream; raf: number } | null = null;

  constructor(private onText: (text: string) => void) {}

  static get supported() { if (isNativeApp) return true; const w = window as any; return !!(w.SpeechRecognition || w.webkitSpeechRecognition); }

  start(tag: string) {
    this.cancel();
    // Speaking replaces typing: close the keyboard (the box keeps its cursor for where the words go).
    const a = document.activeElement as HTMLElement | null;
    if (a && (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a.isContentEditable)) a.blur();
    this.problem.set(null);
    this.language.set(tag);
    if (isNativeApp) { this.startNative(tag); return; }
    const W = window as any; const SR = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!SR) { this.problem.set('NO_SERVICE'); return; }
    const id = ++this.session;
    const rec = new SR();
    rec.lang = tag; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
    this.heardAny = false; this.finalText = '';
    rec.onresult = (e: any) => {
      if (id !== this.session) return;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) { const t = r[0].transcript.trim(); if (t) { this.heardAny = true; this.onText(t); } }
        else interim += r[0].transcript;
      }
      this.partial.set(interim.trim());
      if (interim.trim()) this.heardAny = true;
    };
    rec.onerror = (e: any) => {
      if (id !== this.session) return;
      const map: Record<string, VoiceProblem> = {
        'not-allowed': 'MIC_BLOCKED', 'service-not-allowed': 'MIC_BLOCKED', 'language-not-supported': 'LANGUAGE', 'network': 'LANGUAGE',
        'audio-capture': 'AUDIO', 'no-speech': 'NOTHING_HEARD', 'aborted': 'BUSY',
      };
      const p = map[e.error];
      if (p && !(p === 'BUSY' && !this.listening()) && !(p === 'NOTHING_HEARD' && this.heardAny)) this.problem.set(p);
      this.finish(id);
    };
    rec.onend = () => { if (id === this.session) this.finish(id); };
    try { rec.start(); } catch { this.problem.set('BUSY'); return; }
    this.rec = rec;
    this.listening.set(true);
    this.partial.set('');
    this.startLevel(id);
  }

  private finish(id: number) {
    if (id !== this.session) return;
    const p = this.partial();
    if (p) this.onText(p);
    this.partial.set('');
    this.listening.set(false);
    this.rec = null;
    this.stopLevel();
  }

  /** In the Android app: the phone's own speech service inside the app, exactly as in 2.4.0. */
  private startNative(tag: string) {
    activeNative = this;
    this.listening.set(true); this.partial.set('');
    NativeDictation.start({ language: tag }).catch(() => { this.listening.set(false); this.problem.set('NO_SERVICE'); });
  }
  onNativeState(e: { listening: boolean; partial: string; level: number }) {
    this.listening.set(e.listening); this.partial.set(e.partial ?? ''); this.level.set(e.level ?? 0);
  }
  onNativeResult(text: string) { if (text) this.onText(text); }
  openAppSettings() { NativeDictation.openAppSettings().catch(() => {}); }
  openSpeechHelp() { NativeDictation.openSpeechHelp().catch(() => {}); }
  /** Google's own speech screen (offered when a language can't be converted in the app). */
  useSystemScreen() { this.problem.set(null); activeNative = this; NativeDictation.useSystemScreen({ language: this.language() }).catch(() => {}); }

  /** Finish now and keep what was heard. */
  stop() {
    if (isNativeApp) { this.listening.set(false); this.level.set(0); NativeDictation.stop().catch(() => {}); return; }
    // Stop at once: keep the words heard so far instead of waiting for the speech service to wrap up.
    const p = this.partial();
    this.session++;
    try { this.rec?.abort(); } catch { /* already stopped */ }
    if (p) this.onText(p);
    this.rec = null; this.partial.set(''); this.listening.set(false); this.stopLevel();
  }
  cancel() {
    this.session++;
    if (isNativeApp) { if (activeNative === this) NativeDictation.cancel().catch(() => {}); this.partial.set(''); this.listening.set(false); this.level.set(0); return; }
    try { this.rec?.abort(); } catch { /* not running */ }
    this.rec = null; this.partial.set(''); this.listening.set(false); this.stopLevel();
  }

  /** A gentle pulse that follows the voice (from the microphone level). */
  private async startLevel(id: number) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (id !== this.session) { stream.getTracks().forEach(t => t.stop()); return; }
      const ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.frequencyBinCount);
      const tick = () => {
        an.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        this.level.set(Math.min(1, peak / 64));
        if (this.audio) this.audio.raf = requestAnimationFrame(tick);
      };
      this.audio = { ctx, stream, raf: requestAnimationFrame(tick) };
    } catch { /* level is decoration only */ }
  }
  private stopLevel() {
    if (!this.audio) return;
    cancelAnimationFrame(this.audio.raf); this.audio.stream.getTracks().forEach(t => t.stop()); this.audio.ctx.close().catch(() => {});
    this.audio = null; this.level.set(0);
  }
}

/** Joins two spoken pieces with a single space. */
export function joinSpoken(a: string, b: string): string {
  const x = a.trimEnd(), y = b.trim();
  if (!x) return y; if (!y) return x;
  return '.,!?;:'.includes(y[0]) ? x + y : `${x} ${y}`;
}

/** Puts [heard] into a text box at the cursor (replacing any selection), with sensible spaces around it. */
export function insertSpoken(value: string, selStart: number, selEnd: number, heard: string, singleLine: boolean): { text: string; cursor: number } {
  let words = heard.trim();
  if (singleLine) words = words.replace(/\n/g, ' ');
  if (!words) return { text: value, cursor: selEnd };
  const start = Math.max(0, Math.min(selStart, value.length)), end = Math.max(0, Math.min(selEnd, value.length));
  const before = value.slice(0, Math.min(start, end)), after = value.slice(Math.max(start, end));
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^\s/.test(after) && !'.,!?;:)'.includes(after[0]) ? ' ' : '';
  return { text: before + lead + words + trail + after, cursor: before.length + lead.length + words.length };
}

/**
 * Voice typing for long text boxes: tapping a box's mic opens one shared popup (in the app shell). The popup
 * returns the words, which the box puts in at its cursor.
 */
@Injectable({ providedIn: 'root' })
export class VoiceInputService {
  readonly target = signal<((text: string) => void) | null>(null);
  listen(onText: (text: string) => void) { this.target.set(onText); }
}
