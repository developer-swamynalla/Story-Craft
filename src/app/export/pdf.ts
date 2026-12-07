import { jsPDF } from 'jspdf';

export type PdfFont = 'SERIF' | 'SANS' | 'MONO';
export type PdfAlign = 'START' | 'CENTER' | 'END';
export interface PdfStyle { size: number; bold?: boolean; italic?: boolean; font?: PdfFont; color?: string; }

export const PdfColors = { BLACK: 'rgba(0,0,0,1)', LIGHT_GREY: 'rgba(204,204,204,1)', rgb: (r: number, g: number, b: number) => `rgb(${r},${g},${b})`,
  argb: (a: number, r: number, g: number, b: number) => `rgba(${r},${g},${b},${a / 255})` };

const SCALE = 3; // pixels per point: about 216 dpi, sharp when printed

interface Line { text: string; width: number; }
export interface PdfTextLayout { lines: Line[]; lineHeight: number; style: PdfStyle; width: number; align: PdfAlign; }

/**
 * The drawing surface for one PDF document. Each page is drawn by the browser itself (so Telugu, Hindi and
 * every other script are shaped correctly), then the pages are put together into a PDF on this device.
 */
export class PdfCanvas {
  private pdf: jsPDF;
  private canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private pages = 0;
  constructor(private pageWidth: number, private pageHeight: number) {
    this.pdf = new jsPDF({ unit: 'pt', format: [pageWidth, pageHeight], compress: true });
    this.canvas.width = pageWidth * SCALE; this.canvas.height = pageHeight * SCALE;
    this.g = this.canvas.getContext('2d')!;
  }

  static async ready() {
    const fonts = ['400 12px "Noto Serif"', '700 12px "Noto Serif"', 'italic 400 12px "Noto Serif"', '400 12px Roboto', '700 12px Roboto'];
    await Promise.all(fonts.map(f => document.fonts.load(f).catch(() => null)));
  }

  private font(s: PdfStyle) {
    const fam = s.font === 'SANS' ? 'Roboto, "Noto Sans Telugu", sans-serif' : s.font === 'MONO' ? '"Courier New", Courier, "Noto Sans Mono", monospace' : '"Noto Serif", "Noto Serif Telugu", serif';
    return `${s.italic ? 'italic ' : ''}${s.bold ? '700' : '400'} ${s.size}px ${fam}`;
  }

  beginPage(_n: number) {
    const g = this.g;
    g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    g.fillStyle = '#fff'; g.fillRect(0, 0, this.pageWidth, this.pageHeight);
    g.textBaseline = 'alphabetic';
  }
  endPage() {
    const data = this.canvas.toDataURL('image/jpeg', 0.9);
    if (this.pages > 0) this.pdf.addPage([this.pageWidth, this.pageHeight]);
    this.pdf.addImage(data, 'JPEG', 0, 0, this.pageWidth, this.pageHeight, undefined, 'FAST');
    this.pages++;
  }

  measure(text: string, s: PdfStyle) { this.g.font = this.font(s); return this.g.measureText(text).width; }

  layout(text: string, style: PdfStyle, width: number, align: PdfAlign, spacingMult: number): PdfTextLayout {
    const lines: Line[] = [];
    for (const para of text.split('\n')) {
      if (!para) { lines.push({ text: '', width: 0 }); continue; }
      const words = para.split(/(\s+)/);
      let cur = '';
      for (const w of words) {
        const tryLine = cur + w;
        if (this.measure(tryLine.trimEnd(), style) <= width || !cur.trim()) {
          cur = tryLine;
          // A single word longer than the line is broken by letters.
          while (this.measure(cur.trimEnd(), style) > width && Array.from(cur).length > 1) {
            const chars = Array.from(cur); let k = chars.length - 1;
            while (k > 1 && this.measure(chars.slice(0, k).join(''), style) > width) k--;
            lines.push({ text: chars.slice(0, k).join(''), width: 0 }); cur = chars.slice(k).join('');
          }
        } else { lines.push({ text: cur.trimEnd(), width: 0 }); cur = w.trimStart(); }
      }
      lines.push({ text: cur.trimEnd(), width: 0 });
    }
    for (const l of lines) l.width = this.measure(l.text, style);
    return { lines, lineHeight: style.size * 1.17 * spacingMult, style, width, align };
  }

  drawLine(l: PdfTextLayout, i: number, x: number, y: number) {
    const line = l.lines[i]; const g = this.g;
    g.font = this.font(l.style); g.fillStyle = l.style.color ?? PdfColors.BLACK;
    const dx = l.align === 'CENTER' ? (l.width - line.width) / 2 : l.align === 'END' ? l.width - line.width : 0;
    const baseline = y + l.style.size * 0.93 + (l.lineHeight - l.style.size * 1.17) / 2;
    g.fillText(line.text, x + dx, baseline);
  }

  drawText(text: string, x: number, baseline: number, s: PdfStyle) {
    this.g.font = this.font(s); this.g.fillStyle = s.color ?? PdfColors.BLACK; this.g.fillText(text, x, baseline);
  }
  drawRotatedText(text: string, s: PdfStyle, cx: number, cy: number, degrees: number) {
    const g = this.g; g.save(); g.translate(cx, cy); g.rotate((degrees * Math.PI) / 180);
    g.font = this.font(s); g.fillStyle = s.color ?? PdfColors.BLACK; g.fillText(text, -g.measureText(text).width / 2, 0); g.restore();
  }
  ellipsize(text: string, s: PdfStyle, width: number): string {
    if (this.measure(text, s) <= width) return text;
    const chars = Array.from(text); let n = chars.length;
    while (n > 0 && this.measure(chars.slice(0, n).join('') + '…', s) > width) n--;
    return chars.slice(0, n).join('') + '…';
  }
  drawRule(x1: number, y1: number, x2: number, y2: number, color: string, thickness: number) {
    const g = this.g; g.strokeStyle = color; g.lineWidth = thickness; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  drawImage(img: ImageBitmap, left: number, top: number, w: number, h: number) { this.g.imageSmoothingQuality = 'high'; this.g.drawImage(img, left, top, w, h); }
  finish(): Blob { return this.pdf.output('blob'); }
}

/**
 * Small layout engine on top of the canvas: long paragraphs flow across pages line by line, and every page
 * carries a faint ownership watermark (same as the phone app's PDFs).
 */
export class PdfWriter {
  readonly canvas: PdfCanvas;
  private open = false;
  private pageNumber = 0;
  y = 0;
  constructor(private pageWidth: number, private pageHeight: number, readonly marginLeft: number, readonly marginRight: number,
    private marginTop: number, private marginBottom: number, private watermark: string | null = null,
    private header: ((c: PdfCanvas, n: number) => void) | null = null) {
    this.canvas = new PdfCanvas(pageWidth, pageHeight);
  }
  get contentWidth() { return this.pageWidth - this.marginLeft - this.marginRight; }
  get bottom() { return this.pageHeight - this.marginBottom; }
  get remaining() { return this.bottom - this.y; }

  private stamp() {
    const mark = this.watermark; if (!mark) return;
    const foot: PdfStyle = { size: 7.5, font: 'SANS', color: PdfColors.rgb(130, 130, 130) };
    const ft = this.canvas.ellipsize(mark, foot, this.pageWidth - this.marginLeft - this.marginRight);
    this.canvas.drawText(ft, (this.pageWidth - this.canvas.measure(ft, foot)) / 2, this.pageHeight - 22, foot);
    const big: PdfStyle = { size: 22, bold: true, font: 'SANS', color: PdfColors.argb(26, 14, 124, 90) };
    this.canvas.drawRotatedText(this.canvas.ellipsize(mark, big, this.pageHeight * 0.9), big, this.pageWidth / 2, this.pageHeight / 2, -35);
  }
  newPage() {
    if (this.open) { this.stamp(); this.canvas.endPage(); }
    this.pageNumber++; this.canvas.beginPage(this.pageNumber); this.open = true; this.y = this.marginTop;
    this.header?.(this.canvas, this.pageNumber);
    return this;
  }
  private ensure() { if (!this.open) this.newPage(); }
  space(points: number) { this.ensure(); this.y += points; if (this.y > this.bottom) this.newPage(); }
  keep(points: number) { this.ensure(); if (this.remaining < points) this.newPage(); }
  text(text: string, style: PdfStyle, opts: { xOffset?: number; width?: number; align?: PdfAlign; spacingMult?: number } = {}) {
    this.ensure();
    if (!text) return;
    const x = opts.xOffset ?? 0;
    const l = this.canvas.layout(text, style, Math.max(10, opts.width ?? this.contentWidth - x), opts.align ?? 'START', opts.spacingMult ?? 1);
    for (let i = 0; i < l.lines.length; i++) {
      if (this.y + l.lineHeight > this.bottom) this.newPage();
      this.canvas.drawLine(l, i, this.marginLeft + x, this.y);
      this.y += l.lineHeight;
    }
  }
  rule(color = PdfColors.LIGHT_GREY, thickness = 0.8) {
    this.ensure(); this.canvas.drawRule(this.marginLeft, this.y, this.marginLeft + this.contentWidth, this.y, color, thickness); this.y += thickness;
  }
  /** Draws a picture centred, scaled to fit. Unreadable pictures are skipped. */
  async image(blob: Blob, maxWidth: number, maxHeight: number) {
    this.ensure();
    let bmp: ImageBitmap;
    try { bmp = await createImageBitmap(blob); } catch { return; }
    const k = Math.min(maxWidth / bmp.width, maxHeight / bmp.height, 1);
    const w = bmp.width * k, h = bmp.height * k;
    this.keep(h);
    this.canvas.drawImage(bmp, this.marginLeft + (this.contentWidth - w) / 2, this.y, w, h);
    bmp.close();
    this.y += h;
  }
  finish(): Blob { this.ensure(); this.stamp(); this.canvas.endPage(); this.open = false; return this.canvas.finish(); }
}
