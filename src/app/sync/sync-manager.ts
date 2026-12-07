import { Injectable, inject, signal } from '@angular/core';
import { liveQuery } from 'dexie';
import { db } from '../data/db';
import { ImageStore } from '../data/images';
import { SettingsService } from '../data/settings';
import { BackupRepository } from '../data/backup';
import { SyncEngine, SyncReport } from './sync-engine';
import { DriveRemote, GoogleAuth, SIGN_IN_AGAIN, SyncProblem } from './drive';

/** The profile as kept in Drive; [m] is when it was last changed (same file as the phone app). */
interface SyncedProfile { name: string; mobile: string; email: string; photo: string | null; m: number; }

export interface FirstSync { account: string; localItems: number; driveHasData: boolean; needsChoice: boolean; }

/**
 * Keeps this device and the user's other devices in step through their own Google Drive. Off until the user
 * signs in. Syncs when the app opens or comes back, 15 seconds after changes, and on "Sync now".
 */
@Injectable({ providedIn: 'root' })
export class SyncManager {
  private images = inject(ImageStore);
  private settings = inject(SettingsService);
  private backup = inject(BackupRepository);
  private engine = new SyncEngine(this.images);
  private drive = new DriveRemote();
  private busy: Promise<any> = Promise.resolve();
  readonly running = signal(false);
  private quietUntil = 0;
  private watcher: { unsubscribe(): void } | null = null;
  private timer: any;

  async prepareFirstSync(): Promise<FirstSync> {
    this.drive.reset();
    const email = (await this.drive.accountEmail()) ?? 'your Google account';
    const remote = await this.drive.download();
    const remoteHas = !!remote && remote.length > 64;
    const local = await this.engine.localCount();
    const neverSynced = Object.keys((await this.engine.readState()).records).length === 0;
    return { account: email, localItems: local, driveHasData: remoteHas, needsChoice: neverSynced && remoteHas && local > 0 };
  }

  /** Turns sync on and runs the first sync. [replaceLocal] swaps this device's stories for the Drive copy. */
  async enable(account: string, replaceLocal: boolean): Promise<SyncReport> {
    this.settings.setSyncAccount(account);
    if (Object.keys((await this.engine.readState()).records).length === 0) await this.backup.writeSafetySnapshot().catch(() => {});
    const r = await this.syncNow(replaceLocal);
    this.startWatching();
    return r;
  }

  async disable() {
    this.watcher?.unsubscribe(); this.watcher = null;
    this.settings.setSyncAccount(null);
    await this.engine.clearState();
    GoogleAuth.signOut();
  }

  syncNow(replaceLocal = false): Promise<SyncReport> {
    const run = async (): Promise<SyncReport> => {
      if (this.settings.current().syncAccount == null) throw new SyncProblem('Sync is off.');
      this.running.set(true);
      try {
        this.drive.reset();
        const report = await this.engine.sync(this.drive, Date.now(), replaceLocal);
        try { await this.syncProfile(); } catch { /* the profile never stops the stories from syncing */ }
        this.settings.setSyncResult(Date.now(), null);
        return report;
      } catch (e: any) {
        const msg = e instanceof SyncProblem ? e.message : `Sync didn't finish: ${e?.message ?? 'unknown problem'}`;
        this.settings.setSyncResult(null, msg);
        throw new SyncProblem(msg);
      } finally {
        this.quietUntil = Date.now() + 2000;
        this.running.set(false);
      }
    };
    const p = this.busy.then(run, run);
    this.busy = p.catch(() => {});
    return p;
  }

  /** After "Sign in again": picks up where sync stopped, with nothing to choose. */
  async resume(): Promise<SyncReport> { const r = await this.syncNow(); this.startWatching(); return r; }

  /** Sync in the background if it's on (app opened or came back). */
  requestSync() {
    if (this.settings.current().syncAccount == null || this.running()) return;
    GoogleAuth.ensureToken().then(t => {
      if (t) this.syncNow().catch(() => {});
      else if (this.settings.current().syncError !== SIGN_IN_AGAIN) this.settings.setSyncResult(null, SIGN_IN_AGAIN);
    }).catch(() => { /* offline: try again later */ });
  }

  /** Watches for edits and syncs 15 seconds after the last one. */
  startWatching() {
    if (this.watcher || this.settings.current().syncAccount == null) return;
    let first = true;
    this.watcher = liveQuery(async () => {
      // Reading each table makes the watcher wake up when any of them changes.
      let n = 0; for (const t of db.contentTables) n += await (t as any).count();
      return n + ':' + Date.now();
    }).subscribe(() => {
      if (first) { first = false; return; }
      if (this.running() || Date.now() < this.quietUntil) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { if (this.settings.current().syncAccount != null) this.syncNow().catch(() => {}); }, 15000);
    });
  }

  /** Newest profile wins. On a fresh install the Drive copy always comes back. */
  private async syncProfile() {
    const s = this.settings.current();
    let r: SyncedProfile | null = null;
    try { const b = await this.drive.downloadProfile(); r = b ? JSON.parse(new TextDecoder().decode(b)) : null; } catch { r = null; }
    if (r && r.name?.trim() && (!s.registered || r.m > s.profileUpdatedAt)) {
      let photo: string | null = null;
      if (r.photo) {
        if (!(await this.images.hasName(r.photo))) { const b = await this.drive.downloadImage(r.photo); if (b) await this.images.writeNamed(r.photo, b); }
        if (await this.images.hasName(r.photo)) photo = r.photo;
      }
      this.settings.saveProfile({ name: r.name, mobile: r.mobile ?? '', email: r.email ?? '', photoPath: photo }, r.m);
    } else if (s.registered && s.profile.name.trim() && (!r || s.profileUpdatedAt > r.m)) {
      const p = s.profile;
      const photoName = p.photoPath ? p.photoPath.substring(p.photoPath.lastIndexOf('/') + 1) : null;
      if (photoName && !(await this.drive.imageNames()).has(photoName)) { const b = await this.images.readName(photoName); if (b) await this.drive.uploadImage(photoName, b); }
      const out: SyncedProfile = { name: p.name, mobile: p.mobile, email: p.email, photo: photoName, m: s.profileUpdatedAt };
      await this.drive.uploadProfile(new TextEncoder().encode(JSON.stringify(out)));
    }
  }
}
