import { Injectable } from '@angular/core';
import { db } from './db';
import { DialogueCategory } from './models';
import { partLabel } from '../domain/formats';
import { ScreenplayFormatter, ScriptCodec } from '../domain/screenplay';

export const SearchKinds = {
  MOVIE: 'Movies', STORY: 'Story', SCREENPLAY: 'Screenplay & Scenes', CHARACTER: 'Characters', DIALOGUE: 'Dialogues', WORLD: 'World Building',
  IDEA: 'Ideas', NOTES: 'Director Notes',
} as const;
export type SearchKind = keyof typeof SearchKinds;

/** Where tapping a result should take the user (an app route). */
export interface SearchResult { kind: SearchKind; title: string; movieTitle: string | null; snippet: string; route: any[]; query?: any; }

/** A short excerpt around the first match. */
export function snippet(text: string, q: string, radius = 60): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const i = clean.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return clean.slice(0, radius * 2);
  const start = Math.max(0, i - radius), end = Math.min(clean.length, i + q.length + radius);
  return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
}

@Injectable({ providedIn: 'root' })
export class SearchRepository {
  async search(query: string): Promise<SearchResult[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    const p = q.replace(/[%_]/g, '').toLowerCase();
    const has = (...vals: (string | null | undefined)[]) => vals.some(v => (v ?? '').toLowerCase().includes(p));
    const movies = (await db.movies.toArray()).filter(m => m.deletedAt == null);
    const titles = new Map(movies.map(m => [m.id, m.title]));
    const byId = new Map(movies.map(m => [m.id, m]));
    const out: SearchResult[] = [];
    for (const m of movies.filter(m => has(m.title, m.alternativeTitle, m.logline, m.concept, m.shortSynopsis, m.detailedSynopsis, m.theme, m.genre, m.tags)).slice(0, 50))
      out.push({ kind: 'MOVIE', title: m.title, movieTitle: null, snippet: snippet([m.logline, m.concept, m.shortSynopsis, m.detailedSynopsis, m.genre, m.tags].filter(x => x?.trim()).join(' · '), q), route: ['/movie', m.id] });
    for (const s of (await db.story_sections.toArray()).filter(s => titles.has(s.movieId) && has(s.content)).slice(0, 100))
      out.push({ kind: 'STORY', title: partLabel(byId.get(s.movieId), s.section), movieTitle: titles.get(s.movieId)!, snippet: snippet(s.content, q), route: ['/story', s.movieId, s.section] });
    for (const s of (await db.scenes.toArray()).filter(s => titles.has(s.movieId) && has(s.title, s.location, s.description, s.action, s.dialogueNotes, s.emotionalTone,
      s.purpose, s.continuityNotes, s.directorNotes, s.script)).slice(0, 100)) {
      const scriptText = ScriptCodec.decode(s.script).map(e => e.text).join(' ');
      const all = [s.title, s.location, s.description, s.action, s.dialogueNotes, s.purpose, s.emotionalTone, s.continuityNotes, s.directorNotes, scriptText].filter(x => x?.trim()).join(' · ');
      out.push({ kind: 'SCREENPLAY', title: ScreenplayFormatter.sceneNumberLabel(s.sceneNumber) + (s.title.trim() ? ` · ${s.title}` : ''), movieTitle: titles.get(s.movieId)!,
        snippet: snippet(all, q), route: ['/sceneScript', s.id] });
    }
    for (const c of (await db.characters.toArray()).filter(c => titles.has(c.movieId) && has(c.name, c.occupation, c.personality, c.background, c.appearance, c.goals,
      c.secrets, c.arc, c.directorNotes, c.importantDialogues)).slice(0, 100)) {
      const all = [c.name, c.occupation, c.personality, c.background, c.appearance, c.goals, c.secrets, c.arc, c.importantDialogues, c.directorNotes].filter(x => x?.trim()).join(' · ');
      out.push({ kind: 'CHARACTER', title: c.name, movieTitle: titles.get(c.movieId)!, snippet: snippet(all, q), route: ['/character', c.id] });
    }
    for (const d of (await db.dialogues.toArray()).filter(d => titles.has(d.movieId) && has(d.text, d.context)).slice(0, 100))
      out.push({ kind: 'DIALOGUE', title: DialogueCategory[d.category] + ' dialogue', movieTitle: titles.get(d.movieId)!, snippet: snippet(d.text + ' · ' + d.context, q),
        route: ['/movie', d.movieId], query: { tab: 'DIALOGUES' } });
    for (const w of (await db.world_entries.toArray()).filter(w => titles.has(w.movieId) && has(w.title, w.content)).slice(0, 100))
      out.push({ kind: 'WORLD', title: w.title, movieTitle: titles.get(w.movieId)!, snippet: snippet(w.content, q), route: ['/movie', w.movieId], query: { tab: 'WORLD' } });
    for (const i of (await db.ideas.toArray()).filter(i => i.deletedAt == null && has(i.title, i.content, i.tags)).slice(0, 100))
      out.push({ kind: 'IDEA', title: i.title, movieTitle: i.movieId != null ? titles.get(i.movieId) ?? null : null, snippet: snippet(i.content, q), route: ['/idea', i.id] });
    for (const m of movies.filter(m => has(m.directorNotes)).slice(0, 50))
      out.push({ kind: 'NOTES', title: 'Director notes', movieTitle: m.title, snippet: snippet(m.directorNotes, q), route: ['/movie', m.id] });
    return out;
  }
}
