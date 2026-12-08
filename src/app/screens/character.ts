import { Component, computed, inject, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { Character, CHARACTER_CATEGORIES, CharacterCategory, CharacterStage, KIND_LOOK, KIND_PERSONA, KIND_STAGE } from '../data/models';
import { StudioRepository } from '../data/studio';
import { AutoSave } from '../ui/autosave';
import { ConfirmDialog, ImagePickerBox, SaveIndicator, SoftField, SoftPicker, WindowSize } from '../ui/common';
import { Nav } from '../ui/nav';
import { ExportRequest } from '../export/export-manager';
import { ExportSheet } from './parts';
import { CharacterUniverses } from './universes';

/** Quick picks for a new stage; the name can be changed afterwards. */
export const STAGE_SUGGESTIONS = ['Child', 'Teen', 'Young', 'Adult', 'Middle age', 'Old'];
/** Quick picks for a new look. */
export const LOOK_SUGGESTIONS = ['Before', 'After', 'Disguise', 'Injured', 'Final look'];

const firstLine = (s: string) => s.split('\n')[0] ?? '';

/** One stage / look / personality, folded or open. A freshly added one (nothing filled in yet) opens straight away. */
@Component({
  selector: 'sc-stage-item', standalone: true, imports: [SoftField, ImagePickerBox, ConfirmDialog],
  template: `<div class="item">
    <button class="head" (click)="open.set(!open())">
      <div class="col grow" style="min-width:0;text-align:left">
        <div class="title-medium ellipsis">{{st().label.trim() || fallback()}}</div>
        @if (sub()) { <div class="body-small c-variant ellipsis">{{sub()}}</div> }
      </div>
      <span class="mi" [attr.aria-label]="open() ? 'Close' : 'Open'">{{open() ? 'expand_less' : 'expand_more'}}</span>
    </button>
    @if (open()) {
      <div class="col gap-12" style="padding-top:12px">
        <div class="row top">
          <sc-image-picker [path]="st().photoPath" label="Add photo" w="96px" h="120px" (picked)="set({ photoPath: $event })" (removed)="set({ photoPath: null })" />
          <div class="col gap-12 grow" style="margin-left:12px;min-width:0">
            @switch (kind()) {
              @case ('PERSONA') {
                <sc-soft-field label="Name of this personality" caps="words" [value]="st().label" (valueChange)="set({ label: $event })" />
                <sc-soft-field label="What brings it out" placeholder="Anger, a song, the night" [value]="st().period" (valueChange)="set({ period: $event })" />
              }
              @case ('LOOK') {
                <sc-soft-field label="Name of this look" caps="words" [value]="st().label" (valueChange)="set({ label: $event })" />
                <sc-soft-field label="When in the story" placeholder="After the interval" [value]="st().period" (valueChange)="set({ period: $event })" />
              }
              @default {
                <sc-soft-field label="Stage name" caps="words" [value]="st().label" (valueChange)="set({ label: $event })" />
                <sc-soft-field label="Age" placeholder="8, or 20–25" [value]="st().age" (valueChange)="set({ age: $event })" />
              }
            }
          </div>
        </div>
        @switch (kind()) {
          @case ('PERSONA') {
            <sc-soft-field label="Nature and behaviour" [minLines]="3" [value]="st().personality" (valueChange)="set({ personality: $event })" />
            <sc-soft-field label="Look, style and voice" [minLines]="2" [value]="st().appearance" (valueChange)="set({ appearance: $event })" />
            <sc-soft-field label="What this side does in the story" [minLines]="3" [value]="st().notes" (valueChange)="set({ notes: $event })" />
          }
          @case ('LOOK') {
            <sc-soft-field label="Face and body" placeholder="Elephant head, one tusk" [minLines]="2" [value]="st().appearance" (valueChange)="set({ appearance: $event })" />
            <sc-soft-field label="Costume, make-up and props" [minLines]="3" [value]="st().notes" (valueChange)="set({ notes: $event })" />
            <sc-soft-field label="How the change happens" [minLines]="2" [value]="st().personality" (valueChange)="set({ personality: $event })" />
          }
          @default {
            <sc-soft-field label="Played by (actor)" caps="words" [value]="st().actor" (valueChange)="set({ actor: $event })" />
            <sc-soft-field label="When in the story" placeholder="Flashback, 1985 · First half" [value]="st().period" (valueChange)="set({ period: $event })" />
            <sc-soft-field label="Look at this age" [minLines]="2" [value]="st().appearance" (valueChange)="set({ appearance: $event })" />
            <sc-soft-field label="Personality at this age" [minLines]="2" [value]="st().personality" (valueChange)="set({ personality: $event })" />
            <sc-soft-field label="What happens to them here" [minLines]="3" [value]="st().notes" (valueChange)="set({ notes: $event })" />
          }
        }
        <div class="row">
          <button class="icon-btn" aria-label="Move up" [disabled]="first()" (click)="move.emit(-1)"><span class="mi">keyboard_arrow_up</span></button>
          <button class="icon-btn" aria-label="Move down" [disabled]="last()" (click)="move.emit(1)"><span class="mi">keyboard_arrow_down</span></button>
          <div class="spacer"></div>
          <button class="btn text" (click)="confirm.set(true)"><span class="mi mo s18">delete</span>Remove</button>
        </div>
      </div>
    }
  </div>
  @if (confirm()) {
    <sc-confirm [title]="'Remove ' + (st().label.trim() || 'this') + '?'" text="It and its notes will be removed. The character stays." confirmLabel="Remove"
      [destructive]="true" (confirm)="remove.emit()" (dismiss)="confirm.set(false)" />
  }`,
  styles: [`.item{border:1px solid var(--outline-variant);border-radius:var(--r-md);padding:12px}
    .head{display:flex;align-items:center;width:100%;border:none;background:none;padding:0;cursor:pointer;color:var(--on-surface)}
    .gap-12{gap:12px}`],
})
export class StageItem implements OnInit {
  st = input.required<CharacterStage>();
  kind = input<string>(KIND_STAGE);
  first = input(false); last = input(false);
  edit = output<CharacterStage>(); move = output<number>(); remove = output<void>();
  open = signal(false); confirm = signal(false);
  ngOnInit() { const s = this.st(); this.open.set(!s.age.trim() && !s.actor.trim() && !s.notes.trim() && !s.personality.trim() && !s.appearance.trim() && !s.period.trim()); }
  fallback = computed(() => (this.kind() === KIND_PERSONA ? 'Personality' : this.kind() === KIND_LOOK ? 'Look' : 'Stage'));
  sub = computed(() => {
    const s = this.st();
    if (this.kind() === KIND_PERSONA) return firstLine(s.personality);
    if (this.kind() === KIND_LOOK) return firstLine(s.period);
    return [s.age.trim() ? `Age ${s.age}` : null, s.actor.trim() ? `Played by ${s.actor}` : null].filter(Boolean).join(' · ');
  });
  set(p: Partial<CharacterStage>) { this.edit.emit({ ...this.st(), ...p }); }
}

/**
 * One card per kind of "version" of a character, all kept in the same table:
 * life stages (different ages), looks (before / after, disguise, injury) and personalities (alter ego).
 */
@Component({
  selector: 'sc-life-stages', standalone: true, imports: [StageItem],
  template: `<div class="card pad col">
    <div class="label-large c-primary">{{title()}}</div>
    <div class="body-small c-variant" style="margin-top:4px">{{hint()}}</div>
    <div style="height:12px"></div>
    <div class="col" style="gap:10px">
      @for (st of stages(); track st.id; let f = $first, l = $last) {
        <sc-stage-item [st]="st" [kind]="kind()" [first]="f" [last]="l" (edit)="edit.emit($event)" (move)="move.emit({ st, by: $event })" (remove)="remove.emit(st)" />
      }
    </div>
    @if (stages().length) { <div style="height:10px"></div> }
    <div class="chip-row" style="padding:0">
      @for (p of picks(); track p) { <button class="chip" (click)="add.emit(p)"><span class="mi mo s16">add</span>{{p}}</button> }
      <button class="chip" (click)="add.emit(other()[1])"><span class="mi mo s16">add</span>{{other()[0]}}</button>
    </div>
  </div>`,
})
export class LifeStagesCard {
  stages = input<CharacterStage[]>([]);
  kind = input<string>(KIND_STAGE);
  add = output<string>(); edit = output<CharacterStage>(); move = output<{ st: CharacterStage; by: number }>(); remove = output<CharacterStage>();
  title = computed(() => (this.kind() === KIND_PERSONA ? 'Multiple personalities' : this.kind() === KIND_LOOK ? 'Looks' : 'Life stages'));
  hint = computed(() => {
    const empty = !this.stages().length;
    switch (this.kind()) {
      case KIND_PERSONA: return empty ? 'Does this character have more than one side or identity, like an alter ego? Add each personality with its own name, look and nature.'
        : 'Each side of this character. Tap one to open or close it.';
      case KIND_LOOK: return empty ? 'Does the look change during the story? Like Ganesha before and after the new head, a disguise or an injury. Add each look with its own photo.'
        : 'Each look in the story. Tap one to open or close it.';
      default: return empty ? 'Does the film show this character at different ages? Add a stage for each one, with its own actor, age and look.'
        : 'The same character at different ages. Tap a stage to open or close it.';
    }
  });
  picks = computed(() => {
    const used = new Set(this.stages().map(s => s.label.toLowerCase()));
    const list = this.kind() === KIND_PERSONA ? [] : this.kind() === KIND_LOOK ? LOOK_SUGGESTIONS : STAGE_SUGGESTIONS;
    return list.filter(l => !used.has(l.toLowerCase()));
  });
  other = computed<[string, string]>(() => {
    const n = this.stages().length + 1;
    if (this.kind() === KIND_PERSONA) return ['Add a personality', `Personality ${n}`];
    if (this.kind() === KIND_LOOK) return [this.picks().length ? 'Other' : 'Add a look', `Look ${n}`];
    return ['Other', 'New stage'];
  });
}

@Component({
  selector: 'sc-character-edit', standalone: true, imports: [SoftField, SoftPicker, ImagePickerBox, SaveIndicator, ConfirmDialog, ExportSheet, LifeStagesCard, CharacterUniverses],
  template: `<div class="screen">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" (click)="flushAll(); nav.back()"><span class="mi">arrow_back</span></button>
      <div class="title"><div class="main ellipsis">{{ch()?.name ?? ''}}</div><div class="label-small c-primary ellipsis">{{movieTitle()}}</div></div>
      <button class="icon-btn" aria-label="Favourite" [style.color]="ch()?.isFavorite ? 'var(--primary)' : null" (click)="edit({ isFavorite: !ch()?.isFavorite })">
        <span class="mi" [class.mo]="!ch()?.isFavorite">{{ch()?.isFavorite ? 'star' : 'star_border'}}</span></button>
      <button class="icon-btn" aria-label="Export profile" (click)="save.flush(); exporting.set(true)"><span class="mi mo">ios_share</span></button>
      <button class="icon-btn" aria-label="Delete character" (click)="confirmDelete.set(true)"><span class="mi mo">delete</span></button>
    </div>
    @if (ch(); as c) {
      <div class="screen-body scroll-y">
        <div class="col" style="gap:14px;max-width:1100px;margin:0 auto;padding:12px 16px">
          <div class="soft-card">
            <div class="row top">
              <sc-image-picker [path]="c.photoPath" label="Add photo" w="110px" h="140px" (picked)="edit({ photoPath: $event })" (removed)="edit({ photoPath: null })" />
              <div class="col grow" style="gap:12px;margin-left:14px;min-width:0">
                <sc-soft-field label="Character name" caps="words" [value]="c.name" (valueChange)="edit({ name: $event })" />
                <sc-soft-picker label="Category" [options]="categoryLabels" [selected]="catLabel(c.category)" (changed)="setCategory($event)" />
              </div>
            </div>
            <sc-save-indicator [status]="save.status()" [lastSaved]="save.lastSaved()" />
          </div>
          <div class="soft-card">
            <div class="label-large c-primary">Identity</div>
            <div class="row top" style="gap:10px">
              <sc-soft-field label="Age" [value]="c.age" (valueChange)="edit({ age: $event })" />
              <sc-soft-field label="Gender" [value]="c.gender" (valueChange)="edit({ gender: $event })" />
            </div>
            <sc-soft-field label="Occupation" [value]="c.occupation" (valueChange)="edit({ occupation: $event })" />
            <sc-soft-field label="Physical appearance" [minLines]="3" [value]="c.appearance" (valueChange)="edit({ appearance: $event })" />
            <sc-soft-field label="Personality" [minLines]="3" [value]="c.personality" (valueChange)="edit({ personality: $event })" />
          </div>
          <sc-character-universes [characterId]="c.id" />
          @for (k of kinds; track k) {
            <sc-life-stages [kind]="k" [stages]="ofKind(k)" (add)="addStage($event, k)" (edit)="editStage($event)" (move)="moveStage($event.st, $event.by)" (remove)="deleteStage($event)" />
          }
          <div class="cols" [class.wide]="win.wide()">
            <div class="col" style="gap:14px">
              <div class="soft-card">
                <div class="label-large c-primary">History</div>
                <sc-soft-field label="Background" [minLines]="4" [value]="c.background" (valueChange)="edit({ background: $event })" />
                <sc-soft-field label="Family details" [minLines]="2" [value]="c.family" (valueChange)="edit({ family: $event })" />
                <sc-soft-field label="Relationships" [minLines]="2" [value]="c.relationshipsNotes" (valueChange)="edit({ relationshipsNotes: $event })" />
              </div>
              <div class="soft-card">
                <div class="label-large c-primary">On screen</div>
                <sc-soft-field label="Character development arc" [minLines]="3" [value]="c.arc" (valueChange)="edit({ arc: $event })" />
                <sc-soft-field label="Important dialogues" [minLines]="3" [value]="c.importantDialogues" (valueChange)="edit({ importantDialogues: $event })" />
                <sc-soft-field label="Director's notes" [minLines]="3" [value]="c.directorNotes" (valueChange)="edit({ directorNotes: $event })" />
              </div>
            </div>
            <div class="soft-card">
              <div class="label-large c-primary">Inner life</div>
              <sc-soft-field label="Strengths" [minLines]="2" [value]="c.strengths" (valueChange)="edit({ strengths: $event })" />
              <sc-soft-field label="Weaknesses" [minLines]="2" [value]="c.weaknesses" (valueChange)="edit({ weaknesses: $event })" />
              <sc-soft-field label="Goals" [minLines]="2" [value]="c.goals" (valueChange)="edit({ goals: $event })" />
              <sc-soft-field label="Motivations" [minLines]="2" [value]="c.motivations" (valueChange)="edit({ motivations: $event })" />
              <sc-soft-field label="Fears" [minLines]="2" [value]="c.fears" (valueChange)="edit({ fears: $event })" />
              <sc-soft-field label="Secrets" [minLines]="2" [value]="c.secrets" (valueChange)="edit({ secrets: $event })" />
            </div>
          </div>
          <div style="height:80px"></div>
        </div>
      </div>
    }
  </div>
  @if (confirmDelete()) {
    <sc-confirm [title]="'Delete ' + (ch()?.name ?? '') + '?'" text="The character profile, scene tags and relationships will be removed. Their dialogues are kept without a speaker."
      confirmLabel="Delete" [destructive]="true" (confirm)="remove()" (dismiss)="confirmDelete.set(false)" />
  }
  @if (exporting()) {
    <sc-export-sheet [title]="ch()?.name ?? 'Character'" [requests]="exportRequests" (dismiss)="exporting.set(false)" />
  }`,
  styles: [`.cols{display:grid;gap:14px;grid-template-columns:1fr;align-items:start}.cols.wide{grid-template-columns:1fr 1fr}`],
})
export class CharacterEditScreen implements OnInit, OnDestroy {
  nav = inject(Nav);
  win = inject(WindowSize);
  private studio = inject(StudioRepository);
  idParam = input<string>('', { alias: 'id' });
  private id = 0;
  kinds = [KIND_STAGE, KIND_LOOK, KIND_PERSONA];
  categoryLabels = CHARACTER_CATEGORIES.map(c => CharacterCategory[c] as string);
  catLabel = (c: CharacterCategory) => CharacterCategory[c];
  ch = signal<Character | null>(null);
  movieTitle = signal('');
  stages = signal<CharacterStage[]>([]);
  confirmDelete = signal(false); exporting = signal(false);
  exportRequests: ExportRequest[] = [];
  save = new AutoSave<Character>(c => this.studio.updateCharacter(c));
  private stageSavers = new Map<number, AutoSave<CharacterStage>>();

  async ngOnInit() {
    this.id = Number(this.idParam());
    this.exportRequests = [{ kind: 'CHARACTER_PDF', itemId: this.id }];
    const c = await this.studio.getCharacter(this.id);
    if (!c) { this.nav.back(); return; }
    this.ch.set(c);
    this.movieTitle.set((await this.studio.getMovie(c.movieId))?.title ?? '');
    await this.reloadStages();
  }
  ngOnDestroy() { this.save.dispose(); for (const s of this.stageSavers.values()) s.dispose(); }
  flushAll() { this.save.flush(); for (const s of this.stageSavers.values()) s.flush(); }

  edit(p: Partial<Character>) { const c = this.ch(); if (!c) return; const n = { ...c, ...p }; this.ch.set(n); this.save.submit(n); }
  setCategory(label: string) { const cat = CHARACTER_CATEGORIES.find(k => CharacterCategory[k] === label); if (cat) this.edit({ category: cat }); }

  ofKind = (k: string) => this.stages().filter(s => s.kind === k);
  private async reloadStages() { this.stages.set(await this.studio.stages(this.id)); }
  async addStage(label: string, kind: string) { await this.studio.addStage(this.id, label, kind); await this.reloadStages(); }
  editStage(s: CharacterStage) {
    this.stages.update(l => l.map(x => (x.id === s.id ? s : x)));
    let saver = this.stageSavers.get(s.id);
    if (!saver) { saver = new AutoSave<CharacterStage>(v => this.studio.updateStage(v)); this.stageSavers.set(s.id, saver); }
    saver.submit(s);
  }
  async moveStage(s: CharacterStage, by: number) {
    await Promise.all([...this.stageSavers.values()].map(v => v.flush()));
    await this.studio.moveStage(this.stages().find(x => x.id === s.id) ?? s, by); await this.reloadStages();
  }
  async deleteStage(s: CharacterStage) {
    const saver = this.stageSavers.get(s.id); if (saver) { await saver.flush(); saver.dispose(); this.stageSavers.delete(s.id); }
    await this.studio.deleteStage(s); await this.reloadStages();
  }
  async remove() {
    await this.save.flush();
    const c = await this.studio.getCharacter(this.id);
    if (c) await this.studio.deleteCharacter(c);
    this.nav.back();
  }
}
