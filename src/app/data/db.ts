import Dexie, { liveQuery, Table } from 'dexie';
import { DestroyRef, inject, Signal, signal } from '@angular/core';
import {
  Character, CharacterStage, Dialogue, Idea, Movie, ProductionItem, Relationship, Scene, SceneCharacter, StorySectionRow, TimelineEvent, Universe,
  UniverseCharacter, UniverseMovie, WorldEntry,
} from './models';

/** A stored picture (posters, character photos, idea images, profile photo). */
export interface StoredImage { name: string; blob: Blob; }
/** Small key/value records (sync state, safety backups). */
export interface KV { key: string; value: any; }

/**
 * The on-device database (IndexedDB in the browser). Same tables as the app's SQLite database.
 * Everything stays on this device unless the user exports, backs up or turns on Google Drive sync.
 */
export class StoryDb extends Dexie {
  movies!: Table<Movie, number>;
  story_sections!: Table<StorySectionRow, number>;
  scenes!: Table<Scene, number>;
  characters!: Table<Character, number>;
  character_stages!: Table<CharacterStage, number>;
  scene_characters!: Table<SceneCharacter, [number, number]>;
  character_relationships!: Table<Relationship, number>;
  dialogues!: Table<Dialogue, number>;
  world_entries!: Table<WorldEntry, number>;
  timeline_events!: Table<TimelineEvent, number>;
  production_items!: Table<ProductionItem, number>;
  ideas!: Table<Idea, number>;
  universes!: Table<Universe, number>;
  universe_movies!: Table<UniverseMovie, [number, number]>;
  universe_characters!: Table<UniverseCharacter, [number, number]>;
  images!: Table<StoredImage, string>;
  kv!: Table<KV, string>;

  constructor(name = 'storycraft') {
    super(name);
    this.version(1).stores({
      movies: '++id, deletedAt, updatedAt',
      story_sections: '++id, movieId, &[movieId+section]',
      scenes: '++id, movieId',
      characters: '++id, movieId',
      character_stages: '++id, characterId',
      scene_characters: '[sceneId+characterId], sceneId, characterId',
      character_relationships: '++id, movieId, fromCharacterId, toCharacterId',
      dialogues: '++id, movieId, characterId, sceneId',
      world_entries: '++id, movieId',
      timeline_events: '++id, movieId',
      production_items: '++id, movieId',
      ideas: '++id, movieId, deletedAt',
      images: 'name',
      kv: 'key',
    });
    // 2.5.7: universes. New tables only; every existing record stays exactly as it was.
    this.version(2).stores({
      universes: '++id, updatedAt',
      universe_movies: '[universeId+movieId], universeId, movieId',
      universe_characters: '[universeId+characterId], universeId, characterId',
    });
  }

  /** All tables with story content (used for transactions and change watching). */
  get contentTables() {
    return [this.movies, this.story_sections, this.scenes, this.characters, this.character_stages, this.scene_characters,
      this.character_relationships, this.dialogues, this.world_entries, this.timeline_events, this.production_items, this.ideas,
      this.universes, this.universe_movies, this.universe_characters];
  }
}

export const db = new StoryDb();
(window as any).storyCraftDb = db;

/** Dexie needs ids to be absent (not 0) to number a new row. */
export function forInsert<T extends { id?: number }>(row: T): T {
  const r: any = { ...row };
  if (!r.id) delete r.id;
  return r;
}

/**
 * A signal that always holds the latest result of a database query, like Room's Flow.
 * Must be called in an injection context (constructor or field initialiser of a component).
 */
export function live<T>(query: () => Promise<T> | T, initial: T): Signal<T> {
  const s = signal<T>(initial);
  // Starts a moment later, so a component's inputs (such as the movie id) are set before the first read.
  let sub: { unsubscribe(): void } | null = null; let dead = false;
  queueMicrotask(() => { if (!dead) sub = liveQuery(query).subscribe({ next: v => s.set(v), error: e => console.error(e) }); });
  try { inject(DestroyRef).onDestroy(() => { dead = true; sub?.unsubscribe(); }); } catch { /* used outside a component: lives for the app */ }
  return s.asReadonly();
}
