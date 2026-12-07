import { GOOGLE_WEB_CLIENT_ID } from '../config';
import { SyncRemote } from './sync-engine';
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from '../platform/platform';

/** In the Android app: Android's own Google sign-in, as in the native Story Craft (see GoogleDrivePlugin.java). */
interface NativeDrive {
  authorize(o: { interactive: boolean }): Promise<{ token?: string; needsSignIn?: boolean }>;
  clearToken(o: { token: string }): Promise<void>;
}
const NativeDrive = registerPlugin<NativeDrive>('GoogleDrive');

export const SIGN_IN_AGAIN = 'Sync is paused because Google needs you to sign in again.';
export const NO_INTERNET = "No internet connection. Story Craft will sync when you're online.";
export class SyncProblem extends Error {}

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const TOKEN_KEY = 'storycraft.gtoken';

/**
 * Google sign-in for Drive sync, limited to the app's own hidden folder in the user's Drive.
 * Uses Google's own sign-in window (Google Identity Services). Google gives a web app one hour at a time,
 * so after a long break the app asks for one tap on "Sign in again".
 */
export const GoogleAuth = {
  configured(): boolean { return isNativeApp || !!GOOGLE_WEB_CLIENT_ID; },

  save(token: string) { localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: Date.now() + 50 * 60 * 1000 })); },

  /** A token now, asking Google quietly if the saved one ran out (Android app only; the website needs a tap). */
  async ensureToken(): Promise<string | null> {
    const t = GoogleAuth.token(); if (t || !isNativeApp) return t;
    try {
      const r = await NativeDrive.authorize({ interactive: false });
      if (r.token) { GoogleAuth.save(r.token); return r.token; }
      return null;
    } catch (e: any) { if (String(e?.message ?? e) === 'offline') throw new SyncProblem(NO_INTERNET); return null; }
  },

  async load(): Promise<any> {
    const w = window as any;
    if (w.google?.accounts?.oauth2) return w.google;
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => resolve(); s.onerror = () => reject(new SyncProblem(NO_INTERNET));
      document.head.appendChild(s);
    });
    return w.google;
  },

  /** Shows Google's sign-in and consent window. Must be called from a tap. */
  async signIn(hint?: string | null): Promise<string> {
    if (isNativeApp) {
      try {
        const r = await NativeDrive.authorize({ interactive: true });
        if (!r.token) throw new SyncProblem("Google didn't give access to Drive.");
        GoogleAuth.save(r.token); return r.token;
      } catch (e: any) {
        if (e instanceof SyncProblem) throw e;
        const m = String(e?.message ?? e); throw new SyncProblem(m === 'offline' ? "No internet connection. Try again when you're online." : m);
      }
    }
    if (!GoogleAuth.configured()) throw new SyncProblem("Google sign-in isn't turned on for this website yet.");
    const google = await GoogleAuth.load();
    return new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_WEB_CLIENT_ID, scope: SCOPE, hint: hint ?? undefined,
        callback: (r: any) => {
          if (r.error || !r.access_token) { reject(new SyncProblem(r.error_description || "Couldn't sign in")); return; }
          localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: r.access_token, exp: Date.now() + (Number(r.expires_in) - 60) * 1000 }));
          resolve(r.access_token);
        },
        error_callback: (e: any) => reject(new SyncProblem(e?.type === 'popup_closed' ? 'Sign-in was cancelled.' : "Couldn't open Google sign-in. Allow pop-ups for this site and try again.")),
      });
      client.requestAccessToken({ prompt: '' });
    });
  },

  /** A valid access token without asking the user, or null if they need to sign in again. */
  token(): string | null {
    try {
      const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null');
      return t && t.exp > Date.now() ? t.token : null;
    } catch { return null; }
  },
  invalidate() {
    const t = GoogleAuth.token();
    localStorage.removeItem(TOKEN_KEY);
    if (isNativeApp && t) NativeDrive.clearToken({ token: t }).catch(() => {});
  },
  signOut() {
    const t = GoogleAuth.token();
    localStorage.removeItem(TOKEN_KEY);
    if (isNativeApp) { if (t) NativeDrive.clearToken({ token: t }).catch(() => {}); return; }
    if (t) (window as any).google?.accounts?.oauth2?.revoke?.(t, () => {});
  },
};

interface HttpResult { code: number; body: Uint8Array; ok: boolean; text: string; }

/**
 * The shared copy in the user's own Google Drive, in the hidden app folder (appDataFolder): the same files the
 * phone app uses, so all devices share one copy. No other server is involved.
 */
export class DriveRemote implements SyncRemote {
  private api = 'https://www.googleapis.com/drive/v3/files';
  private uploadUrl = 'https://www.googleapis.com/upload/drive/v3/files';
  private files: Map<string, string> | null = null;
  static FILE = 'storycraft-sync.json';
  static PROFILE_FILE = 'storycraft-profile.json';

  private async call(method: string, url: string, headers: Record<string, string> = {}, body?: BodyInit): Promise<HttpResult> {
    const token = await GoogleAuth.ensureToken();
    if (!token) throw new SyncProblem(SIGN_IN_AGAIN);
    let r: Response;
    try { r = await fetch(url, { method, headers: { ...headers, Authorization: `Bearer ${token}` }, body }); }
    catch { throw new SyncProblem(NO_INTERNET); }
    if (r.status === 401) { GoogleAuth.invalidate(); throw new SyncProblem(SIGN_IN_AGAIN); }
    const bytes = new Uint8Array(await r.arrayBuffer());
    const res = { code: r.status, body: bytes, ok: r.ok, text: new TextDecoder().decode(bytes) };
    if (!r.ok) throw new SyncProblem(this.problem(res));
    return res;
  }

  private problem(r: HttpResult): string {
    let reason: string | null = null;
    try { reason = JSON.parse(r.text)?.error?.message ?? null; } catch { /* not JSON */ }
    if (r.code === 403 && reason?.toLowerCase().includes('has not been used')) return "The Google Drive API isn't turned on yet. See step 2 of the setup guide.";
    if (r.code === 403 && reason?.toLowerCase().includes('quota')) return 'Your Google Drive is full.';
    return `Google Drive said: ${reason ?? 'error ' + r.code}`;
  }

  private async list(): Promise<Map<string, string>> {
    if (this.files) return this.files;
    const out = new Map<string, string>();
    let page: string | null = null;
    do {
      const url = `${this.api}?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name)` + (page ? `&pageToken=${page}` : '');
      const o = JSON.parse((await this.call('GET', url)).text);
      for (const f of o.files ?? []) out.set(f.name, f.id);
      page = o.nextPageToken ?? null;
    } while (page);
    this.files = out;
    return out;
  }

  private async get(name: string): Promise<Uint8Array | null> {
    const id = (await this.list()).get(name);
    if (!id) return null;
    return (await this.call('GET', `${this.api}/${id}?alt=media`)).body;
  }

  private async put(name: string, bytes: Uint8Array, mime: string) {
    const id = (await this.list()).get(name);
    if (id) { await this.call('PATCH', `${this.uploadUrl}/${id}?uploadType=media`, { 'Content-Type': mime }, bytes as BodyInit); return; }
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ name, parents: ['appDataFolder'] })], { type: 'application/json' }));
    form.append('file', new Blob([bytes as BlobPart], { type: mime }));
    const r = await this.call('POST', `${this.uploadUrl}?uploadType=multipart&fields=id`, {}, form);
    (await this.list()).set(name, JSON.parse(r.text).id);
  }

  /** Starts each sync with a fresh file list (another device may have added files). */
  reset() { this.files = null; }

  download() { return this.get(DriveRemote.FILE); }
  upload(bytes: Uint8Array) { return this.put(DriveRemote.FILE, bytes, 'application/json'); }
  async imageNames() { return new Set([...(await this.list()).keys()].filter(n => !n.endsWith('.json'))); }
  downloadProfile() { return this.get(DriveRemote.PROFILE_FILE); }
  uploadProfile(bytes: Uint8Array) { return this.put(DriveRemote.PROFILE_FILE, bytes, 'application/json'); }
  uploadImage(name: string, bytes: Uint8Array) { return this.put(name, bytes, name.endsWith('.png') ? 'image/png' : 'image/jpeg'); }
  async downloadImage(name: string) { try { return await this.get(name); } catch { return null; } }

  /** The signed-in account's email, for Settings. */
  async accountEmail(): Promise<string | null> {
    try { return JSON.parse((await this.call('GET', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).text)?.user?.emailAddress ?? null; }
    catch { return null; }
  }
}
