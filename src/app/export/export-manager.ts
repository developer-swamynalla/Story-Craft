import { Injectable, inject } from '@angular/core';
import { db } from '../data/db';
import { ImageStore } from '../data/images';
import { PageSize, PageSizes, SettingsService } from '../data/settings';
import { BackupRepository } from '../data/backup';
import { Character, CharacterStage, KIND_LOOK, KIND_PERSONA, KIND_STAGE, Movie, ProjectStatus, Scene, CharacterCategory } from '../data/models';
import { detailsSummary, formatName, storyParts } from '../domain/formats';
import { ScreenplayFormatter } from '../domain/screenplay';
import { Dates, Files } from '../domain/utils';
import { PdfCanvas, PdfColors, PdfStyle, PdfWriter } from './pdf';

export const ExportKinds = {
  STORY_PDF: { label: 'Complete story (PDF)', mime: 'application/pdf', ext: 'pdf' },
  STORY_TXT: { label: 'Complete story (TXT)', mime: 'text/plain', ext: 'txt' },
  SCREENPLAY_PDF: { label: 'Screenplay (PDF)', mime: 'application/pdf', ext: 'pdf' },
  SCREENPLAY_TXT: { label: 'Screenplay (TXT)', mime: 'text/plain', ext: 'txt' },
  CHARACTERS_PDF: { label: 'Character profiles (PDF)', mime: 'application/pdf', ext: 'pdf' },
  PROJECT_JSON: { label: 'Project backup (JSON)', mime: 'application/json', ext: 'json' },
  SCENE_PDF: { label: 'This scene (PDF)', mime: 'application/pdf', ext: 'pdf' },
  SCENE_TXT: { label: 'This scene (TXT)', mime: 'text/plain', ext: 'txt' },
  CHARACTER_PDF: { label: 'This character profile (PDF)', mime: 'application/pdf', ext: 'pdf' },
  FULL_BACKUP: { label: 'Full backup (ZIP)', mime: 'application/zip', ext: 'zip' },
} as const;
export type ExportKind = keyof typeof ExportKinds;
export interface ExportRequest { kind: ExportKind; movieId?: number; itemId?: number; }
export interface ExportedFile { blob: Blob; name: string; kind: ExportKind; }

const gold = PdfColors.rgb(176, 137, 56);
const grey = PdfColors.rgb(90, 90, 90);

/** Makes every export on this device; the screens then share it or save it where the user chooses. */
@Injectable({ providedIn: 'root' })
export class ExportManager {
  private images = inject(ImageStore);
  private settings = inject(SettingsService);
  private backup = inject(BackupRepository);
  private owner = '';
  private mark: string | null = null;

  async build(req: ExportRequest): Promise<ExportedFile> {
    const s = this.settings.current();
    this.owner = s.profile.name; this.mark = null;
    await PdfCanvas.ready();
    const k = req.kind;
    const txt = (t: string) => new Blob([t.trimEnd() + '\n\n— ' + (this.mark ?? '') + ' —\n'], { type: 'text/plain;charset=utf-8' });
    switch (k) {
      case 'STORY_PDF': { const m = await this.movie(req.movieId!); const name = this.file(m.title, 'Story', k); return { blob: await this.storyPdf(m, s.pageSize, s.authorName), name, kind: k }; }
      case 'STORY_TXT': { const m = await this.movie(req.movieId!); const name = this.file(m.title, 'Story', k); return { blob: txt(await this.storyText(m)), name, kind: k }; }
      case 'SCREENPLAY_PDF': {
        const m = await this.movie(req.movieId!); const name = this.file(m.title, 'Screenplay', k);
        return { blob: await this.screenplayPdf(m, await this.scenes(m.id), s.pageSize, s.authorName, true), name, kind: k };
      }
      case 'SCREENPLAY_TXT': {
        const m = await this.movie(req.movieId!); const name = this.file(m.title, 'Screenplay', k);
        return { blob: txt(ScreenplayFormatter.screenplayText(m.title, s.authorName, await this.scenes(m.id))), name, kind: k };
      }
      case 'SCENE_PDF': {
        const sc = await this.scene(req.itemId!); const m = await this.movie(sc.movieId); const name = this.file(m.title, ScreenplayFormatter.sceneNumberLabel(sc.sceneNumber), k);
        return { blob: await this.screenplayPdf(m, [sc], s.pageSize, s.authorName, false), name, kind: k };
      }
      case 'SCENE_TXT': {
        const sc = await this.scene(req.itemId!); const m = await this.movie(sc.movieId); const name = this.file(m.title, ScreenplayFormatter.sceneNumberLabel(sc.sceneNumber), k);
        return { blob: txt(this.sceneDetailsText(sc) + '\n' + ScreenplayFormatter.toPlainText(ScreenplayFormatter.sceneLines(sc))), name, kind: k };
      }
      case 'CHARACTERS_PDF': {
        const m = await this.movie(req.movieId!); const name = this.file(m.title, 'Characters', k);
        const chars = (await db.characters.where('movieId').equals(m.id).toArray()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        const stages = await db.character_stages.where('characterId').anyOf(chars.map(c => c.id)).toArray();
        return { blob: await this.charactersPdf(m, chars, stages, s.pageSize), name, kind: k };
      }
      case 'CHARACTER_PDF': {
        const c = await db.characters.get(req.itemId!); if (!c) throw new Error('Character not found');
        const m = await this.movie(c.movieId); const name = this.file(m.title, c.name, k);
        return { blob: await this.charactersPdf(m, [c], await db.character_stages.where('characterId').equals(c.id).toArray(), s.pageSize), name, kind: k };
      }
      case 'PROJECT_JSON': {
        const m = await this.movie(req.movieId!); const name = this.file(m.title, 'Project', k);
        const data = await this.backup.projectBackup(m.id); if (!data) throw new Error('Project not found');
        return { blob: this.backup.jsonBlob(data), name, kind: k };
      }
      case 'FULL_BACKUP': {
        const blob = await this.backup.zipBlob(await this.backup.fullBackup());
        this.settings.setLastManualBackup(Date.now());
        return { blob, name: `StoryCraft_FullBackup_${Dates.fileStamp()}.zip`, kind: k };
      }
    }
  }

  private async movie(id: number): Promise<Movie> { const m = await db.movies.get(id); if (!m) throw new Error('Movie not found'); return m; }
  private async scene(id: number): Promise<Scene> { const s = await db.scenes.get(id); if (!s) throw new Error('Scene not found'); return s; }
  private async scenes(movieId: number) { return (await db.scenes.where('movieId').equals(movieId).toArray()).sort((a, b) => a.position - b.position || a.id - b.id); }

  private file(title: string, part: string, kind: ExportKind): string {
    const who = this.owner.trim() || 'Story Craft user';
    this.mark = `${who} · ${title} – ${part} · ${Dates.dateTime(Date.now())}`;
    return `${Files.safeName(title)}_${Files.safeName(part)}_${Dates.fileStamp()}.${ExportKinds[kind].ext}`;
  }

  private metaPairs(m: Movie): [string, string][] {
    // The format's own details (seasons, interval, song…) follow the format, in its words.
    return ([['Genre', m.genre], ['Language', m.language], ['Format', formatName(m.format)], ...detailsSummary(m),
      ['Status', ProjectStatus[m.status]], ['Target audience', m.targetAudience], ['Theme', m.theme]] as [string, string][]).filter(p => (p[1] ?? '').trim());
  }
  private prose(m: Movie): [string, string][] {
    return ([['Logline', m.logline], ['Story Concept', m.concept], ['Short Synopsis', m.shortSynopsis], ['Detailed Synopsis', m.detailedSynopsis]] as [string, string][])
      .filter(p => p[1].trim());
  }

  private async storyText(m: Movie): Promise<string> {
    const sections = new Map((await db.story_sections.where('movieId').equals(m.id).toArray()).map(s => [s.section, s]));
    let s = m.title.toUpperCase() + '\n';
    if (m.alternativeTitle.trim()) s += `(${m.alternativeTitle})\n`;
    s += '\n';
    for (const [k, v] of this.metaPairs(m)) s += `${k}: ${v}\n`;
    s += '\n';
    for (const [k, v] of this.prose(m)) s += k.toUpperCase() + '\n' + v + '\n\n';
    for (const p of storyParts(m, x => !!sections.get(x)?.content.trim())) {
      const c = sections.get(p.key)?.content ?? '';
      if (c.trim()) { const l = p.label; s += l.toUpperCase() + '\n' + '-'.repeat(l.length) + '\n' + c.trim() + '\n\n'; }
    }
    return s;
  }

  private writer(page: PageSize, title: string): PdfWriter {
    const p = PageSizes[page];
    const small: PdfStyle = { size: 9, font: 'SANS', color: grey };
    return new PdfWriter(p.w, p.h, 64, 64, 64, 60, this.mark, (c, n) => {
      if (n > 1) {
        c.drawText(c.ellipsize(title, small, p.w - 160), 64, 36, small);
        const t = String(n);
        c.drawText(t, p.w - 64 - c.measure(t, small), 36, small);
        c.drawRule(64, 42, p.w - 64, 42, PdfColors.LIGHT_GREY, 0.5);
      }
    });
  }

  private async storyPdf(m: Movie, page: PageSize, author: string): Promise<Blob> {
    const w = this.writer(page, m.title);
    const sections = new Map((await db.story_sections.where('movieId').equals(m.id).toArray()).map(s => [s.section, s]));
    await this.titlePage(w, m, author, 'STORY');
    w.newPage();
    const h: PdfStyle = { size: 15, bold: true, font: 'SERIF', color: gold };
    const body: PdfStyle = { size: 11.5, font: 'SERIF' };
    const meta: PdfStyle = { size: 10.5, font: 'SANS', color: grey };
    if (this.metaPairs(m).length) {
      w.text('PROJECT DETAILS', h); w.space(6);
      for (const [k, v] of this.metaPairs(m)) { w.text(`${k}:  ${v}`, meta); w.space(2); }
      w.space(16);
    }
    for (const [k, v] of this.prose(m)) { w.keep(60); w.text(k.toUpperCase(), h); w.space(6); w.text(v.trim(), body, { spacingMult: 1.25 }); w.space(18); }
    for (const p of storyParts(m, x => !!sections.get(x)?.content.trim())) {
      const c = sections.get(p.key)?.content ?? '';
      if (c.trim()) { w.keep(60); w.text(p.label.toUpperCase(), h); w.space(6); w.text(c.trim(), body, { spacingMult: 1.25 }); w.space(18); }
    }
    if (m.directorNotes.trim()) { w.keep(60); w.text("DIRECTOR'S NOTES", h); w.space(6); w.text(m.directorNotes.trim(), body, { spacingMult: 1.25 }); }
    return w.finish();
  }

  private async titlePage(w: PdfWriter, m: Movie, author: string, kind: string) {
    w.newPage();
    const poster = m.posterPath ? await this.images.readBlob(m.posterPath) : null;
    if (poster) { w.space(10); await w.image(poster, w.contentWidth * 0.6, 360); w.space(28); } else w.space(200);
    w.text(m.title.toUpperCase(), { size: 28, bold: true, font: 'SERIF' }, { align: 'CENTER' });
    if (m.alternativeTitle.trim()) { w.space(6); w.text(m.alternativeTitle, { size: 14, italic: true, font: 'SERIF', color: grey }, { align: 'CENTER' }); }
    w.space(14);
    w.text(kind, { size: 11, bold: true, font: 'SANS', color: gold }, { align: 'CENTER' });
    let brief = (m.logline.trim() || m.concept).trim();
    if (brief.length > 320) { brief = brief.slice(0, 320); brief = brief.slice(0, Math.max(0, brief.lastIndexOf(' '))) + '…'; }
    if (brief) { w.space(24); w.text(`“${brief}”`, { size: 12, italic: true, font: 'SERIF' }, { xOffset: 40, width: w.contentWidth - 80, align: 'CENTER' }); }
    if (author.trim()) { w.space(30); w.text(`Written by\n${author}`, { size: 12, font: 'SERIF' }, { align: 'CENTER' }); }
    w.space(30);
    w.text(`Exported ${Dates.dateTime(Date.now())} · Story Craft`, { size: 9, font: 'SANS', color: grey }, { align: 'CENTER' });
  }

  /** Standard screenplay page: Courier 12pt, 1.5" left margin, cues at 3.7", dialogue 2.5"–6", transitions flush right. */
  private async screenplayPdf(m: Movie, scenes: Scene[], page: PageSize, author: string, withTitle: boolean): Promise<Blob> {
    const pg = PageSizes[page];
    const num: PdfStyle = { size: 10, font: 'MONO' };
    const w = new PdfWriter(pg.w, pg.h, 108, 72, 72, 72, this.mark, (c, n) => {
      if (n > 1 || !withTitle) { const t = `${n}.`; c.drawText(t, pg.w - 72 - c.measure(t, num), 40, num); }
    });
    const p: PdfStyle = { size: 12, font: 'MONO' };
    const bold: PdfStyle = { size: 12, bold: true, font: 'MONO' };
    const lineH = 14;
    if (withTitle) {
      w.newPage(); w.space(230);
      w.text(m.title.toUpperCase(), { size: 14, bold: true, font: 'MONO' }, { align: 'CENTER' });
      if (m.alternativeTitle.trim()) { w.space(lineH); w.text(`(${m.alternativeTitle})`, p, { align: 'CENTER' }); }
      w.space(lineH * 3); w.text('Written by', p, { align: 'CENTER' }); w.space(lineH);
      w.text(author.trim() || ' ', p, { align: 'CENTER' });
      w.space(260);
      w.text([m.genre, m.language, formatName(m.format)].filter(x => x.trim()).join(' · ') + '\n' + Dates.date(Date.now()), { size: 10, font: 'MONO' });
    }
    w.newPage();
    const cw = w.contentWidth;
    scenes.forEach((scene, index) => {
      if (index > 0) w.space(lineH);
      for (const line of ScreenplayFormatter.sceneLines(scene)) {
        switch (line.kind) {
          case 'BLANK': w.space(lineH); break;
          case 'SCENE_NUMBER': w.keep(lineH * 6); w.text(line.text, bold); break;
          case 'HEADING': w.keep(lineH * 4); w.text(line.text, bold); break;
          case 'ACTION': w.text(line.text, p); break;
          case 'SHOT': case 'SPECIAL': w.keep(lineH * 3); w.text(line.text, bold); break;
          case 'CHARACTER': w.keep(lineH * 3); w.text(line.text, p, { xOffset: 158, width: cw - 158 }); break;
          case 'PARENTHETICAL': w.text(line.text, p, { xOffset: 115, width: Math.min(144, cw - 115) }); break;
          case 'DIALOGUE': w.text(line.text, p, { xOffset: 72, width: Math.min(252, cw - 72) }); break;
          case 'TRANSITION': w.keep(lineH * 2); w.text(line.text, p, { align: 'END' }); break;
        }
      }
    });
    if (withTitle) { w.space(lineH * 2); w.text('THE END', bold, { align: 'CENTER' }); }
    return w.finish();
  }

  private sceneDetailsText(s: Scene): string {
    let t = ScreenplayFormatter.sceneNumberLabel(s.sceneNumber) + (s.title.trim() ? ` — ${s.title}` : '') + '\n';
    t += ScreenplayFormatter.heading(s) + '\n';
    const pairs: [string, string][] = [['Description', s.description], ['Action', s.action], ['Dialogue notes', s.dialogueNotes], ['Emotional tone', s.emotionalTone],
      ['Purpose', s.purpose], ['Duration', s.durationMinutes != null ? `${s.durationMinutes} min` : ''], ["Director's notes", s.directorNotes], ['Continuity', s.continuityNotes]];
    for (const [k, v] of pairs) if (v.trim()) t += `${k}: ${v}\n`;
    return t + '-'.repeat(60) + '\n';
  }

  private async charactersPdf(m: Movie, chars: Character[], stages: CharacterStage[], page: PageSize): Promise<Blob> {
    const w = this.writer(page, `${m.title} — Characters`);
    const name: PdfStyle = { size: 20, bold: true, font: 'SERIF' };
    const cat: PdfStyle = { size: 10, bold: true, font: 'SANS', color: gold };
    const label: PdfStyle = { size: 10, bold: true, font: 'SANS', color: grey };
    const body: PdfStyle = { size: 11, font: 'SERIF' };
    if (!chars.length) { w.newPage(); w.text('No characters yet.', body); }
    for (const c of chars) {
      w.newPage();
      w.text(m.title.toUpperCase(), cat); w.space(4);
      const photo = c.photoPath ? await this.images.readBlob(c.photoPath) : null;
      if (photo) { w.space(4); await w.image(photo, 180, 220); w.space(10); }
      w.text(c.name, name);
      w.text(CharacterCategory[c.category].toUpperCase(), cat);
      w.space(8); w.rule(); w.space(8);
      const fields: [string, string][] = [['Age', c.age], ['Gender', c.gender], ['Occupation', c.occupation], ['Physical appearance', c.appearance],
        ['Personality', c.personality], ['Background', c.background], ['Family', c.family], ['Strengths', c.strengths], ['Weaknesses', c.weaknesses],
        ['Goals', c.goals], ['Motivations', c.motivations], ['Fears', c.fears], ['Secrets', c.secrets], ['Relationships', c.relationshipsNotes],
        ['Character arc', c.arc], ['Important dialogues', c.importantDialogues], ["Director's notes", c.directorNotes]];
      for (const [k, v] of fields) if (v.trim()) { w.keep(40); w.text(k.toUpperCase(), label); w.space(2); w.text(v.trim(), body, { spacingMult: 1.2 }); w.space(10); }
      const mine = stages.filter(s => s.characterId === c.id).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
      for (const kind of [KIND_STAGE, KIND_LOOK, KIND_PERSONA]) {
        const group = mine.filter(s => (s.kind || KIND_STAGE) === kind);
        if (!group.length) continue;
        const title = kind === KIND_PERSONA ? 'PERSONALITIES' : kind === KIND_LOOK ? 'LOOKS' : 'LIFE STAGES';
        w.space(6); w.keep(60); w.text(title, cat); w.space(4); w.rule(); w.space(8);
        for (const st of group) {
          w.keep(80);
          const ph = st.photoPath ? await this.images.readBlob(st.photoPath) : null;
          if (ph) { await w.image(ph, 120, 150); w.space(6); }
          w.text(st.label.trim() || 'Stage', { size: 14, bold: true, font: 'SERIF' });
          w.space(4);
          const rows: [string, string][] = st.kind === KIND_LOOK
            ? [['When in the story', st.period], ['Face and body', st.appearance], ['Costume, make-up and props', st.notes], ['How the change happens', st.personality]]
            : st.kind === KIND_PERSONA
              ? [['What brings it out', st.period], ['Look and style', st.appearance], ['Nature and behaviour', st.personality], ['In the story', st.notes]]
              : [['Age', st.age], ['When in the story', st.period], ['Played by', st.actor], ['Look', st.appearance], ['Personality', st.personality], ['Notes', st.notes]];
          for (const [k, v] of rows) if (v.trim()) { w.keep(30); w.text(k.toUpperCase(), label); w.space(2); w.text(v.trim(), body, { spacingMult: 1.2 }); w.space(8); }
          w.space(8);
        }
      }
    }
    return w.finish();
  }
}
