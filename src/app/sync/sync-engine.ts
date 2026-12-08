import { db, forInsert } from '../data/db';
import { FIELD_ORDER, OMIT_WHEN_EMPTY, ordered } from '../data/models';
import { ImageStore, imageName } from '../data/images';
import { uuid } from '../domain/utils';

/*
 * GOOGLE DRIVE SYNC — the same shared file and merge rules as the phone app, so the web app, the phone
 * and the tablet all sync through one copy in the user's own Google Drive.
 *
 * Each device numbers its rows itself, so every row gets a sync id (uid) the first time it is synced. This
 * device keeps "local row -> uid, last synced hash, last edit time" as its sync state. The shared copy holds
 * every record by uid, with links written as uids and pictures as file names. Newest edit wins per record;
 * deletions are kept as markers.
 */

export interface SyncRec { t: string; m: number; d?: boolean; data?: Record<string, any> | null; }
export interface SyncDoc { format: string; version: number; records: Record<string, SyncRec>; }
interface StateRec { uid: string; hash: string; m: number; }
interface SyncState { records: Record<string, StateRec>; }
export const SYNC_FORMAT = 'storycraft-sync';

export interface SyncRemote {
  download(): Promise<Uint8Array | null>;
  upload(bytes: Uint8Array): Promise<void>;
  imageNames(): Promise<Set<string>>;
  uploadImage(name: string, bytes: Uint8Array): Promise<void>;
  downloadImage(name: string): Promise<Uint8Array | null>;
}
export interface SyncReport { received: number; sent: number; deleted: number; }

interface Table {
  name: string; store: any; refs: Record<string, string>; optional: Set<string>; paths: string[]; hasId: boolean;
  key: (row: any) => string; updatedAt: (row: any) => number | null; fixedUid?: (o: Record<string, any>) => string | null;
  insert: (row: any) => Promise<number>; update: (row: any) => Promise<void>; delete: (row: any) => Promise<void>;
}
interface LocalRow { table: Table; key: string; row: any; localId: number | null; uid: string; data: Record<string, any>; hash: string; }

const str = (o: Record<string, any>, k: string) => (o[k] == null ? null : String(o[k]));

function t(name: string, store: any, opts: Partial<Table> = {}): Table {
  return {
    name, store, refs: {}, optional: new Set(), paths: [], hasId: true,
    key: r => String(r.id), updatedAt: r => (typeof r.updatedAt === 'number' ? r.updatedAt : null),
    insert: async r => store.add(forInsert(r)), update: async r => { await store.put(r); }, delete: async r => { await store.delete(r.id); },
    ...opts,
  };
}

const enc = new TextEncoder(), dec = new TextDecoder();

export class SyncEngine {
  private tables: Table[] = [
    t('movies', db.movies, { paths: ['posterPath'] }),
    t('characters', db.characters, { refs: { movieId: 'movies' }, paths: ['photoPath'] }),
    t('character_stages', db.character_stages, { refs: { characterId: 'characters' }, paths: ['photoPath'] }),
    t('scenes', db.scenes, { refs: { movieId: 'movies' } }),
    t('story', db.story_sections, {
      refs: { movieId: 'movies' }, insert: async r => db.story_sections.put(forInsert(r)),
      fixedUid: o => { const m = str(o, 'movieId'); return m ? `story:${m}:${str(o, 'section')}` : null; },
    }),
    t('scene_characters', db.scene_characters, {
      refs: { sceneId: 'scenes', characterId: 'characters' }, hasId: false, key: r => `${r.sceneId}_${r.characterId}`, updatedAt: () => null,
      insert: async r => { await db.scene_characters.put({ sceneId: r.sceneId, characterId: r.characterId }); return 0; }, update: async () => {},
      delete: async r => { await db.scene_characters.delete([r.sceneId, r.characterId]); },
      fixedUid: o => { const s = str(o, 'sceneId'), c = str(o, 'characterId'); return s && c ? `sc:${s}:${c}` : null; },
    }),
    t('relationships', db.character_relationships, { refs: { movieId: 'movies', fromCharacterId: 'characters', toCharacterId: 'characters' }, updatedAt: () => null }),
    t('dialogues', db.dialogues, { refs: { movieId: 'movies', characterId: 'characters', sceneId: 'scenes' }, optional: new Set(['characterId', 'sceneId']) }),
    t('world', db.world_entries, { refs: { movieId: 'movies' } }),
    t('timeline', db.timeline_events, { refs: { movieId: 'movies' }, updatedAt: () => null }),
    t('production', db.production_items, { refs: { movieId: 'movies' }, updatedAt: () => null }),
    t('ideas', db.ideas, { refs: { movieId: 'movies' }, optional: new Set(['movieId']), paths: ['imagePath'] }),
    // 2.5.7: universes and their links. Older versions keep these records in the shared copy untouched.
    t('universes', db.universes, { paths: ['coverPath'] }),
    t('universe_movies', db.universe_movies, {
      refs: { universeId: 'universes', movieId: 'movies' }, hasId: false, key: r => `${r.universeId}_${r.movieId}`, updatedAt: () => null,
      insert: async r => { await db.universe_movies.put({ universeId: r.universeId, movieId: r.movieId, position: r.position ?? 0, addedAt: r.addedAt ?? Date.now() }); return 0; },
      update: async () => {}, delete: async r => { await db.universe_movies.delete([r.universeId, r.movieId]); },
      fixedUid: o => { const u = str(o, 'universeId'), m = str(o, 'movieId'); return u && m ? `um:${u}:${m}` : null; },
    }),
    t('universe_characters', db.universe_characters, {
      refs: { universeId: 'universes', characterId: 'characters' }, hasId: false, key: r => `${r.universeId}_${r.characterId}`, updatedAt: () => null,
      insert: async r => { await db.universe_characters.put({ universeId: r.universeId, characterId: r.characterId, addedAt: r.addedAt ?? Date.now() }); return 0; },
      update: async () => {}, delete: async r => { await db.universe_characters.delete([r.universeId, r.characterId]); },
      fixedUid: o => { const u = str(o, 'universeId'), c = str(o, 'characterId'); return u && c ? `uc:${u}:${c}` : null; },
    }),
  ];
  private byName = new Map(this.tables.map(x => [x.name, x]));

  constructor(private images: ImageStore) {}

  // ---------------- State ----------------
  async readState(): Promise<SyncState> { return (await db.kv.get('syncState'))?.value ?? { records: {} }; }
  private async writeState(s: SyncState) { await db.kv.put({ key: 'syncState', value: s }); }
  async clearState() { await db.kv.delete('syncState'); }
  async localCount() { return (await db.movies.count()) + (await db.ideas.count()); }

  /** The shared form of a record: the app's field order, without the device's own row id. */
  private canon(table: string, o: Record<string, any>): Record<string, any> {
    const out: Record<string, any> = {};
    for (const k of FIELD_ORDER[table]) if (k !== 'id' && !(table === 'movies' && k === 'lastOpenedAt') && k in o) out[k] = o[k];
    for (const k of Object.keys(o)) if (!(k in out) && k !== 'id' && !(table === 'movies' && k === 'lastOpenedAt')) out[k] = o[k];
    // Newer fields are only shared once they hold something, so unchanged records keep the same fingerprint.
    for (const k of OMIT_WHEN_EMPTY[table] ?? []) if (out[k] === '' || out[k] == null) delete out[k];
    return out;
  }

  // ---------------- Local snapshot ----------------
  private async snapshot(uidFor: (tk: string) => string | undefined) {
    const uidByTk = new Map<string, string>();
    const rows: LocalRow[] = [];
    for (const tb of this.tables) {
      for (const row of await tb.store.toArray()) {
        const key = tb.key(row);
        const o: Record<string, any> = ordered(tb.name, row);
        const localId = tb.hasId ? (row.id as number) : null;
        let broken = false;
        for (const [f, target] of Object.entries(tb.refs)) {
          const id = o[f];
          const uid = id != null ? uidByTk.get(`${target}:${id}`) : undefined;
          if (uid == null && id != null && !tb.optional.has(f)) broken = true;
          o[f] = uid ?? null;
        }
        if (broken) continue;
        for (const p of tb.paths) if (typeof o[p] === 'string') o[p] = imageName(o[p]);
        const data = this.canon(tb.name, o);
        const tk = tb.name + ':' + key;
        const uid = tb.fixedUid?.(data) ?? uidFor(tk) ?? uuid();
        uidByTk.set(tk, uid);
        rows.push({ table: tb, key, row, localId, uid, data, hash: SyncEngine.hash(data) });
      }
    }
    return { rows, byUid: new Map(rows.map(r => [r.uid, r])), byKey: new Map(rows.map(r => [r.table.name + ':' + r.key, r])) };
  }

  /** One full sync. With [replaceLocal] this device's stories are removed first and replaced by the Drive copy. */
  async sync(remote: SyncRemote, now: number, replaceLocal = false): Promise<SyncReport> {
    if (replaceLocal) {
      await db.transaction('rw', db.contentTables, async () => { for (const tb of db.contentTables) await tb.clear(); });
      await this.clearState();
    }
    const state = (await this.readState()).records;
    const bytes = await remote.download();
    let remoteDoc: SyncDoc = { format: SYNC_FORMAT, version: 1, records: {} };
    if (bytes) {
      const doc = JSON.parse(dec.decode(bytes));
      if (doc.format !== SYNC_FORMAT) throw new Error('The sync file in Drive is not a Story Craft file.');
      if ((doc.version ?? 1) > 1) throw new Error('The other device has a newer Story Craft. Please update this one.');
      remoteDoc = { format: SYNC_FORMAT, version: 1, records: doc.records ?? {} };
    }
    const remoteRecs = remoteDoc.records;
    const remoteHash = (rec: SyncRec) => (rec.data ? SyncEngine.hash(this.canon(rec.t, rec.data)) : null);

    // 1. This device: what changed since the last sync, and when.
    const before = await this.snapshot(tk => state[tk]?.uid);
    const localM = new Map<string, number>();
    for (const r of before.rows) {
      const prev = state[r.table.name + ':' + r.key];
      const ua = r.table.updatedAt(r.row);
      localM.set(r.uid, !prev ? (ua ?? now) : prev.hash === r.hash ? prev.m : (ua != null && ua > prev.m ? ua : Math.max(now, prev.m + 1)));
    }
    const tombstones = new Map<string, [string, number]>();
    for (const [tk, s] of Object.entries(state)) if (!before.byUid.has(s.uid)) tombstones.set(s.uid, [tk.substring(0, tk.indexOf(':')), Math.max(now, s.m + 1)]);

    // 2. Decide what the shared copy changes here.
    const toApply: [string, SyncRec][] = [];
    const toDelete: LocalRow[] = [];
    for (const [uid, rec] of Object.entries(remoteRecs)) {
      const local = before.byUid.get(uid);
      if (local) {
        if (rec.m > (localM.get(uid) ?? 0) && (rec.d || remoteHash(rec) !== local.hash)) { if (rec.d) toDelete.push(local); else toApply.push([uid, rec]); }
      } else if (tombstones.has(uid)) {
        if (!rec.d && rec.m > tombstones.get(uid)![1]) { tombstones.delete(uid); toApply.push([uid, rec]); }
      } else if (!rec.d) toApply.push([uid, rec]);
    }

    // 3. Pictures the new records need.
    for (const [, rec] of toApply) {
      const tb = this.byName.get(rec.t); if (!tb) continue;
      for (const p of tb.paths) {
        const name = rec.data?.[p];
        if (typeof name === 'string' && !(await this.images.hasName(name))) { const b = await remote.downloadImage(name); if (b) await this.images.writeNamed(name, b); }
      }
    }

    // 4. Apply, skipping anything edited on this device while the sync was running.
    const applied = new Map<string, number>();
    const inserted = new Map<string, string>();
    let deleted = 0;
    const order = this.tables.map(x => x.name);
    await db.transaction('rw', db.contentTables, async () => {
      const fresh = await this.snapshot(tk => state[tk]?.uid ?? before.byKey.get(tk)?.uid);
      const untouched = (r: LocalRow) => fresh.byKey.get(r.table.name + ':' + r.key)?.hash === r.hash;
      const idOf = new Map<string, number>();
      for (const r of fresh.rows) if (r.localId != null) idOf.set(r.uid, r.localId);
      for (const [uid, rec] of toApply.sort((a, b) => order.indexOf(a[1].t) - order.indexOf(b[1].t))) {
        const tb = this.byName.get(rec.t); if (!tb || !rec.data) continue;
        const local = before.byUid.get(uid);
        if (local && !untouched(local)) continue;
        const o: Record<string, any> = { ...rec.data };
        let ok = true;
        for (const f of Object.keys(tb.refs)) {
          const ref = o[f]; const id = ref != null ? idOf.get(String(ref)) : undefined;
          if (id == null && !tb.optional.has(f)) ok = false;
          o[f] = id ?? null;
        }
        if (!ok) continue;
        for (const p of tb.paths) if (typeof o[p] === 'string') o[p] = this.images.pathForName(o[p]);
        if (tb.name === 'movies') o['lastOpenedAt'] = local?.row?.lastOpenedAt ?? 0;
        if (tb.hasId) o['id'] = local?.localId ?? 0;
        const entity = ordered(tb.name, o);
        if (local && tb.hasId) await tb.update(entity);
        else {
          const newId = await tb.insert(entity);
          if (tb.hasId) { idOf.set(uid, newId); inserted.set(`${tb.name}:${newId}`, uid); }
          else inserted.set(tb.name + ':' + tb.key(entity), uid);
        }
        applied.set(uid, rec.m);
      }
      for (const r of toDelete.sort((a, b) => order.indexOf(b.table.name) - order.indexOf(a.table.name))) {
        if (!untouched(r)) continue;
        await r.table.delete(r.row); deleted++;
        applied.set(r.uid, remoteRecs[r.uid].m);
      }
    });

    // 5. New shared copy and new state.
    const after = await this.snapshot(tk => inserted.get(tk) ?? state[tk]?.uid ?? before.byKey.get(tk)?.uid);
    const records: Record<string, SyncRec> = { ...remoteRecs };
    let sent = 0;
    const newState: Record<string, StateRec> = {};
    const needed = new Set<string>();
    for (const r of after.rows) {
      const m = applied.get(r.uid) ?? localM.get(r.uid) ?? now;
      newState[r.table.name + ':' + r.key] = { uid: r.uid, hash: r.hash, m };
      const cur = records[r.uid];
      if (!cur || cur.m < m || (cur.m === m && (cur.d || remoteHash(cur) !== r.hash))) { records[r.uid] = { t: r.table.name, m, d: false, data: r.data }; sent++; }
      for (const p of r.table.paths) if (typeof r.data[p] === 'string') needed.add(r.data[p]);
    }
    for (const [uid, [tbl, tm]] of tombstones) {
      if (after.byUid.has(uid)) continue;
      const cur = records[uid];
      if (!cur || (!cur.d && cur.m <= tm)) { records[uid] = { t: tbl, m: tm, d: true, data: null }; sent++; }
    }
    if (sent > 0 || (Object.keys(remoteRecs).length === 0 && Object.keys(records).length > 0)) {
      if (needed.size) {
        const have = await remote.imageNames();
        for (const name of needed) if (!have.has(name)) { const b = await this.images.readName(name); if (b) await remote.uploadImage(name, b); }
      }
      // Written the way the phone app writes it (every field present).
      const out: Record<string, any> = {};
      for (const [uid, rec] of Object.entries(records)) out[uid] = { t: rec.t, m: rec.m, d: !!rec.d, data: rec.data ?? null };
      await remote.upload(enc.encode(JSON.stringify({ format: SYNC_FORMAT, version: 1, records: out })));
    }
    await this.writeState({ records: newState });
    return { received: applied.size - deleted, sent, deleted };
  }

  /** 64-bit FNV-1a of the record's JSON: enough to notice any change. */
  static hash(o: Record<string, any>): string {
    let h = 0xcbf29ce484222325n; const P = 0x100000001b3n; const M = 0xffffffffffffffffn;
    const s = JSON.stringify(o);
    for (let i = 0; i < s.length; i++) { h ^= BigInt(s.charCodeAt(i)); h = (h * P) & M; }
    return h.toString(16);
  }
}
