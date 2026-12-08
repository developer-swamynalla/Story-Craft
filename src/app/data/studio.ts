import { Injectable, inject } from '@angular/core';
import { db, forInsert } from './db';
import { ImageStore } from './images';
import {
  Character, CharacterCategory, CharacterStage, Dialogue, Idea, inDevelopment, KIND_STAGE, Movie, newCharacter, newIdea, newMovie, newScene, newStage,
  newUniverse, now, ProductionItem, Relationship, Scene, StorySection, TimelineEvent, Universe, UniverseCharacter, UniverseMovie, WorldEntry,
} from './models';
import { ScriptCodec, ScriptElement } from '../domain/screenplay';

export interface DashboardStats { totalMovies: number; inDevelopment: number; completed: number; characters: number; scenes: number; }

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/**
 * Single source of truth for all movie-workspace data. Writes that touch more than one row run in one
 * database transaction, and every content write bumps the movie's updatedAt.
 */
@Injectable({ providedIn: 'root' })
export class StudioRepository {
  private images = inject(ImageStore);

  private async touch(movieId: number) { await db.movies.update(movieId, { updatedAt: now() }); }
  private tx<T>(fn: () => Promise<T>): Promise<T> { return db.transaction('rw', db.contentTables, fn); }

  // ---------- Movies ----------
  async activeMovies(): Promise<Movie[]> {
    return (await db.movies.toArray()).filter(m => m.deletedAt == null).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async trashMovies(): Promise<Movie[]> {
    return (await db.movies.toArray()).filter(m => m.deletedAt != null).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
  }
  getMovie(id: number) { return db.movies.get(id); }
  async lastOpened(): Promise<Movie | null> {
    const l = (await this.activeMovies()).filter(m => m.lastOpenedAt > 0).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    return l[0] ?? null;
  }
  async stats(): Promise<DashboardStats> {
    const list = await this.activeMovies();
    const ids = new Set(list.map(m => m.id));
    const chars = (await db.characters.toArray()).filter(c => ids.has(c.movieId)).length;
    const scenes = (await db.scenes.toArray()).filter(s => ids.has(s.movieId)).length;
    return { totalMovies: list.length, inDevelopment: list.filter(m => inDevelopment(m.status)).length, completed: list.filter(m => m.status === 'COMPLETED').length, characters: chars, scenes };
  }

  async createMovie(title: string, genre = '', logline = '', concept = '', extra: Partial<Movie> = {}): Promise<number> {
    return db.movies.add(forInsert(newMovie({ ...extra, title: title.trim() || 'Untitled Movie', genre, logline, concept })));
  }
  /**
   * The logline field was removed in 2.5.8. Text written there (in older versions, or synced from a device still on
   * one) moves to the start of the story concept, so nothing typed is ever lost. Runs on start and after a restore.
   */
  async foldLoglines(): Promise<number> {
    const list = (await db.movies.toArray()).filter(m => m.logline?.trim());
    for (const m of list) {
      const concept = m.concept.trim() ? `${m.logline.trim()}\n\n${m.concept}` : m.logline.trim();
      await db.movies.update(m.id, { concept, logline: '', updatedAt: now() });
    }
    return list.length;
  }
  async updateMovie(m: Movie) { await db.movies.put({ ...m, updatedAt: now() }); }
  async setFavorite(id: number, fav: boolean) { await db.movies.update(id, { isFavorite: fav }); }
  async markOpened(id: number) { await db.movies.update(id, { lastOpenedAt: now() }); }
  async moveToTrash(id: number) { await db.movies.update(id, { deletedAt: now() }); }
  async restoreFromTrash(id: number) { await db.movies.update(id, { deletedAt: null, updatedAt: now() }); }

  /** Removes everything that belongs to a movie (like SQLite's CASCADE). */
  async cascadeDeleteMovie(id: number) {
    const sceneIds = await db.scenes.where('movieId').equals(id).primaryKeys();
    const charIds = await db.characters.where('movieId').equals(id).primaryKeys();
    await db.scene_characters.where('sceneId').anyOf(sceneIds).delete();
    await db.scene_characters.where('characterId').anyOf(charIds).delete();
    // Universe links go too (the universes themselves stay).
    await db.universe_movies.where('movieId').equals(id).delete();
    await db.universe_characters.where('characterId').anyOf(charIds).delete();
    await db.character_stages.where('characterId').anyOf(charIds).delete();
    for (const t of [db.story_sections, db.scenes, db.characters, db.character_relationships, db.dialogues, db.world_entries, db.timeline_events, db.production_items])
      await (t as any).where('movieId').equals(id).delete();
    await db.movies.delete(id);
  }

  /** Permanent delete: removes the movie, all its content and its pictures. */
  async deleteForever(id: number) {
    const movie = await db.movies.get(id);
    if (!movie) return;
    const chars = await db.characters.where('movieId').equals(id).toArray();
    const stagePhotos = (await db.character_stages.where('characterId').anyOf(chars.map(c => c.id)).toArray()).map(s => s.photoPath).filter(Boolean) as string[];
    await this.tx(() => this.cascadeDeleteMovie(id));
    for (const p of stagePhotos) await this.images.delete(p);
    if (movie.posterPath) await this.images.delete(movie.posterPath);
    for (const c of chars) if (c.photoPath) await this.images.delete(c.photoPath);
  }

  /** Creates a complete independent copy of a movie and all its content. */
  async duplicateMovie(id: number): Promise<number | null> {
    const src = await db.movies.get(id);
    if (!src) return null;
    const copyImg = async (p: string | null) => (p ? await this.images.copy(p) : null);
    const poster = await copyImg(src.posterPath);
    const chars = await db.characters.where('movieId').equals(id).toArray();
    const charPhotos = new Map<number, string | null>();
    for (const c of chars) charPhotos.set(c.id, await copyImg(c.photoPath));
    const stages = await db.character_stages.where('characterId').anyOf(chars.map(c => c.id)).toArray();
    const stagePhotos = new Map<number, string | null>();
    for (const s of stages) stagePhotos.set(s.id, await copyImg(s.photoPath));
    return this.tx(async () => {
      const t = now();
      const newId = await db.movies.add(forInsert({ ...src, id: 0, title: src.title + ' (Copy)', posterPath: poster, createdAt: t, updatedAt: t, lastOpenedAt: 0, isFavorite: false }));
      for (const s of await db.story_sections.where('movieId').equals(id).toArray()) await db.story_sections.add(forInsert({ ...s, id: 0, movieId: newId }));
      const charMap = new Map<number, number>();
      for (const c of chars) charMap.set(c.id, await db.characters.add(forInsert({ ...c, id: 0, movieId: newId, photoPath: charPhotos.get(c.id) ?? null })));
      for (const st of stages) { const c = charMap.get(st.characterId); if (c) await db.character_stages.add(forInsert({ ...st, id: 0, characterId: c, photoPath: stagePhotos.get(st.id) ?? null })); }
      const sceneMap = new Map<number, number>();
      const scenes = await db.scenes.where('movieId').equals(id).toArray();
      for (const s of scenes) sceneMap.set(s.id, await db.scenes.add(forInsert({ ...s, id: 0, movieId: newId })));
      for (const sc of await db.scene_characters.where('sceneId').anyOf(scenes.map(s => s.id)).toArray()) {
        const s = sceneMap.get(sc.sceneId), c = charMap.get(sc.characterId);
        if (s && c) await db.scene_characters.put({ sceneId: s, characterId: c });
      }
      for (const r of await db.character_relationships.where('movieId').equals(id).toArray()) {
        const f = charMap.get(r.fromCharacterId), to = charMap.get(r.toCharacterId);
        if (f && to) await db.character_relationships.add(forInsert({ ...r, id: 0, movieId: newId, fromCharacterId: f, toCharacterId: to }));
      }
      for (const d of await db.dialogues.where('movieId').equals(id).toArray())
        await db.dialogues.add(forInsert({ ...d, id: 0, movieId: newId, characterId: d.characterId != null ? charMap.get(d.characterId) ?? null : null, sceneId: d.sceneId != null ? sceneMap.get(d.sceneId) ?? null : null }));
      for (const w of await db.world_entries.where('movieId').equals(id).toArray()) await db.world_entries.add(forInsert({ ...w, id: 0, movieId: newId }));
      for (const e of await db.timeline_events.where('movieId').equals(id).toArray()) await db.timeline_events.add(forInsert({ ...e, id: 0, movieId: newId }));
      for (const p of await db.production_items.where('movieId').equals(id).toArray()) await db.production_items.add(forInsert({ ...p, id: 0, movieId: newId }));
      return newId;
    });
  }

  // ---------- Story ----------
  story(movieId: number) { return db.story_sections.where('movieId').equals(movieId).toArray(); }
  getStorySection(movieId: number, section: StorySection) { return db.story_sections.where('[movieId+section]').equals([movieId, section]).first(); }
  async saveStorySection(movieId: number, section: StorySection, content: string) {
    await this.tx(async () => {
      const existing = await this.getStorySection(movieId, section);
      if (existing) await db.story_sections.put({ ...existing, content, updatedAt: now() });
      else await db.story_sections.add(forInsert({ id: 0, movieId, section, content, updatedAt: now() }));
      await this.touch(movieId);
    });
  }

  // ---------- Scenes / Screenplay ----------
  async scenes(movieId: number): Promise<Scene[]> {
    return (await db.scenes.where('movieId').equals(movieId).toArray()).sort((a, b) => a.position - b.position || a.id - b.id);
  }
  getScene(id: number) { return db.scenes.get(id); }
  async sceneCharacters(movieId: number) {
    const ids = await db.scenes.where('movieId').equals(movieId).primaryKeys();
    return db.scene_characters.where('sceneId').anyOf(ids).toArray();
  }
  async sceneCharacterIds(sceneId: number) { return (await db.scene_characters.where('sceneId').equals(sceneId).toArray()).map(s => s.characterId); }

  async createScene(movieId: number, title = ''): Promise<number> {
    return this.tx(async () => {
      const all = await db.scenes.where('movieId').equals(movieId).toArray();
      const id = await db.scenes.add(forInsert(newScene({
        movieId, title, position: Math.max(-1, ...all.map(s => s.position)) + 1, sceneNumber: Math.max(0, ...all.map(s => s.sceneNumber)) + 1,
      })));
      await this.touch(movieId);
      return id;
    });
  }
  /** Saves scene details. The screenplay body is kept (it has its own save path). */
  async updateScene(scene: Scene) {
    await this.tx(async () => {
      const cur = await db.scenes.get(scene.id);
      if (!cur) return;
      await db.scenes.put({ ...scene, script: cur.script, updatedAt: now() });
      await this.touch(scene.movieId);
    });
  }
  async updateSceneScript(sceneId: number, elements: ScriptElement[]) {
    await this.tx(async () => {
      const s = await db.scenes.get(sceneId);
      if (!s) return;
      await db.scenes.put({ ...s, script: ScriptCodec.encode(elements), updatedAt: now() });
      await this.touch(s.movieId);
    });
  }
  async setSceneCharacters(sceneId: number, ids: Iterable<number>) {
    await this.tx(async () => {
      await db.scene_characters.where('sceneId').equals(sceneId).delete();
      for (const c of ids) await db.scene_characters.put({ sceneId, characterId: c });
      const s = await db.scenes.get(sceneId);
      if (s) await this.touch(s.movieId);
    });
  }
  async duplicateScene(id: number): Promise<number | null> {
    return this.tx(async () => {
      const s = await db.scenes.get(id);
      if (!s) return null;
      const ordered = await this.scenes(s.movieId);
      const idx = ordered.findIndex(x => x.id === id);
      const t = now();
      const newId = await db.scenes.add(forInsert({
        ...s, id: 0, title: s.title.trim() ? s.title + ' (copy)' : '', sceneNumber: Math.max(0, ...ordered.map(x => x.sceneNumber)) + 1, createdAt: t, updatedAt: t,
      }));
      const copy = (await db.scenes.get(newId))!;
      const order = ordered.slice(); order.splice(idx + 1, 0, copy);
      for (let i = 0; i < order.length; i++) if (order[i].position !== i) await db.scenes.update(order[i].id, { position: i });
      for (const c of await this.sceneCharacterIds(id)) await db.scene_characters.put({ sceneId: newId, characterId: c });
      await this.touch(s.movieId);
      return newId;
    });
  }
  /** Saves the given order. Scene numbers are kept unless [renumber] is true. */
  async reorderScenes(movieId: number, orderedIds: number[], renumber: boolean) {
    await this.tx(async () => {
      for (let i = 0; i < orderedIds.length; i++) {
        const patch: Partial<Scene> = { position: i };
        if (renumber) patch.sceneNumber = i + 1;
        await db.scenes.update(orderedIds[i], patch);
      }
      await this.touch(movieId);
    });
  }
  async renumberScenes(movieId: number) { await this.reorderScenes(movieId, (await this.scenes(movieId)).map(s => s.id), true); }
  async deleteScene(scene: Scene) {
    await this.tx(async () => {
      await db.scene_characters.where('sceneId').equals(scene.id).delete();
      // Dialogues keep their text when their scene goes (SET NULL).
      await db.dialogues.where('sceneId').equals(scene.id).modify({ sceneId: null });
      await db.scenes.delete(scene.id);
      await this.touch(scene.movieId);
    });
  }
  /** Restores a deleted scene (undo). */
  async restoreScene(scene: Scene, characterIds: number[]) {
    await this.tx(async () => {
      const id = await db.scenes.add(forInsert({ ...scene, id: 0 }));
      const valid = new Set(await db.characters.where('movieId').equals(scene.movieId).primaryKeys());
      for (const c of characterIds) if (valid.has(c)) await db.scene_characters.put({ sceneId: id, characterId: c });
      await this.touch(scene.movieId);
    });
  }

  // ---------- Characters ----------
  /** Ordered by category, then name (like the app). */
  async characters(movieId: number): Promise<Character[]> {
    const order = ['ANTAGONIST', 'CAMEO', 'COMEDIAN', 'HERO', 'HEROINE', 'OTHER', 'SUPPORTING']; // SQLite sorts the stored names A–Z
    return (await db.characters.where('movieId').equals(movieId).toArray()).sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || byName(a, b));
  }
  async charactersByName(movieId: number) { return (await db.characters.where('movieId').equals(movieId).toArray()).sort(byName); }
  getCharacter(id: number) { return db.characters.get(id); }
  relationships(movieId: number) { return db.character_relationships.where('movieId').equals(movieId).toArray(); }

  async createCharacter(movieId: number, name: string, category: CharacterCategory): Promise<number> {
    return this.tx(async () => {
      const id = await db.characters.add(forInsert(newCharacter({ movieId, name: name.trim() || 'New Character', category })));
      await this.touch(movieId);
      return id;
    });
  }
  async updateCharacter(c: Character) { await this.tx(async () => { await db.characters.put({ ...c, updatedAt: now() }); await this.touch(c.movieId); }); }
  async deleteCharacter(c: Character) {
    const stagePhotos = (await db.character_stages.where('characterId').equals(c.id).toArray()).map(s => s.photoPath).filter(Boolean) as string[];
    await this.tx(async () => {
      await db.character_stages.where('characterId').equals(c.id).delete();
      await db.scene_characters.where('characterId').equals(c.id).delete();
      await db.character_relationships.where('fromCharacterId').equals(c.id).delete();
      await db.character_relationships.where('toCharacterId').equals(c.id).delete();
      await db.dialogues.where('characterId').equals(c.id).modify({ characterId: null });
      await db.universe_characters.where('characterId').equals(c.id).delete();
      await db.characters.delete(c.id);
      await this.touch(c.movieId);
    });
    for (const p of stagePhotos) await this.images.delete(p);
  }
  async restoreCharacter(c: Character) { await this.tx(async () => { await db.characters.add(c); await this.touch(c.movieId); }); }

  // ---------- Character life stages, looks and personalities ----------
  async stages(characterId: number): Promise<CharacterStage[]> {
    return (await db.character_stages.where('characterId').equals(characterId).toArray()).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }
  async addStage(characterId: number, label: string, kind = KIND_STAGE): Promise<number> {
    return this.tx(async () => {
      const same = (await this.stages(characterId)).filter(s => s.kind === kind);
      const order = (same.length ? Math.max(...same.map(s => s.sortOrder)) : -1) + 1;
      const id = await db.character_stages.add(forInsert(newStage({ characterId, label, sortOrder: order, kind })));
      const c = await db.characters.get(characterId);
      if (c) await this.touch(c.movieId);
      return id;
    });
  }
  async updateStage(s: CharacterStage) {
    await this.tx(async () => { await db.character_stages.put({ ...s, updatedAt: now() }); const c = await db.characters.get(s.characterId); if (c) await this.touch(c.movieId); });
  }
  async deleteStage(s: CharacterStage) {
    await this.tx(async () => { await db.character_stages.delete(s.id); const c = await db.characters.get(s.characterId); if (c) await this.touch(c.movieId); });
    if (s.photoPath) await this.images.delete(s.photoPath);
  }
  /** Moves a stage one place earlier (-1) or later (+1). */
  async moveStage(s: CharacterStage, by: number) {
    await this.tx(async () => {
      const list = (await this.stages(s.characterId)).filter(x => x.kind === s.kind);
      const i = list.findIndex(x => x.id === s.id), j = i + by;
      if (i < 0 || j < 0 || j >= list.length) return;
      const [it] = list.splice(i, 1); list.splice(j, 0, it);
      for (let n = 0; n < list.length; n++) if (list[n].sortOrder !== n) await db.character_stages.update(list[n].id, { sortOrder: n, updatedAt: now() });
    });
  }

  async saveRelationship(r: Relationship) {
    await this.tx(async () => { if (!r.id) await db.character_relationships.add(forInsert(r)); else await db.character_relationships.put(r); await this.touch(r.movieId); });
  }
  async deleteRelationship(r: Relationship) { await this.tx(async () => { await db.character_relationships.delete(r.id); await this.touch(r.movieId); }); }

  // ---------- Dialogues ----------
  async dialogues(movieId: number) { return (await db.dialogues.where('movieId').equals(movieId).toArray()).sort((a, b) => b.updatedAt - a.updatedAt); }
  async saveDialogue(d: Dialogue) {
    await this.tx(async () => { if (!d.id) await db.dialogues.add(forInsert(d)); else await db.dialogues.put({ ...d, updatedAt: now() }); await this.touch(d.movieId); });
  }
  async deleteDialogue(d: Dialogue) { await this.tx(async () => { await db.dialogues.delete(d.id); await this.touch(d.movieId); }); }
  async restoreDialogue(d: Dialogue) { await this.tx(async () => { await db.dialogues.add(forInsert({ ...d, id: 0 })); await this.touch(d.movieId); }); }

  // ---------- World building ----------
  async world(movieId: number) {
    const order = ['FACT', 'FAMILY', 'HISTORY', 'LOCATION', 'MYTHOLOGY', 'ORGANIZATION', 'POLITICS', 'RULES', 'TECHNOLOGY', 'UNIVERSE'];
    return (await db.world_entries.where('movieId').equals(movieId).toArray())
      .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  }
  async timeline(movieId: number) { return (await db.timeline_events.where('movieId').equals(movieId).toArray()).sort((a, b) => a.position - b.position || a.id - b.id); }
  async saveWorldEntry(e: WorldEntry) {
    await this.tx(async () => { if (!e.id) await db.world_entries.add(forInsert(e)); else await db.world_entries.put({ ...e, updatedAt: now() }); await this.touch(e.movieId); });
  }
  async deleteWorldEntry(e: WorldEntry) { await this.tx(async () => { await db.world_entries.delete(e.id); await this.touch(e.movieId); }); }
  async restoreWorldEntry(e: WorldEntry) { await this.tx(async () => { await db.world_entries.add(forInsert({ ...e, id: 0 })); await this.touch(e.movieId); }); }
  async saveTimelineEvent(e: TimelineEvent) {
    await this.tx(async () => {
      if (!e.id) { const all = await db.timeline_events.where('movieId').equals(e.movieId).toArray(); await db.timeline_events.add(forInsert({ ...e, position: Math.max(-1, ...all.map(x => x.position)) + 1 })); }
      else await db.timeline_events.put(e);
      await this.touch(e.movieId);
    });
  }
  async reorderTimeline(movieId: number, orderedIds: number[]) {
    await this.tx(async () => { for (let i = 0; i < orderedIds.length; i++) await db.timeline_events.update(orderedIds[i], { position: i }); await this.touch(movieId); });
  }
  async deleteTimelineEvent(e: TimelineEvent) { await this.tx(async () => { await db.timeline_events.delete(e.id); await this.touch(e.movieId); }); }
  async restoreTimelineEvent(e: TimelineEvent) { await this.tx(async () => { await db.timeline_events.add(forInsert({ ...e, id: 0 })); await this.touch(e.movieId); }); }

  // ---------- Production ----------
  async production(movieId: number) {
    const order = ['BUDGET', 'CAST', 'CHECKLIST', 'COSTUME', 'CREW', 'KEY_SCENE', 'LOCATION', 'NOTE', 'PROP', 'SCHEDULE', 'VEHICLE'];
    return (await db.production_items.where('movieId').equals(movieId).toArray())
      .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || Number(a.isDone) - Number(b.isDone) || a.position - b.position || a.id - b.id);
  }
  async saveProductionItem(p: ProductionItem) {
    await this.tx(async () => { if (!p.id) await db.production_items.add(forInsert(p)); else await db.production_items.put(p); await this.touch(p.movieId); });
  }
  async deleteProductionItem(p: ProductionItem) { await this.tx(async () => { await db.production_items.delete(p.id); await this.touch(p.movieId); }); }
  async restoreProductionItem(p: ProductionItem) { await this.tx(async () => { await db.production_items.add(forInsert({ ...p, id: 0 })); await this.touch(p.movieId); }); }

  // ---------- Ideas ----------
  async ideas() { return (await db.ideas.toArray()).filter(i => i.deletedAt == null).sort((a, b) => b.updatedAt - a.updatedAt); }
  async ideaTrash() { return (await db.ideas.toArray()).filter(i => i.deletedAt != null).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)); }
  async ideasForMovie(movieId: number) { return (await db.ideas.where('movieId').equals(movieId).toArray()).filter(i => i.deletedAt == null).sort((a, b) => b.updatedAt - a.updatedAt); }
  getIdea(id: number) { return db.ideas.get(id); }
  async saveIdea(i: Idea): Promise<number> {
    if (!i.id) return db.ideas.add(forInsert(i));
    await db.ideas.put({ ...i, updatedAt: now() }); return i.id;
  }
  async newIdeaId(p: Partial<Idea> & { title: string }) { return this.saveIdea(newIdea(p)); }
  async trashIdea(id: number) { await db.ideas.update(id, { deletedAt: now() }); }
  async restoreIdea(id: number) { await db.ideas.update(id, { deletedAt: null }); }
  async deleteIdeaForever(id: number) {
    const idea = await db.ideas.get(id);
    await db.ideas.delete(id);
    if (idea?.imagePath) await this.images.delete(idea.imagePath);
  }
  /** Turns an idea into a brand-new movie project and links the idea to it. */
  async convertIdeaToMovie(ideaId: number): Promise<number | null> {
    return this.tx(async () => {
      const idea = await db.ideas.get(ideaId);
      if (!idea) return null;
      const movieId = await db.movies.add(forInsert(newMovie({ title: idea.title.trim() || 'Untitled Movie', concept: idea.content, tags: idea.tags })));
      await db.ideas.put({ ...idea, movieId, updatedAt: now() });
      return movieId;
    });
  }
  async attachIdea(ideaId: number, movieId: number | null) {
    const idea = await db.ideas.get(ideaId);
    if (idea) await db.ideas.put({ ...idea, movieId, updatedAt: now() });
  }

  // ---------- Universes (movies and characters are linked, never copied, moved or deleted) ----------
  async universes(): Promise<Universe[]> { return (await db.universes.toArray()).sort((a, b) => b.updatedAt - a.updatedAt); }
  getUniverse(id: number) { return db.universes.get(id); }
  private async touchUniverse(id: number) { await db.universes.update(id, { updatedAt: now() }); }

  /** Creates a universe and connects the chosen movies (in the order given). */
  async createUniverse(name: string, description = '', movieIds: number[] = []): Promise<number> {
    return this.tx(async () => {
      const id = await db.universes.add(forInsert(newUniverse({ name: name.trim() || 'Untitled Universe', description })));
      await this.addMoviesTo(id, movieIds);
      return id;
    });
  }
  async updateUniverse(u: Universe) { await db.universes.put({ ...u, updatedAt: now() }); }

  /** Deletes the universe and its links only. Returns what is needed to undo. */
  async deleteUniverse(id: number): Promise<{ u: Universe; movies: UniverseMovie[]; chars: UniverseCharacter[] } | null> {
    return this.tx(async () => {
      const u = await db.universes.get(id); if (!u) return null;
      const movies = await db.universe_movies.where('universeId').equals(id).toArray();
      const chars = await db.universe_characters.where('universeId').equals(id).toArray();
      await db.universe_movies.where('universeId').equals(id).delete();
      await db.universe_characters.where('universeId').equals(id).delete();
      await db.universes.delete(id);
      return { u, movies, chars };
    });
  }
  async restoreUniverse(x: { u: Universe; movies: UniverseMovie[]; chars: UniverseCharacter[] }) {
    await this.tx(async () => {
      await db.universes.put(x.u);
      const movies = new Set(await db.movies.toCollection().primaryKeys());
      const chars = new Set(await db.characters.toCollection().primaryKeys());
      for (const l of x.movies) if (movies.has(l.movieId)) await db.universe_movies.put(l);
      for (const l of x.chars) if (chars.has(l.characterId)) await db.universe_characters.put(l);
    });
  }

  /** Connected movies in universe order (movies in the Trash are left out until restored). */
  async universeMovies(universeId: number): Promise<{ link: UniverseMovie; movie: Movie }[]> {
    const links = (await db.universe_movies.where('universeId').equals(universeId).toArray()).sort((a, b) => a.position - b.position || a.addedAt - b.addedAt);
    const movies = new Map((await db.movies.bulkGet(links.map(l => l.movieId))).filter(Boolean).map(m => [m!.id, m!]));
    return links.filter(l => movies.get(l.movieId)?.deletedAt == null && movies.has(l.movieId)).map(link => ({ link, movie: movies.get(link.movieId)! }));
  }
  /** Connected characters with their movie (characters of movies in the Trash are left out). */
  async universeCharacters(universeId: number): Promise<{ link: UniverseCharacter; character: Character; movie: Movie }[]> {
    const links = await db.universe_characters.where('universeId').equals(universeId).toArray();
    const chars = (await db.characters.bulkGet(links.map(l => l.characterId))).filter(Boolean) as Character[];
    const movies = new Map((await db.movies.bulkGet([...new Set(chars.map(c => c.movieId))])).filter(Boolean).map(m => [m!.id, m!]));
    const byId = new Map(chars.map(c => [c.id, c]));
    return links.map(link => ({ link, character: byId.get(link.characterId)!, movie: movies.get(byId.get(link.characterId)?.movieId ?? -1)! }))
      .filter(x => x.character && x.movie && x.movie.deletedAt == null)
      .sort((a, b) => a.character.name.localeCompare(b.character.name, undefined, { sensitivity: 'base' }));
  }
  /** Every universe with its counts (for lists). */
  async universeSummaries(): Promise<{ u: Universe; movies: Movie[]; characters: number }[]> {
    const out = [];
    for (const u of await this.universes()) {
      out.push({ u, movies: (await this.universeMovies(u.id)).map(x => x.movie), characters: (await this.universeCharacters(u.id)).length });
    }
    return out;
  }
  /** Universes a movie or a character belongs to. */
  async universesOfMovie(movieId: number): Promise<Universe[]> {
    const ids = (await db.universe_movies.where('movieId').equals(movieId).toArray()).map(l => l.universeId);
    return ((await db.universes.bulkGet(ids)).filter(Boolean) as Universe[]).sort((a, b) => a.name.localeCompare(b.name));
  }
  async universesOfCharacter(characterId: number): Promise<Universe[]> {
    const ids = (await db.universe_characters.where('characterId').equals(characterId).toArray()).map(l => l.universeId);
    return ((await db.universes.bulkGet(ids)).filter(Boolean) as Universe[]).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Connects movies; ones already connected are skipped (no duplicates). Returns how many were added. */
  async addMoviesTo(universeId: number, movieIds: number[]): Promise<number> {
    return this.tx(async () => {
      const have = await db.universe_movies.where('universeId').equals(universeId).toArray();
      const linked = new Set(have.map(l => l.movieId));
      let pos = Math.max(-1, ...have.map(l => l.position)); let n = 0;
      for (const m of movieIds) {
        if (linked.has(m) || !(await db.movies.get(m))) continue;
        linked.add(m); await db.universe_movies.put({ universeId, movieId: m, position: ++pos, addedAt: now() }); n++;
      }
      if (n) await this.touchUniverse(universeId);
      return n;
    });
  }
  async removeMovieFrom(universeId: number, movieId: number) {
    await this.tx(async () => { await db.universe_movies.delete([universeId, movieId]); await this.touchUniverse(universeId); });
  }
  async restoreMovieLink(l: UniverseMovie) { await this.tx(async () => { await db.universe_movies.put(l); await this.touchUniverse(l.universeId); }); }
  async reorderUniverseMovies(universeId: number, orderedMovieIds: number[]) {
    await this.tx(async () => {
      for (let i = 0; i < orderedMovieIds.length; i++) await db.universe_movies.update([universeId, orderedMovieIds[i]], { position: i });
      await this.touchUniverse(universeId);
    });
  }

  /** Connects characters; ones already connected are skipped (no duplicates). Returns how many were added. */
  async addCharactersTo(universeId: number, characterIds: number[]): Promise<number> {
    return this.tx(async () => {
      const linked = new Set((await db.universe_characters.where('universeId').equals(universeId).toArray()).map(l => l.characterId));
      let n = 0;
      for (const c of characterIds) {
        if (linked.has(c) || !(await db.characters.get(c))) continue;
        linked.add(c); await db.universe_characters.put({ universeId, characterId: c, addedAt: now() }); n++;
      }
      if (n) await this.touchUniverse(universeId);
      return n;
    });
  }
  async removeCharacterFrom(universeId: number, characterId: number) {
    await this.tx(async () => { await db.universe_characters.delete([universeId, characterId]); await this.touchUniverse(universeId); });
  }
  async restoreCharacterLink(l: UniverseCharacter) { await this.tx(async () => { await db.universe_characters.put(l); await this.touchUniverse(l.universeId); }); }

  /** Every active movie and every character of those movies (for the pickers). */
  async allCharactersWithMovies(): Promise<{ character: Character; movie: Movie }[]> {
    const movies = new Map((await this.activeMovies()).map(m => [m.id, m]));
    return (await db.characters.toArray()).filter(c => movies.has(c.movieId)).map(c => ({ character: c, movie: movies.get(c.movieId)! }))
      .sort((a, b) => a.movie.title.localeCompare(b.movie.title) || a.character.name.localeCompare(b.character.name, undefined, { sensitivity: 'base' }));
  }
}
