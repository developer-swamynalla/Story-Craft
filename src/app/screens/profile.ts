import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { SettingsService } from '../data/settings';
import { ImageStore } from '../data/images';
import { Field, ImageViewer, pickAndStore, ProfileAvatar } from '../ui/common';
import { TopBar } from '../ui/shell';
import { Nav } from '../ui/nav';
import { deviceWord, isNativeApp, showToast } from '../platform/platform';
import { SyncManager } from '../sync/sync-manager';
import { GoogleAuth } from '../sync/drive';

/** Phone numbers: optional leading +, then 10 to 15 digits (spaces and dashes ignored). */
export function isValidMobile(raw: string): boolean {
  const digits = raw.trim().replace(/^\+/, '').replace(/[ -]/g, '');
  return digits.length >= 10 && digits.length <= 15 && /^\d+$/.test(digits);
}

/** First start after a fresh install: sign in with the same Gmail and the profile and all stories come back. */
@Component({
  selector: 'sc-restore-from-drive', standalone: true,
  template: `<div class="box col center">
    <div class="title-medium">Used Story Craft before?</div>
    <div class="body-small" style="text-align:center;margin-top:4px">Sign in with the Google account you synced with. Your profile and all your stories come back.</div>
    <button class="btn filled w-full" style="height:48px;margin-top:12px" [disabled]="busy()" (click)="restore()">
      @if (busy()) { <span class="spinner s16" style="border-color:var(--on-primary);border-right-color:transparent"></span>Restoring… }
      @else { <span class="mi mo s20">cloud_sync</span>Restore from Google Drive }
    </button>
    <div class="label-small" style="margin-top:4px">New here? Just fill in your details below.</div>
  </div>`,
  styles: ['.box{background:var(--secondary-container);color:var(--on-secondary-container);border-radius:18px;padding:16px;width:100%}'],
})
export class RestoreFromDriveCard {
  private sync = inject(SyncManager);
  private settings = inject(SettingsService);
  busy = signal(false);
  async restore() {
    this.busy.set(true);
    try {
      await GoogleAuth.signIn();
      const first = await this.sync.prepareFirstSync();
      await this.sync.enable(first.account, false);
      showToast(this.settings.current().registered ? 'Welcome back! Everything is restored.' : 'Your stories are back. No profile was found in Drive, so please fill it in once.', true);
    } catch (e: any) { showToast(e?.message ?? "Couldn't restore from Google Drive", true); }
    this.busy.set(false);
  }
}

/** Profile setup (first start) and editing (from Settings). The name is used on the dashboard, title pages and watermarks. */
@Component({
  selector: 'sc-profile', standalone: true, imports: [TopBar, Field, ProfileAvatar, ImageViewer, RestoreFromDriveCard],
  template: `<div class="screen">
    @if (!firstRun()) { <sc-topbar title="Your profile" (goBack)="nav.back()" /> }
    <div class="screen-body scroll-y">
      <div class="col gap-14" style="max-width:520px;margin:0 auto;padding:16px 24px;align-items:center" [style.padding-top]="firstRun() ? 'calc(var(--safe-top) + 28px)' : null">
        @if (firstRun()) {
          <div class="headline-medium" style="text-align:center">Welcome to Story Craft</div>
          <div class="body-medium c-variant" style="text-align:center">Set up your profile. It takes a few seconds.</div>
          <sc-restore-from-drive />
        }
        <div class="avatar" (click)="photo() ? preview.set(true) : pick()">
          <sc-avatar [profile]="{ name: name(), mobile: '', email: '', photoPath: photo() }" [size]="112" />
          <span class="cam"><span class="mi s18">photo_camera</span></span>
        </div>
        @if (photo()) { <button class="btn text" (click)="photo.set(null)">Remove photo</button> }
        <div class="w-full"><sc-field label="Your name" [(value)]="name" caps="words" />
          @if (tried() && !nameOk()) { <div class="err">Please enter your name</div> }</div>
        <div class="w-full"><sc-field label="Mobile number" [value]="mobile()" (valueChange)="setMobile($event)" type="tel" inputMode="tel" />
          @if (tried() && !mobileOk()) { <div class="err">Enter 10 to 15 digits</div> }</div>
        <div class="w-full"><sc-field label="Email (optional)" [value]="email()" (valueChange)="email.set($event.trim())" type="email" inputMode="email" caps="none" />
          @if (tried() && !emailOk()) { <div class="err">Check the email address</div> }</div>
        <div class="row gap-6 w-full"><span class="mi mo s16 c-variant">lock</span>
          <span class="body-small c-variant">{{ settings.settings().syncAccount ? 'Saved on this ' + device + ' and in your own Google Drive (sync).' : 'Saved only on this ' + device + '. Never sent anywhere.' }}</span></div>
        <button class="btn filled w-full" style="height:52px" (click)="save()">{{firstRun() ? 'Get started' : 'Save profile'}}</button>
      </div>
    </div>
  </div>
  @if (preview() && photo()) {
    <sc-image-viewer [path]="photo()!" (dismiss)="preview.set(false)" (change)="preview.set(false); pick()" (remove)="preview.set(false); photo.set(null)" />
  }`,
  styles: [`.avatar{position:relative;padding:8px 0;cursor:pointer}
    .cam{position:absolute;right:0;bottom:8px;width:36px;height:36px;border-radius:50%;background:var(--primary);color:var(--on-primary);display:flex;align-items:center;justify-content:center}
    .err{color:var(--error);font-size:.75rem;padding:4px 16px 0 16px}`],
})
export class ProfileScreen implements OnInit {
  native = isNativeApp;
  nav = inject(Nav);
  settings = inject(SettingsService);
  private images = inject(ImageStore);
  private sync = inject(SyncManager);
  firstRun = input(false);
  device = deviceWord();
  name = signal(''); mobile = signal(''); email = signal(''); photo = signal<string | null>(null);
  tried = signal(false); preview = signal(false);
  nameOk = computed(() => !!this.name().trim());
  mobileOk = computed(() => isValidMobile(this.mobile()));
  emailOk = computed(() => !this.email().trim() || /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(this.email().trim()));

  ngOnInit() {
    const p = this.settings.current().profile;
    this.name.set(p.name); this.mobile.set(p.mobile); this.email.set(p.email); this.photo.set(p.photoPath);
  }
  setMobile(v: string) { this.mobile.set(v.replace(/[^\d+ -]/g, '').slice(0, 18)); }
  async pick() { const p = await pickAndStore(this.images); if (p) this.photo.set(p); }
  save() {
    this.tried.set(true);
    if (!this.nameOk() || !this.mobileOk() || !this.emailOk()) return;
    this.settings.saveProfile({ name: this.name(), mobile: this.mobile(), email: this.email(), photoPath: this.photo() });
    this.sync.requestSync();
    if (!this.firstRun()) this.nav.back();
  }
}
