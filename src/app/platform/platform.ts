import { signal } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** True inside the Android app (the same web app wrapped with Capacitor). */
export const isNativeApp = Capacitor.isNativePlatform();

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = rej; r.readAsDataURL(blob); });
}

/** True on iPhone and iPad (Safari or the home-screen app). */
export const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/.test(navigator.userAgent);
/** "phone" / "tablet" / "iPhone" / "iPad" / "computer", for friendly wording. */
export function deviceWord(): string {
  if (/iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone|iPod/.test(navigator.userAgent)) return 'iPhone';
  if (isAndroid) return Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'phone';
  return 'computer';
}

// ---------- Toasts ----------
export const toastText = signal<string | null>(null);
let toastTimer: any;
/** A short message at the bottom of the screen. */
export function showToast(message: string, long = false) {
  toastText.set(message);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastText.set(null), long ? 3500 : 2000);
}

// ---------- Files ----------
/** Opens the system picker for one file. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept; input.style.display = 'none';
    let done = false;
    input.onchange = () => { done = true; resolve(input.files?.[0] ?? null); input.remove(); };
    // Cancelled pickers fire no event in every browser; focus coming back is the best hint.
    window.addEventListener('focus', () => setTimeout(() => { if (!done) { resolve(null); input.remove(); } }, 1200), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}
export const pickImage = () => pickFile('image/*');

/** Saves a copy of a file where the browser keeps downloads (or a place the user chooses). */
export async function saveFile(blob: Blob, fileName: string): Promise<boolean | null> {
  if (isNativeApp) {
    // In the Android app: saved to Documents/Story Craft on the phone.
    try {
      await Filesystem.writeFile({ path: `Story Craft/${fileName}`, data: await blobToBase64(blob), directory: Directory.Documents, recursive: true });
      showToast(`Saved in Documents/Story Craft`, true);
      return true;
    } catch (e) { console.error(e); return false; }
  }
  const w = window as any;
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const h = await w.showSaveFilePicker({ suggestedName: fileName });
      const s = await h.createWritable(); await s.write(blob); await s.close();
      return true;
    } catch (e: any) { if (e?.name === 'AbortError') return null; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}

/** True when this browser can hand a file to other apps (WhatsApp, Gmail, Drive…). */
export function canShareFiles(): boolean {
  if (isNativeApp) return true;
  try { return !!navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] }); } catch { return false; }
}
/** Opens the share sheet for a file, or downloads it where sharing isn't available. */
export async function shareFile(blob: Blob, fileName: string, title: string) {
  if (isNativeApp) {
    try {
      const w = await Filesystem.writeFile({ path: `share/${fileName}`, data: await blobToBase64(blob), directory: Directory.Cache, recursive: true });
      await Share.share({ title, files: [w.uri], dialogTitle: title });
    } catch (e: any) { if (!String(e?.message ?? e).toLowerCase().includes('cancel')) console.error(e); }
    return;
  }
  const file = new File([blob], fileName, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return; } catch (e: any) { if (e?.name === 'AbortError') return; }
  }
  await saveFile(blob, fileName);
}

/** Copies text so it can be pasted in any app. */
export async function copyToClipboard(text: string) {
  try { await navigator.clipboard.writeText(text); showToast('Copied'); } catch { showToast('Could not copy'); }
}

// ---------- Keep the screen on ----------
let wakeLock: any = null;
let wantWake = false;
/** The Android app's bars, screen and icon controls (SystemBarsPlugin.java). */
export const SystemBars = registerPlugin<{
  setStyle(o: { dark: boolean }): Promise<void>; keepScreenOn(o: { on: boolean }): Promise<void>; immersive(o: { on: boolean }): Promise<void>;
  setIcon(o: { palette: string }): Promise<void>;
}>('SystemBars');
export async function keepScreenOn(on: boolean) {
  wantWake = on;
  if (isNativeApp) { try { await SystemBars.keepScreenOn({ on }); } catch { /* old app shell */ } return; }
  try {
    if (on && !wakeLock && (navigator as any).wakeLock) { wakeLock = await (navigator as any).wakeLock.request('screen'); wakeLock.addEventListener('release', () => (wakeLock = null)); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not allowed right now */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wantWake) keepScreenOn(true); });

// ---------- Full screen while writing ----------
export async function immersive(on: boolean) {
  if (isNativeApp) { try { await SystemBars.immersive({ on }); } catch { /* old app shell */ } return; }
  try {
    if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' } as any);
    if (!on && document.fullscreenElement) await document.exitFullscreen();
  } catch { /* not allowed */ }
}

// ---------- Microphone ----------
export async function micAllowed(): Promise<boolean> {
  if (isNativeApp) { try { return (await registerPlugin<any>('Dictation').micGranted()).granted; } catch { return false; } }
  try { const p = await (navigator.permissions as any).query({ name: 'microphone' }); return p.state === 'granted'; } catch { return false; }
}
export async function requestMic(): Promise<boolean> {
  if (isNativeApp) { try { return (await registerPlugin<any>('Dictation').requestMic()).granted; } catch { return false; } }
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); return true; } catch { return false; }
}
