import { Component, computed, input, output } from '@angular/core';
import { SoftField, SoftPicker } from '../ui/common';
import { DEFAULT_FORMAT, detailValue, encodeDetails, FormatField, formatOf, parseDetails, visibleFields } from '../domain/formats';

/**
 * The details that belong to a film format (seasons for a series, interval for a feature, song for a music video…),
 * laid out compactly: short values two to a row, toggles as switches. Used by Overview and the New movie popup.
 */
@Component({
  selector: 'sc-format-details', standalone: true, imports: [SoftField, SoftPicker],
  template: `<div class="fd">
    @if (fmt().runtime; as rt) {
      <sc-soft-field class="cell" [label]="rt.label" [value]="runtime() ?? ''" [placeholder]="rt.placeholder" [numeric]="true" (valueChange)="runtimeChange.emit($event)" />
    }
    @for (f of fields(); track f.key) {
      @switch (f.kind) {
        @case ('toggle') {
          <button type="button" class="tg" role="switch" [attr.aria-checked]="val(f) === true" (click)="set(f, val(f) !== true)">
            <span class="body-large grow" style="text-align:left">{{f.label}}</span><span class="switch" [class.on]="val(f) === true"></span></button>
        }
        @case ('choice') {
          <sc-soft-picker class="cell" [class.wide]="f.wide" [label]="f.label" [options]="f.options ?? []" [selected]="$any(val(f))" placeholder="Choose" (changed)="set(f, $event)" />
        }
        @default {
          <sc-soft-field class="cell" [class.wide]="f.wide" [label]="f.label" [value]="$any(val(f))" [placeholder]="f.placeholder ?? ''" [numeric]="f.kind === 'number'"
            [caps]="f.kind === 'text' ? 'words' : 'off'" (valueChange)="set(f, $event)" />
        }
      }
    }
  </div>`,
  styles: [`:host{display:block} .fd{display:grid;grid-template-columns:1fr 1fr;gap:12px 10px;align-items:end}
    .cell{min-width:0} .wide,.tg{grid-column:1/-1}
    .tg{display:flex;align-items:center;gap:12px;min-height:50px;border:none;background:var(--background);border-radius:var(--r-field);padding:0 12px 0 14px;cursor:pointer;color:var(--on-surface)}`],
})
export class FormatDetailsEditor {
  format = input<string>(DEFAULT_FORMAT);
  details = input<string>('');
  runtime = input<string | null>(null);
  detailsChange = output<string>();
  runtimeChange = output<string>();
  fmt = computed(() => formatOf(this.format()));
  parsed = computed(() => parseDetails(this.details()));
  fields = computed(() => visibleFields(this.fmt(), this.parsed()));
  val = (f: FormatField) => detailValue(this.parsed(), f);
  set(f: FormatField, v: string | boolean) { this.detailsChange.emit(encodeDetails({ ...this.parsed(), [f.key]: v })); }
}

