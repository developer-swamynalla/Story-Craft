/** Word counts, dates, tags and small formatting helpers (same rules as the app). */

const WORD = /[\p{L}\p{M}\p{N}'’-]+/gu;

export const TextStats = {
  /** Counts words in any script (English, Telugu, Hindi, Tamil ...): runs of letters/digits. */
  words(text: string): number { return (text.match(WORD) ?? []).length; },
  characters(text: string): number { return text.length; },
  charactersNoSpaces(text: string): number { return text.replace(/\s/g, '').length; },
  /** Reading time in minutes at ~200 words per minute, minimum 1 when there is any text. */
  readingMinutes(text: string): number { const w = TextStats.words(text); return w === 0 ? 0 : Math.max(1, Math.floor((w + 199) / 200)); },
  /** All start indices of [query] in [text], case-insensitive. */
  findAll(text: string, query: string): number[] {
    if (!query) return [];
    const t = text.toLowerCase(), q = query.toLowerCase(), out: number[] = [];
    let i = t.indexOf(q);
    while (i >= 0) { out.push(i); i = t.indexOf(q, i + q.length); }
    return out;
  },
};

export const Ordering = {
  move<T>(list: T[], from: number, to: number): T[] {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
    const m = list.slice(); const [item] = m.splice(from, 1); m.splice(to, 0, item); return m;
  },
};

/** Bounded undo/redo stack for editors. */
export class UndoHistory<T> {
  private undoStack: T[] = []; private redoStack: T[] = [];
  constructor(private capacity = 200) {}
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  record(previous: T) { this.undoStack.push(previous); if (this.undoStack.length > this.capacity) this.undoStack.shift(); this.redoStack = []; }
  undo(current: T): T | null { const p = this.undoStack.pop(); if (p === undefined) return null; this.redoStack.push(current); return p; }
  redo(current: T): T | null { const n = this.redoStack.pop(); if (n === undefined) return null; this.undoStack.push(current); return n; }
  clear() { this.undoStack = []; this.redoStack = []; }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number) => String(n).padStart(2, '0');

export const Dates = {
  dateTime(ms: number): string {
    if (ms <= 0) return '—';
    const d = new Date(ms); let h = d.getHours(); const ap = h < 12 ? 'am' : 'pm'; h = h % 12 || 12;
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${h}:${pad2(d.getMinutes())} ${ap}`;
  },
  date(ms: number): string { if (ms <= 0) return '—'; const d = new Date(ms); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; },
  fileStamp(ms = Date.now()): string { const d = new Date(ms); return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}`; },
  relative(ms: number, now = Date.now()): string {
    if (ms <= 0) return 'never';
    const min = Math.floor(Math.max(0, now - ms) / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return `${min} min ago`;
    if (min < 60 * 24) return `${Math.floor(min / 60)} h ago`;
    if (min < 60 * 24 * 7) return `${Math.floor(min / (60 * 24))} d ago`;
    return Dates.date(ms);
  },
};

export const Tags = {
  parse(raw: string): string[] {
    const seen = new Set<string>(); const out: string[] = [];
    for (const t of (raw ?? '').split(',').map(s => s.trim()).filter(Boolean)) { const k = t.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(t); } }
    return out;
  },
  join(tags: string[]) { return tags.join(', '); },
};

export const Files = {
  /** A filesystem-safe name for exported files. */
  safeName(name: string): string { return (name.trim() || 'Untitled').replace(/[\\/:*?"<>|\n\r\t]/g, '_').slice(0, 60); },
};

/** "1 scene", "3 scenes". */
export function plural(n: number, one: string, many = one + 's'): string { return `${n} ${n === 1 ? one : many}`; }
/** "07" for 7. */
export function twoDigits(n: number): string { return String(n).padStart(2, '0'); }
/** At most [decimals] decimals, dropping trailing zeros ("2.5", "3"). */
export function decimal(v: number, decimals: number): string {
  const f = Math.pow(10, decimals); const r = Math.round(v * f) / f;
  return String(r);
}
/** Number with grouping, e.g. 1,25,000.5 (Indian grouping like the phone in India). */
export function formatNumber(v: number, maxDecimals: number): string {
  try { return new Intl.NumberFormat(navigator.language || 'en-IN', { maximumFractionDigits: maxDecimals }).format(v); } catch { return decimal(v, maxDecimals); }
}
export function initials(name: string): string {
  return name.split(' ').filter(s => s.trim()).slice(0, 2).map(s => Array.from(s)[0] ?? '').join('').toUpperCase();
}
export function firstName(name: string): string { return name.trim().split(' ')[0] ?? ''; }
/** Kotlin String.hashCode, so the same title gets the same poster colours as on the phone. */
export function javaHash(s: string): number { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0; return h; }
export function uuid(): string { return crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }); }
