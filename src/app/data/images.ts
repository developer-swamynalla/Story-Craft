import { Injectable } from '@angular/core';
import { db } from './db';
import { uuid } from '../domain/utils';

const MAX_SIZE = 4096;

/** File name of a stored picture path (the phone keeps full paths; the web keeps just the name). */
export const imageName = (path: string) => path.substring(path.lastIndexOf('/') + 1);

/**
 * Posters, character photos and visual references are copied into the app's own storage on this device,
 * so they survive the original photo being deleted. Stored in high quality (up to 4096px, JPEG 95%).
 */
@Injectable({ providedIn: 'root' })
export class ImageStore {
  private urls = new Map<string, Promise<string | null>>();

  /** Shrinks a picked photo to at most 4096px as JPEG 95% and stores it. Returns its stored path. */
  async importFile(file: Blob): Promise<string | null> {
    try {
      const jpeg = await shrinkToJpeg(file, MAX_SIZE);
      if (!jpeg) return null;
      const name = `img_${uuid()}.jpg`;
      await db.images.put({ name, blob: jpeg });
      return name;
    } catch { return null; }
  }

  async delete(path: string) {
    const name = imageName(path);
    await db.images.delete(name);
    this.forget(name);
  }

  /** Makes an independent copy (used when duplicating projects). */
  async copy(path: string): Promise<string | null> {
    const src = await db.images.get(imageName(path));
    if (!src) return null;
    const ext = src.name.includes('.') ? src.name.substring(src.name.lastIndexOf('.') + 1) : 'jpg';
    const name = `img_${uuid()}.${ext}`;
    await db.images.put({ name, blob: src.blob });
    return name;
  }

  async readBytes(path: string): Promise<Uint8Array | null> {
    const r = await db.images.get(imageName(path));
    return r ? new Uint8Array(await r.blob.arrayBuffer()) : null;
  }
  async readBlob(path: string): Promise<Blob | null> { return (await db.images.get(imageName(path)))?.blob ?? null; }

  /** Writes picture bytes from a backup under a fresh unique name. Returns the stored path. */
  async writeNew(originalName: string, bytes: Uint8Array): Promise<string> {
    const ext = originalName.includes('.') ? originalName.substring(originalName.lastIndexOf('.') + 1) : 'jpg';
    const name = `img_${uuid()}.${ext}`;
    await db.images.put({ name, blob: new Blob([bytes as BlobPart], { type: mimeOf(name) }) });
    return name;
  }

  // Sync keeps a picture's file name the same on every device.
  async hasName(name: string) { return (await db.images.where('name').equals(name).count()) > 0; }
  pathForName(name: string) { return name; }
  async readName(name: string) { return this.readBytes(name); }
  async writeNamed(name: string, bytes: Uint8Array) {
    if (name.includes('/') || name.includes('\\') || name.startsWith('.')) throw new Error('Bad picture name');
    await db.images.put({ name, blob: new Blob([bytes as BlobPart], { type: mimeOf(name) }) });
    this.forget(name);
  }

  /** A URL the page can show, or null when the picture is missing. */
  url(path: string | null | undefined): Promise<string | null> {
    if (!path) return Promise.resolve(null);
    const name = imageName(path);
    let p = this.urls.get(name);
    if (!p) {
      p = db.images.get(name).then(r => (r ? URL.createObjectURL(r.blob) : null));
      p.then(u => { if (!u) this.urls.delete(name); });
      this.urls.set(name, p);
    }
    return p;
  }

  private forget(name: string) {
    const p = this.urls.get(name);
    if (p) { this.urls.delete(name); p.then(u => u && setTimeout(() => URL.revokeObjectURL(u), 5000)); }
  }
}

export function mimeOf(name: string) { return name.toLowerCase().endsWith('.png') ? 'image/png' : name.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg'; }

/** Decodes a picture (upright, as the camera took it), shrinks it to at most [max] pixels and returns JPEG. */
export async function shrinkToJpeg(file: Blob, max: number): Promise<Blob | null> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as any); } catch { return null; }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return new Promise(res => c.toBlob(b => res(b), 'image/jpeg', 0.95));
}
