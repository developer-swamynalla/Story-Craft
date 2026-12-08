import { Component, computed, ElementRef, HostListener, inject, input, OnInit, output, signal, ViewChild } from '@angular/core';
import { Character, CHARACTER_CATEGORIES, CharacterCategory, Dialogue, DIALOGUE_CATEGORIES, DialogueCategory, Scene } from '../data/models';
import { ScreenplayFormatter } from '../domain/screenplay';
import { ExportedFile, ExportKinds, ExportManager, ExportRequest } from '../export/export-manager';
import { copyToClipboard, deviceWord, saveFile, shareFile, showToast } from '../platform/platform';
import { Dialog, Field, isTopOverlay, LocalImage, Picker, Portal } from '../ui/common';

/** A bottom sheet (scrim, rounded top, drag handle). Tapping outside or Escape closes it. */
@Component({
  selector: 'sc-sheet', standalone: true, imports: [Portal],
  template: `<div #scrim scPortal class="sheet-scrim" (click)="dismiss.emit()"><div class="sheet" [class.tall]="tall()" (click)="$event.stopPropagation()" role="dialog" aria-modal="true">
    <div class="handle"></div><ng-content /></div></div>`,
})
export class Sheet {
  tall = input(false);
  dismiss = output<void>();
  @ViewChild('scrim') scrim?: ElementRef<HTMLElement>;
  @HostListener('document:keydown.escape') esc() { if (isTopOverlay(this.scrim?.nativeElement ?? null)) this.dismiss.emit(); }
}

const iconFor = (ext: string) => (ext === 'pdf' ? 'picture_as_pdf' : ext === 'json' ? 'code' : ext === 'zip' ? 'folder_zip' : 'description');

/** Bottom sheet offering the given exports. After making the file, the user shares it or saves it on the device. */
@Component({
  selector: 'sc-export-sheet', standalone: true, imports: [Sheet, Dialog],
  template: `<sc-sheet (dismiss)="dismiss.emit()">
    <div class="label-large c-primary" style="padding:0 24px">Export & share</div>
    <div class="title-large" style="padding:4px 24px">{{title()}}</div>
    <div class="body-small c-variant" style="padding:0 24px">Made on this {{device}}. PDFs and text files carry a watermark with your name, the document and the date.</div>
    <div style="height:8px"></div>
    @if (busy()) {
      <div class="row gap-16" style="padding:24px"><span class="spinner"></span>Preparing your file…</div>
    } @else {
      @for (r of requests(); track $index) {
        <div class="list-item" (click)="build(r)"><span class="mi mo c-primary">{{icon(r)}}</span><span class="body-large">{{label(r)}}</span></div>
      }
    }
  </sc-sheet>
  @if (ready(); as f) {
    <sc-dialog title="Your file is ready" [narrow]="true" (dismiss)="ready.set(null)">
      <div style="word-break:break-all">{{f.name}}</div>
      <div actions>
        <button class="btn text" (click)="save(f)"><span class="mi mo">save_alt</span>Save to device</button>
        <button class="btn text" (click)="share(f)"><span class="mi mo">share</span>Share</button>
      </div>
    </sc-dialog>
  }`,
})
export class ExportSheet {
  private exports = inject(ExportManager);
  title = input('');
  requests = input<ExportRequest[]>([]);
  dismiss = output<void>();
  device = deviceWord();
  busy = signal(false);
  ready = signal<ExportedFile | null>(null);
  icon = (r: ExportRequest) => iconFor(ExportKinds[r.kind].ext);
  label = (r: ExportRequest) => ExportKinds[r.kind].label;
  async build(r: ExportRequest) {
    this.busy.set(true);
    try { this.ready.set(await this.exports.build(r)); } catch (e: any) { console.error(e); showToast(`Export failed: ${e?.message ?? e}`, true); }
    this.busy.set(false);
  }
  async share(f: ExportedFile) { this.ready.set(null); await shareFile(f.blob, f.name, `Share ${ExportKinds[f.kind].label}`); this.dismiss.emit(); }
  async save(f: ExportedFile) {
    const ok = await saveFile(f.blob, f.name);
    if (ok == null) return;
    showToast(ok ? `Saved ${f.name}` : 'Could not save the file', !ok);
    this.ready.set(null); this.dismiss.emit();
  }
}

@Component({
  selector: 'sc-char-avatar', standalone: true, imports: [LocalImage],
  template: `<div class="av" [style.width.px]="size()" [style.height.px]="size()">
    <sc-img [path]="c().photoPath" class="fill"><span class="title-large" style="color:var(--on-primary-container)">{{letter()}}</span></sc-img></div>`,
  styles: [`:host{display:inline-flex;flex:none} .av{border-radius:50%;overflow:hidden;background:var(--primary-container);display:flex}
    sc-img{display:flex;align-items:center;justify-content:center}`],
})
export class CharacterAvatar {
  c = input.required<Character>();
  size = input(56);
  letter = computed(() => this.c().name.slice(0, 1).toUpperCase());
}

@Component({
  selector: 'sc-dialogue-card', standalone: true,
  template: `<div class="card click pad14" (click)="open.emit()">
    <div class="row">
      <div class="col grow">
        <div class="title-small c-primary">{{characterName() ?? 'Unassigned'}}</div>
        <div class="label-small c-variant">{{meta()}}</div>
      </div>
      <button class="icon-btn" aria-label="Copy" (click)="$event.stopPropagation(); copy()"><span class="mi mo s18">content_copy</span></button>
      @if (favorable()) {
        <button class="icon-btn" aria-label="Favourite" (click)="$event.stopPropagation(); favorite.emit()">
          <span class="mi" [class.mo]="!d().isFavorite" [style.color]="d().isFavorite ? 'var(--gold)' : 'var(--on-surface-variant)'">{{d().isFavorite ? 'star' : 'star_border'}}</span></button>
      } @else if (d().isFavorite) { <span class="mi s18" style="color:var(--gold)">star</span> }
      @if (deletable()) { <button class="icon-btn" aria-label="Delete" (click)="$event.stopPropagation(); remove.emit()"><span class="mi mo s20">delete</span></button> }
    </div>
    <div class="body-large pre" style="font-style:italic;margin-top:6px">“{{d().text}}”</div>
    @if (d().context.trim()) { <div class="body-small c-variant pre" style="margin-top:6px">{{d().context}}</div> }
  </div>`,
  styles: [':host{display:block}'],
})
export class DialogueCard {
  d = input.required<Dialogue>();
  characterName = input<string | null>(null);
  scene = input<Scene | null>(null);
  movieTitle = input<string | null>(null);
  favorable = input(true);
  deletable = input(true);
  open = output<void>(); favorite = output<void>(); remove = output<void>();
  meta = computed(() => [DialogueCategory[this.d().category], this.scene() ? ScreenplayFormatter.sceneNumberLabel(this.scene()!.sceneNumber) : null, this.movieTitle()].filter(Boolean).join(' · '));
  copy() { copyToClipboard(this.d().text); }
}

@Component({
  selector: 'sc-dialogue-edit', standalone: true, imports: [Dialog, Field, Picker],
  template: `<sc-dialog [title]="initial().id === 0 ? 'New dialogue' : 'Edit dialogue'" (dismiss)="dismiss.emit()">
    <div class="col gap-10">
      <sc-field label="Dialogue" [(value)]="text" [multi]="true" [minLines]="3" />
      <sc-picker label="Character" [options]="charOptions()" [(selected)]="characterId" [labelOf]="charLabel" />
      <sc-picker label="Type" [options]="cats" [(selected)]="category" [labelOf]="catLabel" />
      @if (scenes().length) { <sc-picker label="Scene" [options]="sceneOptions()" [(selected)]="sceneId" [labelOf]="sceneLabel" /> }
      <sc-field label="Context / notes" [(value)]="context" [multi]="true" [minLines]="2" />
      <div class="row"><span class="grow body-large c-surface">Favourite</span><button class="switch" [class.on]="fav()" role="switch" (click)="fav.set(!fav())"></button></div>
    </div>
    <div actions>
      <button class="btn text" (click)="dismiss.emit()">Cancel</button>
      <button class="btn text" [disabled]="!text().trim()" (click)="ok()">Save</button>
    </div>
  </sc-dialog>`,
})
export class DialogueEditDialog implements OnInit {
  initial = input.required<Dialogue>();
  characters = input<Character[]>([]);
  scenes = input<Scene[]>([]);
  saved = output<Dialogue>(); dismiss = output<void>();
  text = signal(''); context = signal(''); category = signal<DialogueCategory>('GENERAL');
  characterId = signal<number | null>(null); sceneId = signal<number | null>(null); fav = signal(false);
  cats = DIALOGUE_CATEGORIES; catLabel = (c: DialogueCategory) => DialogueCategory[c];
  charOptions = computed(() => [null, ...this.characters().map(c => c.id)]);
  sceneOptions = computed(() => [null, ...this.scenes().map(s => s.id)]);
  charLabel = (id: number | null) => this.characters().find(c => c.id === id)?.name ?? 'Unassigned';
  sceneLabel = (id: number | null) => {
    const s = this.scenes().find(x => x.id === id);
    return s ? ScreenplayFormatter.sceneNumberLabel(s.sceneNumber) + (s.title.trim() ? ` · ${s.title}` : '') : 'None';
  };
  ngOnInit() {
    const d = this.initial();
    this.text.set(d.text); this.context.set(d.context); this.category.set(d.category); this.characterId.set(d.characterId); this.sceneId.set(d.sceneId); this.fav.set(d.isFavorite);
  }
  ok() {
    if (!this.text().trim()) return;
    this.saved.emit({ ...this.initial(), text: this.text().trim(), context: this.context().trim(), category: this.category(), characterId: this.characterId(), sceneId: this.sceneId(), isFavorite: this.fav() });
    this.dismiss.emit();
  }
}

/** A dialogue shown large and selectable, with copy. Read-only. */
@Component({
  selector: 'sc-dialogue-reader', standalone: true, imports: [Sheet],
  template: `<sc-sheet (dismiss)="dismiss.emit()"><div class="col" style="padding:0 24px 24px 24px">
    <div class="title-large c-primary">{{character() ?? 'Unassigned'}}</div>
    <div class="body-small c-variant">{{meta()}}</div>
    <div class="headline-small pre" style="font-style:italic;margin-top:16px;font-weight:400">“{{d().text}}”</div>
    @if (d().context.trim()) { <div class="body-medium c-variant pre" style="margin-top:12px">{{d().context}}</div> }
    <div style="margin-top:20px"><button class="btn tonal" (click)="copy()"><span class="mi mo s18">content_copy</span>Copy</button></div>
  </div></sc-sheet>`,
})
export class DialogueReader {
  d = input.required<Dialogue>();
  character = input<string | null>(null);
  movie = input<string | null>(null);
  dismiss = output<void>();
  meta = computed(() => [DialogueCategory[this.d().category], this.movie()].filter(Boolean).join(' · '));
  copy() { copyToClipboard(this.d().text); }
}

/** A character's full profile laid out for reading. Read-only. */
@Component({
  selector: 'sc-character-sheet', standalone: true, imports: [Sheet, CharacterAvatar],
  template: `<sc-sheet (dismiss)="dismiss.emit()"><div class="col" style="padding:0 24px 32px 24px">
    <div class="row">
      <sc-char-avatar [c]="c()" [size]="64" />
      <div class="col" style="margin-left:16px">
        <div class="headline-small">{{c().name}}</div>
        <div class="body-small c-primary">{{catLabel()}} · {{movie()}}</div>
        @if (facts()) { <div class="body-medium c-variant">{{facts()}}</div> }
      </div>
    </div>
    <div style="height:16px"></div>
    @if (!sections().length) { <div class="c-variant">No profile details yet.</div> }
    @for (s of sections(); track s[0]) {
      <div class="divider"></div>
      <div class="title-small c-primary" style="padding:14px 0 4px 0">{{s[0]}}</div>
      <div class="body-large pre" style="padding-bottom:14px">{{s[1].trim()}}</div>
    }
  </div></sc-sheet>`,
})
export class CharacterProfileSheet {
  c = input.required<Character>();
  movie = input('');
  dismiss = output<void>();
  catLabel = computed(() => CharacterCategory[this.c().category]);
  facts = computed(() => { const c = this.c(); return [c.age.trim() ? `Age ${c.age}` : '', c.gender, c.occupation].filter(x => x && x.trim()).join(' · '); });
  sections = computed(() => {
    const c = this.c();
    return ([
      ['Appearance', c.appearance], ['Personality', c.personality], ['Background', c.background], ['Family', c.family],
      ['Strengths', c.strengths], ['Weaknesses', c.weaknesses], ['Goals', c.goals], ['Motivations', c.motivations],
      ['Fears', c.fears], ['Secrets', c.secrets], ['Relationships', c.relationshipsNotes], ['Character arc', c.arc],
      ['Important dialogues', c.importantDialogues], ["Director's notes", c.directorNotes],
    ] as [string, string][]).filter(s => s[1].trim());
  });
}

export { CHARACTER_CATEGORIES };
