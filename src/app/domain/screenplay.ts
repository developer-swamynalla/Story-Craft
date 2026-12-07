import { IntExt, Scene, ScriptElementType } from '../data/models';
import { uuid } from './utils';

export interface ScriptElement { id: string; type: ScriptElementType; text: string; }

export function newElement(type: ScriptElementType, text = ''): ScriptElement { return { id: uuid(), type, text }; }

export const ScriptCodec = {
  decode(raw: string | null | undefined): ScriptElement[] {
    if (!raw || !raw.trim()) return [];
    try {
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) throw new Error();
      return list.map((e: any) => ({ id: e.id ?? uuid(), type: e.type, text: e.text ?? '' }));
    } catch {
      // Never lose text: if the JSON is unreadable, keep it as a single action block.
      return [newElement('ACTION', raw)];
    }
  },
  encode(elements: ScriptElement[]): string { return JSON.stringify(elements.map(e => ({ id: e.id, type: e.type, text: e.text }))); },
};

export type LineKind = 'SCENE_NUMBER' | 'HEADING' | 'ACTION' | 'CHARACTER' | 'PARENTHETICAL' | 'DIALOGUE' | 'TRANSITION' | 'SHOT' | 'SPECIAL' | 'BLANK';
export interface ScreenplayLine { kind: LineKind; text: string; }

const PAGE_WIDTH = 60, DIALOGUE_INDENT = 10, DIALOGUE_WIDTH = 35, PAREN_INDENT = 15, PAREN_WIDTH = 25, CHARACTER_INDENT = 22;
const padStart = (s: string, n: number) => s.padStart(n);

export const ScreenplayFormatter = {
  sceneNumberLabel(n: number): string { return 'SCENE ' + String(n).padStart(2, '0'); },

  heading(scene: Scene): string {
    const loc = scene.location.trim().toUpperCase() || 'UNTITLED LOCATION';
    const flash = scene.isFlashback ? ' (FLASHBACK)' : '';
    return `${IntExt[scene.intExt] ?? 'INT.'} ${loc} – ${scene.timeOfDay}${flash}`;
  },

  sceneLines(scene: Scene, elements: ScriptElement[] = ScriptCodec.decode(scene.script)): ScreenplayLine[] {
    const out: ScreenplayLine[] = [];
    out.push({ kind: 'SCENE_NUMBER', text: ScreenplayFormatter.sceneNumberLabel(scene.sceneNumber) });
    out.push({ kind: 'BLANK', text: '' });
    out.push({ kind: 'HEADING', text: ScreenplayFormatter.heading(scene) });
    let previous: ScriptElementType | null = null;
    for (const e of elements) {
      const text = e.text.trim();
      if (!text) continue;
      const tight = (e.type === 'DIALOGUE' || e.type === 'PARENTHETICAL') &&
        (previous === 'CHARACTER' || previous === 'VOICE_OVER' || previous === 'PARENTHETICAL' || previous === 'DIALOGUE');
      if (!tight) out.push({ kind: 'BLANK', text: '' });
      switch (e.type) {
        case 'ACTION': out.push({ kind: 'ACTION', text }); break;
        case 'CHARACTER': out.push({ kind: 'CHARACTER', text: ScreenplayFormatter.characterCue(text) }); break;
        case 'VOICE_OVER': out.push({ kind: 'CHARACTER', text: ScreenplayFormatter.voiceOverCue(text) }); break;
        case 'PARENTHETICAL': out.push({ kind: 'PARENTHETICAL', text: ScreenplayFormatter.parenthetical(text) }); break;
        case 'DIALOGUE': out.push({ kind: 'DIALOGUE', text }); break;
        case 'TRANSITION': out.push({ kind: 'TRANSITION', text: ScreenplayFormatter.transition(text) }); break;
        case 'SHOT': out.push({ kind: 'SHOT', text: text.toUpperCase() }); break;
        default: out.push({ kind: 'SPECIAL', text: text.toUpperCase() });
      }
      previous = e.type;
    }
    return out;
  },

  characterCue(name: string): string { let n = name.trim(); if (n.endsWith(':')) n = n.slice(0, -1); return n.toUpperCase(); },
  voiceOverCue(name: string): string { const n = ScreenplayFormatter.characterCue(name); return n.includes('(V.O.)') ? n : `${n} (V.O.)`; },
  parenthetical(text: string): string { let t = text.trim(); if (t.startsWith('(')) t = t.slice(1); if (t.endsWith(')')) t = t.slice(0, -1); return `(${t})`; },
  transition(text: string): string { const t = text.trim().toUpperCase(); return (t.endsWith(':') || t.endsWith('.')) ? t : `${t}:`; },

  toPlainText(lines: ScreenplayLine[]): string {
    let s = '';
    for (const line of lines) {
      switch (line.kind) {
        case 'BLANK': s += '\n'; break;
        case 'SCENE_NUMBER': case 'HEADING': case 'SPECIAL': case 'SHOT': s += line.text + '\n'; break;
        case 'ACTION': for (const l of ScreenplayFormatter.wrap(line.text, PAGE_WIDTH)) s += l + '\n'; break;
        case 'CHARACTER': s += ' '.repeat(CHARACTER_INDENT) + line.text + '\n'; break;
        case 'PARENTHETICAL': for (const l of ScreenplayFormatter.wrap(line.text, PAREN_WIDTH)) s += ' '.repeat(PAREN_INDENT) + l + '\n'; break;
        case 'DIALOGUE': for (const l of ScreenplayFormatter.wrap(line.text, DIALOGUE_WIDTH)) s += ' '.repeat(DIALOGUE_INDENT) + l + '\n'; break;
        case 'TRANSITION': s += padStart(line.text, PAGE_WIDTH) + '\n'; break;
      }
    }
    return s;
  },

  screenplayText(title: string, author: string, scenes: Scene[]): string {
    let s = '\n';
    s += padStart(title.toUpperCase(), Math.floor((PAGE_WIDTH + title.length) / 2)) + '\n';
    if (author.trim()) { const by = `Written by ${author}`; s += '\n' + padStart(by, Math.floor((PAGE_WIDTH + by.length) / 2)) + '\n'; }
    s += '\n' + '='.repeat(PAGE_WIDTH) + '\n';
    for (const sc of scenes) s += '\n' + ScreenplayFormatter.toPlainText(ScreenplayFormatter.sceneLines(sc)) + '\n';
    s += padStart('THE END', Math.floor((PAGE_WIDTH + 7) / 2)) + '\n';
    return s;
  },

  /** Word wrap that keeps explicit line breaks and splits words longer than [width]. */
  wrap(text: string, width: number): string[] {
    const result: string[] = [];
    for (const paragraph of text.split('\n')) {
      if (!paragraph.trim()) { result.push(''); continue; }
      let line = '';
      for (let word of paragraph.trim().split(/\s+/)) {
        while (word.length > width) { if (line) { result.push(line); line = ''; } result.push(word.slice(0, width)); word = word.slice(width); }
        if (!line) line = word;
        else if (line.length + 1 + word.length <= width) line += ' ' + word;
        else { result.push(line); line = word; }
      }
      if (line) result.push(line);
    }
    return result;
  },

  /** Rough page estimate (~55 lines per screenplay page). */
  estimatePages(scenes: Scene[]): number {
    let lines = 0;
    for (const sc of scenes) lines += ScreenplayFormatter.toPlainText(ScreenplayFormatter.sceneLines(sc)).split('\n').length + 2;
    return lines / 55;
  },
};
