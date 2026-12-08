import { Component, computed, effect, ElementRef, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { SearchKind, SearchKinds, SearchRepository, SearchResult } from '../data/search';
import { EmptyState, FilterBar, FilterGroup, ScValue } from '../ui/common';
import { Nav } from '../ui/nav';

@Component({
  selector: 'sc-search', standalone: true, imports: [EmptyState, FilterBar, ScValue],
  template: `<div class="screen">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" (click)="nav.back()"><span class="mi">arrow_back</span></button>
      <div class="sbox">
        <span class="mi c-variant">search</span>
        <input #box [scValue]="query()" (input)="query.set($any($event.target).value)" placeholder="Search everything" aria-label="Search everything" enterkeyhint="search" />
        @if (query()) { <button class="icon-btn s40" aria-label="Clear" (click)="query.set(''); box.focus()"><span class="mi s20">close</span></button> }
      </div>
    </div>
    @if (loading()) { <div class="progress"><div></div></div> }
    @if (kinds().length > 1) {
      <div style="padding:2px 0"><sc-filter-bar [groups]="filters()" /></div>
    }
    <div class="screen-body scroll-y">
      <div class="col" style="gap:8px;padding:8px 16px 48px;max-width:900px;margin:0 auto">
        @if (query().trim().length < 2) {
          <sc-empty icon="search" title="Search your whole studio" message="Movie titles, story text, screenplays, scenes, characters, dialogues, world building, ideas and director notes." />
        } @else if (!loading() && !results().length) {
          <sc-empty icon="search_off" title="No matches" [message]="'Nothing in your studio contains “' + query() + '”.'" />
        }
        @for (r of shown(); track $index) {
          <div class="card click pad12" (click)="open(r)">
            <div class="label-large c-primary">{{label(r.kind)}}@if (r.movieTitle) { · {{r.movieTitle}}}</div>
            <div class="title-medium">{{r.title}}</div>
            <div class="body-small c-variant clamp3" style="margin-top:2px">@for (p of parts(r.snippet); track $index) {@if (p.hit) {<b class="c-primary">{{p.t}}</b>} @else {<span>{{p.t}}</span>}}</div>
          </div>
        }
      </div>
    </div>
  </div>`,
  styles: [`.sbox{flex:1;display:flex;align-items:center;gap:8px;min-width:0;padding-right:4px}
    .sbox input{flex:1;min-width:0;border:none;outline:none;background:transparent;font-size:1rem;color:var(--on-surface);height:48px}
    .progress{height:4px;background:var(--surface-container-highest);overflow:hidden;flex:none}
    .progress div{height:100%;width:40%;background:var(--primary);animation:slide 1s infinite linear}
    @keyframes slide{from{transform:translateX(-100%)}to{transform:translateX(260%)}}
    .clamp3{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}`],
})
export class SearchScreen implements OnInit {
  nav = inject(Nav);
  private repo = inject(SearchRepository);
  q = input<string>('');
  query = signal('');
  results = signal<SearchResult[]>([]);
  loading = signal(false);
  kind = signal<SearchKind | null>(null);
  filters = computed<FilterGroup[]>(() => [{ title: 'Show', options: this.kinds(), value: this.kind, labelOf: this.kindLabel }]);
  private box = viewChild<ElementRef<HTMLInputElement>>('box');
  kinds = computed(() => [...new Set(this.results().map(r => r.kind))]);
  shown = computed(() => this.results().filter(r => this.kind() == null || r.kind === this.kind()));
  kindLabel = (k: SearchKind) => `${SearchKinds[k]} (${this.results().filter(r => r.kind === k).length})`;
  label = (k: SearchKind) => SearchKinds[k];
  private run = 0;

  constructor() {
    effect(() => {
      const q = this.query();
      const n = ++this.run;
      if (q.trim().length < 2) { this.results.set([]); this.loading.set(false); return; }
      this.loading.set(true);
      setTimeout(async () => {
        if (n !== this.run) return;
        const r = await this.repo.search(q);
        if (n !== this.run) return;
        this.results.set(r); this.loading.set(false);
        if (this.kind() && !r.some(x => x.kind === this.kind())) this.kind.set(null);
      }, 250);
    });
  }
  ngOnInit() { if (this.q()) this.query.set(this.q()); setTimeout(() => this.box()?.nativeElement.focus(), 50); }

  open(r: SearchResult) { this.nav.go(r.route, r.query); }

  parts(text: string) {
    const q = this.query().trim(); const out: { t: string; hit: boolean }[] = [];
    if (!q) return [{ t: text, hit: false }];
    const low = text.toLowerCase(), ql = q.toLowerCase(); let i = 0;
    while (true) {
      const j = low.indexOf(ql, i); if (j < 0) break;
      out.push({ t: text.slice(i, j), hit: false }, { t: text.slice(j, j + q.length), hit: true }); i = j + q.length;
    }
    out.push({ t: text.slice(i), hit: false });
    return out;
  }
}
