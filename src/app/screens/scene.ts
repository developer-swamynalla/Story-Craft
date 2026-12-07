import { Component, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { Character, IntExt, INT_EXTS, Scene, TIMES_OF_DAY, TimeOfDay } from '../data/models';
import { StudioRepository } from '../data/studio';
import { ScreenplayFormatter } from '../domain/screenplay';
import { AutoSave } from '../ui/autosave';
import { ConfirmDialog, Field, Picker, SaveIndicator, WindowSize } from '../ui/common';
import { Nav } from '../ui/nav';
import { ExportRequest } from '../export/export-manager';
import { ExportSheet } from './parts';

@Component({
  selector: 'sc-scene-detail', standalone: true, imports: [Field, Picker, SaveIndicator, ConfirmDialog, ExportSheet],
  template: `<div class="screen">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" (click)="save.flush(); nav.back()"><span class="mi">arrow_back</span></button>
      <div class="title"><div class="main ellipsis">{{scene() ? number(scene()!.sceneNumber) : 'Scene'}}</div>
        <sc-save-indicator [status]="save.status()" [lastSaved]="save.lastSaved()" /></div>
      <button class="icon-btn" aria-label="Export scene" (click)="save.flush(); exporting.set(true)"><span class="mi mo">ios_share</span></button>
      <button class="icon-btn" aria-label="Delete scene" (click)="confirmDelete.set(true)"><span class="mi mo">delete</span></button>
    </div>
    @if (scene(); as s) {
      <div class="screen-body scroll-y">
        <div class="col gap-14" style="padding:16px;max-width:1200px;margin:0 auto">
          <button class="btn filled w-full" (click)="save.flush(); nav.go(['/sceneScript', s.id])"><span class="mi mo s18">description</span>Write this scene's screenplay</button>
          <div class="cols" [class.wide]="win.wide()">
            <div class="col gap-14">
              <div class="card pad col gap-10">
                <div class="label-large c-primary">Scene heading</div>
                <div class="row gap-10">
                  <sc-field style="flex:.4 1 0" label="No." [value]="'' + s.sceneNumber" inputMode="numeric" (valueChange)="setNumber($event)" />
                  <sc-field style="flex:1 1 0" label="Scene title" [value]="s.title" (valueChange)="edit({ title: $event })" />
                </div>
                <div class="row gap-10">
                  <sc-picker class="grow" label="Interior / Exterior" [options]="intExts" [selected]="s.intExt" [labelOf]="intExtLabel" (changed)="edit({ intExt: $event })" />
                  <sc-picker class="grow" label="Day / Night" [options]="times" [selected]="s.timeOfDay" [labelOf]="timeLabel" (changed)="edit({ timeOfDay: $event })" />
                </div>
                <sc-field label="Location" [value]="s.location" caps="characters" (valueChange)="edit({ location: $event })" />
                <div class="row"><span class="grow body-large">Flashback</span>
                  <button class="switch" role="switch" [class.on]="s.isFlashback" [attr.aria-checked]="s.isFlashback" (click)="edit({ isFlashback: !s.isFlashback })"></button></div>
                <div class="title-small c-primary">{{heading(s)}}</div>
              </div>
              <div class="card pad col gap-8">
                <div class="label-large c-primary">Characters appearing</div>
                @if (!chars().length) { <div class="body-small c-variant">Add characters in the Characters tab to tag them here.</div> }
                <div class="row wrap gap-6">
                  @for (c of chars(); track c.id) {
                    <button class="chip" [class.selected]="selected().has(c.id)" (click)="toggle(c.id)">{{c.name}}</button>
                  }
                </div>
              </div>
              <div class="card pad col gap-10">
                <div class="label-large c-primary">Timing & tone</div>
                <sc-field label="Approximate duration (minutes)" inputMode="decimal" [value]="duration(s)" (valueChange)="setDuration($event)" />
                <sc-field label="Emotional tone" placeholder="Tense, joyful, heartbreaking…" [value]="s.emotionalTone" (valueChange)="edit({ emotionalTone: $event })" />
                <sc-field label="Purpose of the scene" [multi]="true" [minLines]="2" [value]="s.purpose" (valueChange)="edit({ purpose: $event })" />
              </div>
            </div>
            <div class="col gap-14">
              <div class="card pad col gap-10">
                <div class="label-large c-primary">Content</div>
                <sc-field label="Scene description" [multi]="true" [minLines]="4" [value]="s.description" (valueChange)="edit({ description: $event })" />
                <sc-field label="Action" [multi]="true" [minLines]="3" [value]="s.action" (valueChange)="edit({ action: $event })" />
                <sc-field label="Dialogue notes" [multi]="true" [minLines]="3" [value]="s.dialogueNotes" (valueChange)="edit({ dialogueNotes: $event })" />
              </div>
              <div class="card pad col gap-10">
                <div class="label-large c-primary">Notes</div>
                <sc-field label="Director's notes" [multi]="true" [minLines]="3" [value]="s.directorNotes" (valueChange)="edit({ directorNotes: $event })" />
                <sc-field label="Continuity notes" placeholder="Costume, props, injuries, time of day carried between scenes…" [multi]="true" [minLines]="3"
                  [value]="s.continuityNotes" (valueChange)="edit({ continuityNotes: $event })" />
              </div>
            </div>
          </div>
          <div style="height:80px"></div>
        </div>
      </div>
    }
  </div>
  @if (confirmDelete()) {
    <sc-confirm title="Delete this scene?" text="The scene details and its screenplay will be removed permanently." confirmLabel="Delete" [destructive]="true"
      (confirm)="remove()" (dismiss)="confirmDelete.set(false)" />
  }
  @if (exporting()) {
    <sc-export-sheet [title]="scene() ? number(scene()!.sceneNumber) : 'Scene'" [requests]="exportRequests" (dismiss)="exporting.set(false)" />
  }`,
  styles: [`.cols{display:grid;gap:14px;grid-template-columns:1fr;align-items:start}
    .cols.wide{grid-template-columns:1fr 1fr}
    .gap-14{gap:14px}.gap-10{gap:10px}.gap-6{gap:6px}.wrap{flex-wrap:wrap}`],
})
export class SceneDetailScreen implements OnInit, OnDestroy {
  nav = inject(Nav);
  win = inject(WindowSize);
  private studio = inject(StudioRepository);
  idParam = input<string>('', { alias: 'id' });
  private id = 0;
  intExts = INT_EXTS; times = [...TIMES_OF_DAY] as TimeOfDay[];
  intExtLabel = (v: IntExt) => IntExt[v]; timeLabel = (t: TimeOfDay) => t.charAt(0) + t.slice(1).toLowerCase();
  number = ScreenplayFormatter.sceneNumberLabel; heading = (s: Scene) => ScreenplayFormatter.heading(s);
  scene = signal<Scene | null>(null);
  chars = signal<Character[]>([]);
  selected = signal<Set<number>>(new Set());
  confirmDelete = signal(false); exporting = signal(false);
  exportRequests: ExportRequest[] = [];
  save = new AutoSave<Scene>(s => this.studio.updateScene(s));

  async ngOnInit() {
    this.id = Number(this.idParam());
    this.exportRequests = [{ kind: 'SCENE_PDF', itemId: this.id }, { kind: 'SCENE_TXT', itemId: this.id }];
    const s = await this.studio.getScene(this.id);
    if (!s) { this.nav.back(); return; }
    this.scene.set(s);
    this.chars.set(await this.studio.characters(s.movieId));
    this.selected.set(new Set(await this.studio.sceneCharacterIds(this.id)));
  }
  ngOnDestroy() { this.save.dispose(); }

  edit(p: Partial<Scene>) { const s = this.scene(); if (!s) return; const n = { ...s, ...p }; this.scene.set(n); this.save.submit(n); }
  setNumber(v: string) { const n = parseInt(v.replace(/\D/g, '').slice(0, 4), 10); if (!isNaN(n)) this.edit({ sceneNumber: n }); }
  duration(s: Scene) { const d = s.durationMinutes; return d == null ? '' : d % 1 === 0 ? String(Math.trunc(d)) : String(d); }
  setDuration(v: string) {
    const t = v.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 6); const n = parseFloat(t);
    this.edit({ durationMinutes: t && !isNaN(n) ? n : null });
  }
  toggle(id: number) {
    const next = new Set(this.selected()); if (next.has(id)) next.delete(id); else next.add(id);
    this.selected.set(next); this.studio.setSceneCharacters(this.id, next);
  }
  async remove() {
    await this.save.flush();
    const fresh = await this.studio.getScene(this.id);
    if (fresh) await this.studio.deleteScene(fresh);
    this.nav.back();
  }
}
