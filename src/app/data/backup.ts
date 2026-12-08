import { Injectable, inject } from '@angular/core';
import JSZip from 'jszip';
import { db, forInsert } from './db';
import { ImageStore, imageName } from './images';
import { SettingsService } from './settings';
import {
  Character, CharacterStage, Dialogue, Idea, Movie, OMIT_WHEN_EMPTY, ordered, ProductionItem, Relationship, Scene, SceneCharacter, StorySectionRow, TimelineEvent,
  Universe, WorldEntry,
} from './models';
import { Dates } from '../domain/utils';
import { BackupFolder } from '../platform/backup-folder';

import { isNativeApp } from '../platform/platform';
/** Shown in Settings: the Android app shows its real version, the website adds "web". */
export const APP_VERSION = isNativeApp ? '2.5.14' : '2.5.14-web';
export const FORMAT = 'cinema-studio-backup';
export const ENTRY = 'cinema_studio_backup.json';
const AUTO_INTERVAL = 12 * 60 * 60 * 1000;

/** Everything that belongs to one movie, self-contained (same JSON as the phone app's backups). */
export interface MovieBundle {
  movie: Movie; story: StorySectionRow[]; scenes: Scene[]; sceneCharacters: SceneCharacter[]; characters: Character[]; relationships: Relationship[];
  characterStages: CharacterStage[]; dialogues: Dialogue[]; world: WorldEntry[]; timeline: TimelineEvent[]; production: ProductionItem[]; ideas: Idea[];
}
/**
 * A universe in a full backup (2.5.7+). Its movies and characters are named by their ids inside this same file, so
 * they connect to the restored copies. Older versions of the app ignore this part.
 */
export interface UniverseBundle { universe: Universe; movies: { movieId: number; position: number }[]; characters: number[]; }
export interface BackupFile {
  format: string; formatVersion: number; kind: 'project' | 'full'; createdAt: number; appVersion: string; movies: MovieBundle[]; looseIdeas: Idea[];
  universes?: UniverseBundle[];
  /** Picture file name -> Base64 bytes, so posters and photos travel with the backup. */
  images: Record<string, string>;
}
export interface ImportResult { movies: number; ideas: number; titles: string[]; }
export interface SnapshotFile { key: string; name: string; modifiedAt: number; }

function toB64(bytes: Uint8Array): string { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
function fromB64(b64: string): Uint8Array { const s = atob(b64.replace(/\s/g, '')); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }

/** Drops null fields (the app writes backups without them) and keeps the app's field order. */
function clean(table: string, row: any): any {
  const o = ordered(table, row); for (const k of Object.keys(o)) if (o[k] === null) delete o[k];
  for (const k of OMIT_WHEN_EMPTY[table] ?? []) if (o[k] === '' || o[k] == null) delete o[k];
  return o;
}

/**
 * Backups are plain, documented JSON (optionally zipped), the same files the phone app makes, so the stories are
 * never locked in and move freely between the phone, the iPad and this web app. Importing never overwrites.
 */
@Injectable({ providedIn: 'root' })
export class BackupRepository {
  private images = inject(ImageStore);
  private settings = inject(SettingsService);

  async bundle(movieId: number): Promise<MovieBundle | null> {
    const movie = await db.movies.get(movieId);
    if (!movie) return null;
    const scenes = (await db.scenes.where('movieId').equals(movieId).toArray()).sort((a, b) => a.position - b.position || a.id - b.id);
    const characters = (await db.characters.where('movieId').equals(movieId).toArray()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    return {
      movie,
      story: await db.story_sections.where('movieId').equals(movieId).toArray(),
      scenes,
      sceneCharacters: await db.scene_characters.where('sceneId').anyOf(scenes.map(s => s.id)).toArray(),
      characters,
      relationships: await db.character_relationships.where('movieId').equals(movieId).toArray(),
      characterStages: (await db.character_stages.where('characterId').anyOf(characters.map(c => c.id)).toArray())
        .sort((a, b) => a.characterId - b.characterId || a.sortOrder - b.sortOrder || a.id - b.id),
      dialogues: (await db.dialogues.where('movieId').equals(movieId).toArray()).sort((a, b) => a.createdAt - b.createdAt),
      world: await db.world_entries.where('movieId').equals(movieId).toArray(),
      timeline: (await db.timeline_events.where('movieId').equals(movieId).toArray()).sort((a, b) => a.position - b.position || a.id - b.id),
      production: await db.production_items.where('movieId').equals(movieId).toArray(),
      ideas: (await db.ideas.toArray()).filter(i => i.movieId === movieId && i.deletedAt == null),
    };
  }

  private async collectImages(bundles: MovieBundle[], extra: string[] = []): Promise<Record<string, string>> {
    const paths = new Set<string>();
    for (const b of bundles) {
      if (b.movie.posterPath) paths.add(b.movie.posterPath);
      b.characters.forEach(c => c.photoPath && paths.add(c.photoPath));
      b.characterStages.forEach(c => c.photoPath && paths.add(c.photoPath));
      b.ideas.forEach(i => i.imagePath && paths.add(i.imagePath));
    }
    extra.forEach(p => paths.add(p));
    const out: Record<string, string> = {};
    for (const p of paths) { const bytes = await this.images.readBytes(p); if (bytes) out[imageName(p)] = toB64(bytes); }
    return out;
  }

  async projectBackup(movieId: number): Promise<BackupFile | null> {
    const b = await this.bundle(movieId);
    if (!b) return null;
    return { format: FORMAT, formatVersion: 1, kind: 'project', createdAt: Date.now(), appVersion: APP_VERSION, movies: [b], looseIdeas: [], images: await this.collectImages([b]) };
  }

  async fullBackup(): Promise<BackupFile> {
    const active = (await db.movies.toArray()).filter(m => m.deletedAt == null).sort((a, b) => b.updatedAt - a.updatedAt);
    const all: MovieBundle[] = [];
    for (const m of active) { const b = await this.bundle(m.id); if (b) all.push(b); }
    const ids = new Set(all.map(b => b.movie.id));
    const loose = (await db.ideas.toArray()).filter(i => i.deletedAt == null && (i.movieId == null || !ids.has(i.movieId)));
    const charIds = new Set(all.flatMap(b => b.characters.map(c => c.id)));
    const universes: UniverseBundle[] = [];
    for (const u of await db.universes.toArray()) {
      universes.push({
        universe: u,
        movies: (await db.universe_movies.where('universeId').equals(u.id).toArray()).filter(l => ids.has(l.movieId)).sort((a, b) => a.position - b.position)
          .map(l => ({ movieId: l.movieId, position: l.position })),
        characters: (await db.universe_characters.where('universeId').equals(u.id).toArray()).filter(l => charIds.has(l.characterId)).map(l => l.characterId),
      });
    }
    return {
      format: FORMAT, formatVersion: 1, kind: 'full', createdAt: Date.now(), appVersion: APP_VERSION, movies: all, looseIdeas: loose, universes,
      images: await this.collectImages(all, [...loose.map(i => i.imagePath), ...universes.map(u => u.universe.coverPath)].filter(Boolean) as string[]),
    };
  }

  /** The backup as the app writes it: pretty JSON in the same field order. */
  encode(file: BackupFile): string {
    const out = {
      format: file.format, formatVersion: file.formatVersion, kind: file.kind, createdAt: file.createdAt, appVersion: file.appVersion,
      movies: file.movies.map(b => ({
        movie: clean('movies', b.movie), story: b.story.map(r => clean('story', r)), scenes: b.scenes.map(r => clean('scenes', r)),
        sceneCharacters: b.sceneCharacters.map(r => clean('scene_characters', r)), characters: b.characters.map(r => clean('characters', r)),
        relationships: b.relationships.map(r => clean('relationships', r)), characterStages: b.characterStages.map(r => clean('character_stages', r)),
        dialogues: b.dialogues.map(r => clean('dialogues', r)), world: b.world.map(r => clean('world', r)), timeline: b.timeline.map(r => clean('timeline', r)),
        production: b.production.map(r => clean('production', r)), ideas: b.ideas.map(r => clean('ideas', r)),
      })),
      looseIdeas: file.looseIdeas.map(r => clean('ideas', r)),
      // Only written when there are universes, so other backups stay exactly as before.
      ...(file.universes?.length ? { universes: file.universes.map(u => ({ universe: clean('universes', u.universe), movies: u.movies, characters: u.characters })) } : {}),
      images: file.images,
    };
    return JSON.stringify(out, null, 4);
  }

  jsonBlob(file: BackupFile): Blob { return new Blob([this.encode(file)], { type: 'application/json' }); }
  async zipBlob(file: BackupFile): Promise<Blob> {
    const zip = new JSZip();
    zip.file(ENTRY, this.encode(file));
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/zip' });
  }

  // ---------------- Safety snapshots (kept inside the app) ----------------

  async writeSafetySnapshot(): Promise<void> {
    const name = `before_restore_${Dates.fileStamp()}.zip`;
    const blob = await this.zipBlob(await this.fullBackup());
    await db.kv.put({ key: 'snapshot:' + Date.now(), value: { name, blob, at: Date.now() } });
    const all = await this.safetySnapshots();
    for (const s of all.slice(5)) await db.kv.delete(s.key);
  }
  async safetySnapshots(): Promise<SnapshotFile[]> {
    const rows = await db.kv.where('key').startsWith('snapshot:').toArray();
    return rows.map(r => ({ key: r.key, name: r.value.name, modifiedAt: r.value.at })).sort((a, b) => b.modifiedAt - a.modifiedAt);
  }
  async snapshotBlob(key: string): Promise<Blob | null> { return (await db.kv.get(key))?.value?.blob ?? null; }

  /** Automatic backup into a folder the user picked. Keeps the newest 7. */
  async runAutoBackupIfDue(force = false): Promise<boolean> {
    const s = this.settings.current();
    if (!s.autoBackupEnabled || !s.autoBackupUri) return false;
    if (!force && Date.now() - s.lastAutoBackup < AUTO_INTERVAL) return false;
    if ((await db.movies.toArray()).filter(m => m.deletedAt == null).length === 0) return false;
    try {
      const ok = await BackupFolder.write(`StoryCraft_auto_${Dates.fileStamp()}.zip`, await this.zipBlob(await this.fullBackup()));
      if (!ok) return false;
      await BackupFolder.prune(['StoryCraft_auto_', 'CinemaStudio_auto_'], 7);
      this.settings.setLastAutoBackup(Date.now());
      return true;
    } catch { return false; }
  }

  // ---------------- Reading / importing ----------------

  async read(blob: Blob): Promise<BackupFile> {
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    let text: string;
    if (head[0] === 0x50 && head[1] === 0x4B) {
      const zip = await JSZip.loadAsync(blob);
      const entry = Object.values(zip.files).find(f => f.name.endsWith('.json'));
      if (!entry) throw new Error('The ZIP file does not contain a Story Craft backup.');
      text = await entry.async('string');
    } else text = await blob.text();
    let file: any;
    try { file = JSON.parse(text); } catch { throw new Error('This file is not a Story Craft backup.'); }
    if (file?.format !== FORMAT) throw new Error('This file is not a Story Craft backup.');
    if ((file.formatVersion ?? 1) > 1) throw new Error('This backup was made by a newer version of Story Craft.');
    const b = (x: any): MovieBundle => ({
      movie: ordered('movies', x.movie), story: (x.story ?? []).map((r: any) => ordered('story', r)), scenes: (x.scenes ?? []).map((r: any) => ordered('scenes', r)),
      sceneCharacters: x.sceneCharacters ?? [], characters: (x.characters ?? []).map((r: any) => ordered('characters', r)),
      relationships: (x.relationships ?? []).map((r: any) => ordered('relationships', r)), characterStages: (x.characterStages ?? []).map((r: any) => ordered('character_stages', r)),
      dialogues: (x.dialogues ?? []).map((r: any) => ordered('dialogues', r)), world: (x.world ?? []).map((r: any) => ordered('world', r)),
      timeline: (x.timeline ?? []).map((r: any) => ordered('timeline', r)), production: (x.production ?? []).map((r: any) => ordered('production', r)),
      ideas: (x.ideas ?? []).map((r: any) => ordered('ideas', r)),
    });
    return {
      format: FORMAT, formatVersion: file.formatVersion ?? 1, kind: file.kind ?? 'project', createdAt: file.createdAt ?? Date.now(), appVersion: file.appVersion ?? '',
      movies: (file.movies ?? []).map(b), looseIdeas: (file.looseIdeas ?? []).map((r: any) => ordered('ideas', r)), images: file.images ?? {},
      universes: Array.isArray(file.universes) ? file.universes.filter((u: any) => u?.universe).map((u: any): UniverseBundle => ({
        universe: ordered('universes', u.universe),
        movies: (Array.isArray(u.movies) ? u.movies : []).filter((m: any) => typeof m?.movieId === 'number').map((m: any) => ({ movieId: m.movieId, position: Number(m.position) || 0 })),
        characters: (Array.isArray(u.characters) ? u.characters : []).filter((c: any) => typeof c === 'number'),
      })) : [],
    };
  }

  /**
   * Imports a backup. With [replaceAll] the current library is moved to the Trash first (not erased), after a
   * safety snapshot is written, so even a mistaken restore can be undone.
   */
  async import(file: BackupFile, replaceAll: boolean): Promise<ImportResult> {
    if (replaceAll) await this.writeSafetySnapshot();
    const imageMap = new Map<string, string>();
    for (const [name, b64] of Object.entries(file.images)) {
      try { imageMap.set(name, await this.images.writeNew(name, fromB64(b64))); } catch { /* skip a broken picture */ }
    }
    const img = (p: string | null) => (p ? imageMap.get(imageName(p)) ?? null : null);
    const titles: string[] = [];
    let ideaCount = 0;
    const movieMap = new Map<number, number>(), charMap = new Map<number, number>();
    await db.transaction('rw', db.contentTables, async () => {
      if (replaceAll) { const t = Date.now(); for (const m of await db.movies.toArray()) if (m.deletedAt == null) await db.movies.update(m.id, { deletedAt: t }); }
      const existing = new Set((await db.movies.toArray()).filter(m => m.deletedAt == null).map(m => m.title.toLowerCase()));
      for (const b of file.movies) {
        let title = b.movie.title;
        if (existing.has(title.toLowerCase())) title = `${title} (Restored ${Dates.date(file.createdAt)})`;
        existing.add(title.toLowerCase());
        // The logline field is gone (2.5.8): its text moves to the start of the story concept.
        const ll = (b.movie.logline ?? '').trim(), concept = ll ? (b.movie.concept?.trim() ? `${ll}\n\n${b.movie.concept}` : ll) : b.movie.concept;
        const movieId = await db.movies.add(forInsert({ ...b.movie, id: 0, title, concept, logline: '', posterPath: img(b.movie.posterPath), deletedAt: null }));
        movieMap.set(b.movie.id, movieId);
        titles.push(title);
        for (const s of b.story) await db.story_sections.put(forInsert({ ...s, id: 0, movieId }));
        const chars = new Map<number, number>();
        for (const c of b.characters) { const nc = await db.characters.add(forInsert({ ...c, id: 0, movieId, photoPath: img(c.photoPath) })); chars.set(c.id, nc); charMap.set(c.id, nc); }
        for (const st of b.characterStages) { const c = chars.get(st.characterId); if (c) await db.character_stages.add(forInsert({ ...st, id: 0, characterId: c, photoPath: img(st.photoPath) })); }
        const scenes = new Map<number, number>();
        for (const s of b.scenes) scenes.set(s.id, await db.scenes.add(forInsert({ ...s, id: 0, movieId })));
        for (const sc of b.sceneCharacters) { const s = scenes.get(sc.sceneId), c = chars.get(sc.characterId); if (s && c) await db.scene_characters.put({ sceneId: s, characterId: c }); }
        for (const r of b.relationships) {
          const f = chars.get(r.fromCharacterId), t = chars.get(r.toCharacterId);
          if (f && t) await db.character_relationships.add(forInsert({ ...r, id: 0, movieId, fromCharacterId: f, toCharacterId: t }));
        }
        for (const d of b.dialogues) await db.dialogues.add(forInsert({
          ...d, id: 0, movieId, characterId: d.characterId != null ? chars.get(d.characterId) ?? null : null, sceneId: d.sceneId != null ? scenes.get(d.sceneId) ?? null : null,
        }));
        for (const w of b.world) await db.world_entries.add(forInsert({ ...w, id: 0, movieId }));
        for (const e of b.timeline) await db.timeline_events.add(forInsert({ ...e, id: 0, movieId }));
        for (const p of b.production) await db.production_items.add(forInsert({ ...p, id: 0, movieId }));
        for (const i of b.ideas) { await db.ideas.add(forInsert({ ...i, id: 0, movieId, imagePath: img(i.imagePath) })); ideaCount++; }
      }
      for (const i of file.looseIdeas) { await db.ideas.add(forInsert({ ...i, id: 0, movieId: null, imagePath: img(i.imagePath), deletedAt: null })); ideaCount++; }
      // Universes join a universe of the same name if there is one (no duplicates), and connect the restored copies.
      const byName = new Map((await db.universes.toArray()).map(u => [u.name.trim().toLowerCase(), u.id]));
      for (const ub of file.universes ?? []) {
        const key = ub.universe.name.trim().toLowerCase();
        let uid = byName.get(key);
        if (uid == null) { uid = await db.universes.add(forInsert({ ...ub.universe, id: 0, coverPath: img(ub.universe.coverPath) })); byName.set(key, uid); }
        const have = await db.universe_movies.where('universeId').equals(uid).toArray();
        let pos = Math.max(-1, ...have.map(l => l.position));
        const linked = new Set(have.map(l => l.movieId));
        for (const m of [...ub.movies].sort((a, b) => a.position - b.position)) {
          const id = movieMap.get(m.movieId);
          if (id != null && !linked.has(id)) { linked.add(id); await db.universe_movies.put({ universeId: uid, movieId: id, position: ++pos, addedAt: Date.now() }); }
        }
        for (const c of ub.characters) {
          const id = charMap.get(c);
          if (id != null) await db.universe_characters.put({ universeId: uid, characterId: id, addedAt: Date.now() });
        }
      }
    });
    return { movies: file.movies.length, ideas: ideaCount, titles };
  }
}
