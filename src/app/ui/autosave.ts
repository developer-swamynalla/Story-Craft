import { signal } from '@angular/core';

export type SaveStatus = 'SAVED' | 'PENDING' | 'SAVING' | 'ERROR';

/**
 * Debounced, crash-safe autosave: every edit is written [delayMs] after typing pauses; [flush] writes now
 * (called when leaving a screen or when the app goes to the background).
 */
export class AutoSave<T> {
  readonly status = signal<SaveStatus>('SAVED');
  readonly lastSaved = signal(0);
  private pending: T | null = null;
  private timer: any;
  private chain: Promise<void> = Promise.resolve();
  private static all = new Set<AutoSave<any>>();

  constructor(private save: (value: T) => Promise<void>, private delayMs = 700) { AutoSave.all.add(this); }

  submit(value: T) {
    this.pending = value;
    this.status.set('PENDING');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.pending === null) return this.chain;
    this.chain = this.chain.then(() => this.write());
    return this.chain;
  }

  private async write() {
    const value = this.pending;
    if (value === null) return;
    this.pending = null;
    this.status.set('SAVING');
    try {
      await this.save(value);
      this.lastSaved.set(Date.now());
      this.status.set(this.pending === null ? 'SAVED' : 'PENDING');
    } catch {
      if (this.pending === null) this.pending = value;
      this.status.set('ERROR');
      this.timer = setTimeout(() => this.flush(), 2000);
    }
  }

  get hasPending() { return this.pending !== null; }
  dispose() { this.flush(); AutoSave.all.delete(this); }

  /** Writes every waiting edit (the app is going to the background). */
  static flushAll() { for (const a of AutoSave.all) a.flush(); }
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') AutoSave.flushAll(); });
window.addEventListener('pagehide', () => AutoSave.flushAll());
