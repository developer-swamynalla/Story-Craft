import { db } from '../data/db';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { isNativeApp } from './platform';

const NATIVE_DIR = 'Story Craft/Backups';
function b64(blob: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = rej; r.readAsDataURL(blob); });
}

/**
 * Automatic backups into a folder the user picked (Chrome and Edge on computers can write into a real folder).
 * Browsers that can't (phones, Safari, Firefox) don't offer this; a manual backup download works everywhere.
 */
export const BackupFolder = {
  get supported(): boolean { return isNativeApp || typeof (window as any).showDirectoryPicker === 'function'; },

  async pick(): Promise<string | null> {
    if (isNativeApp) return 'Documents/' + NATIVE_DIR;
    try {
      const dir = await (window as any).showDirectoryPicker({ id: 'storycraft-backups', mode: 'readwrite' });
      await db.kv.put({ key: 'backupFolder', value: dir });
      return dir.name as string;
    } catch { return null; }
  },

  async handle(): Promise<any | null> {
    const dir = (await db.kv.get('backupFolder'))?.value;
    if (!dir) return null;
    try {
      let p = await dir.queryPermission?.({ mode: 'readwrite' });
      if (p !== 'granted') p = await dir.requestPermission?.({ mode: 'readwrite' });
      return p === 'granted' ? dir : null;
    } catch { return null; }
  },

  async write(fileName: string, blob: Blob): Promise<boolean> {
    if (isNativeApp) {
      try { await Filesystem.writeFile({ path: `${NATIVE_DIR}/${fileName}`, data: await b64(blob), directory: Directory.Documents, recursive: true }); return true; }
      catch { return false; }
    }
    const dir = await BackupFolder.handle();
    if (!dir) return false;
    const f = await dir.getFileHandle(fileName, { create: true });
    const w = await f.createWritable(); await w.write(blob); await w.close();
    return true;
  },

  /** Deletes older automatic backups, keeping the newest [keep]. */
  async prune(prefixes: string[], keep: number) {
    if (isNativeApp) {
      try {
        const r = await Filesystem.readdir({ path: NATIVE_DIR, directory: Directory.Documents });
        const names = r.files.map(f => f.name).filter(n => prefixes.some(p => n.startsWith(p))).sort().reverse();
        for (const n of names.slice(keep)) await Filesystem.deleteFile({ path: `${NATIVE_DIR}/${n}`, directory: Directory.Documents }).catch(() => {});
      } catch { /* nothing yet */ }
      return;
    }
    const dir = await BackupFolder.handle();
    if (!dir) return;
    const names: string[] = [];
    for await (const [name] of dir.entries()) if (prefixes.some(p => name.startsWith(p))) names.push(name);
    names.sort().reverse();
    for (const n of names.slice(keep)) await dir.removeEntry(n).catch(() => {});
  },

  displayName(folder: string | null) { return folder ?? 'Not chosen'; },
};
