import { Component, computed, inject, input, output, signal } from '@angular/core';
import { Movie } from '../data/models';
import { Dates } from '../domain/utils';
import { Poster, SoftField, StatusChip } from '../ui/common';
import { StudioRepository } from '../data/studio';
import { Nav } from '../ui/nav';
import { ActivatedRoute } from '@angular/router';
import { TopBar } from '../ui/shell';
import { DEFAULT_FORMAT, encodeDetails, FILM_FORMATS, formatOf, parseDetails } from '../domain/formats';
import { FormatDetailsEditor } from './format-details';

/** Poster-style card used in grids. */
@Component({
  selector: 'sc-movie-card', standalone: true, imports: [Poster, StatusChip],
  template: `<div class="card click" style="overflow:hidden" (click)="open.emit()">
    <div class="pos">
      <sc-poster class="fill" [path]="movie().posterPath" [title]="movie().title" />
      <div class="shade"></div>
      <button class="icon-btn star" [attr.aria-label]="movie().isFavorite ? 'Remove from favourites' : 'Add to favourites'" (click)="$event.stopPropagation(); favorite.emit()">
        <span class="mi" [class.mo]="!movie().isFavorite" [style.color]="movie().isFavorite ? 'var(--gold)' : 'rgba(255,255,255,.8)'">{{movie().isFavorite ? 'star' : 'star_border'}}</span>
      </button>
      <div class="info col">
        @if (movie().genre.trim()) { <div class="label-small ellipsis" style="color:var(--gold-soft)">{{movie().genre}}</div> }
        <div class="title-large clamp-2" style="color:#fff">{{movie().title}}</div>
        @if (brief()) { <div class="body-small clamp-2" style="color:rgba(255,255,255,.75)">{{brief()}}</div> }
      </div>
    </div>
    <div class="col gap-6" style="padding:10px 12px">
      <sc-status-chip [status]="movie().status" />
      <div class="label-small c-variant ellipsis">Edited {{rel()}}</div>
    </div>
  </div>`,
  styles: [`:host{display:block;min-width:0}
    .pos{position:relative;width:100%;aspect-ratio:2/2.6}
    .pos sc-poster{position:absolute;inset:0}
    .shade{position:absolute;inset:0;background:linear-gradient(transparent 45%, rgba(0,0,0,.92))}
    .star{position:absolute;top:0;right:0;z-index:2}
    .info{position:absolute;left:0;right:0;bottom:0;padding:12px}`],
})
export class MovieCard {
  movie = input.required<Movie>();
  open = output<void>();
  favorite = output<void>();
  brief = computed(() => this.movie().concept.trim());
  rel = computed(() => Dates.relative(this.movie().updatedAt));
}

/** Compact horizontal row used for "recently edited" lists. */
@Component({
  selector: 'sc-movie-row', standalone: true, imports: [Poster, StatusChip],
  template: `<div class="card click row" style="padding:10px" (click)="open.emit()">
    <sc-poster [path]="movie().posterPath" [title]="movie().title" [small]="true" style="width:52px;height:70px;border-radius:var(--r-sm);flex:none" />
    <div class="col grow gap-2" style="margin-left:14px;gap:3px">
      <div class="title-medium ellipsis">{{movie().title}}</div>
      <div class="body-small c-variant ellipsis">{{sub()}}</div>
      <sc-status-chip [status]="movie().status" />
    </div>
    @if (movie().isFavorite) { <span class="mi s18" style="color:var(--gold)">star</span> }
  </div>`,
  styles: [':host{display:block;min-width:0}'],
})
export class MovieRow {
  movie = input.required<Movie>();
  open = output<void>();
  sub = computed(() => [this.movie().genre, this.movie().language].filter(s => s.trim()).join(' · ') || `Edited ${Dates.relative(this.movie().updatedAt)}`);
}

/**
 * New movie, as its own screen: the title, then the format. The rest of the form follows the format: a feature asks
 * about acts and the interval, a short film about festivals, a series about seasons and episodes, and the story
 * structure shown below changes with it. Values typed for one format are kept if the user switches back.
 */
@Component({
  selector: 'sc-new-movie-screen', standalone: true, imports: [TopBar, SoftField, FormatDetailsEditor],
  template: `<div class="screen">
    <sc-topbar title="New movie" [scrolled]="scrolled()" (goBack)="nav.back()" />
    <div class="screen-body scroll-y" (scroll)="scrolled.set($any($event.target).scrollTop > 0)">
      <div class="form">
    <div class="col gap-14">
          <sc-soft-field label="Movie title *" [(value)]="title" caps="words" placeholder="Working title" />
          <div class="col gap-6">
            <div class="lbl">Format</div>
            <div class="fmts" role="radiogroup" aria-label="Format">
              @for (f of formats; track f.name) {
                <button type="button" class="fmt" role="radio" [attr.aria-checked]="f.name === format()" [class.sel]="f.name === format()" (click)="format.set(f.name)">
                  <span class="mi mo s20">{{f.icon}}</span><span class="ellipsis">{{f.name}}</span></button>
              }
            </div>
            <div class="body-small c-variant">{{fmt().blurb}}</div>
          </div>
          <div class="sect">
            <div class="lbl" style="margin-bottom:8px">{{fmt().name}} details</div>
            <sc-format-details [format]="format()" [details]="details()" [runtime]="runtime()" (detailsChange)="details.set($event)" (runtimeChange)="runtime.set($event.replace(digits, '').slice(0, 4))" />
            @if (!fmt().fields.length && !fmt().runtime) { <div class="body-small c-variant">No extra details for this format.</div> }
          </div>
          <div class="g2">
            <sc-soft-field label="Genre" placeholder="Action thriller" [(value)]="genre" caps="words" />
            <sc-soft-field label="Language" placeholder="Telugu" [(value)]="language" caps="words" />
          </div>
          <sc-soft-field label="Story concept (optional)" [(value)]="concept" [minLines]="2" placeholder="The idea in a few lines." />
          <div class="col gap-6">
            <div class="lbl">Story structure</div>
            <div class="flow">
              @for (p of parts(); track p.key; let l = $last) { <span class="step">{{p.label}}</span>@if (!l) { <span class="mi s16 c-variant">chevron_right</span> } }
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="bar">
      <button class="btn text" (click)="nav.back()">Cancel</button>
      <button class="btn filled" [disabled]="!title().trim() || saving()" (click)="ok()"><span class="mi s18">check</span>Create movie</button>
    </div>
  </div>`,
  styles: [`.form{max-width:640px;margin:0 auto;padding:8px 20px 24px 20px}
    .bar{flex:none;display:flex;justify-content:flex-end;gap:8px;padding:10px 16px calc(10px + var(--safe-bottom)) 16px;border-top:1px solid var(--outline-variant);background:var(--background)}
    .lbl{font-size:.75rem;line-height:1rem;font-weight:500;color:var(--on-surface-variant)}
    .fmts{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:8px}
    .fmt{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 12px;border-radius:12px;border:1px solid var(--outline-variant);background:var(--background);color:var(--on-surface);cursor:pointer;font-size:.875rem;font-weight:500;min-width:0;transition:background-color .15s,border-color .15s}
    .fmt .mi{color:var(--on-surface-variant)}
    .fmt.sel{background:var(--primary);border-color:var(--primary);color:var(--on-primary)} .fmt.sel .mi{color:var(--on-primary)}
    .sect{border-radius:16px;background:color-mix(in srgb, var(--primary) 5%, transparent);padding:12px}
    .g2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    .flow{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
    .step{font-size:.75rem;font-weight:500;padding:3px 10px;border-radius:999px;background:var(--surface-container-highest);color:var(--on-surface)}`],
})
export class NewMovieScreen {
  nav = inject(Nav);
  private studio = inject(StudioRepository);
  /** Set when opened from a universe: the new movie is connected to it. */
  private universe = Number(inject(ActivatedRoute).snapshot.queryParamMap.get('universe')) || 0;
  formats = FILM_FORMATS;
  digits = /\D/g;
  title = signal(''); genre = signal(''); language = signal(''); concept = signal('');
  format = signal(DEFAULT_FORMAT); details = signal(''); runtime = signal('');
  scrolled = signal(false); saving = signal(false);
  fmt = computed(() => formatOf(this.format()));
  parts = computed(() => this.fmt().parts(parseDetails(this.details())));
  async ok() {
    if (!this.title().trim() || this.saving()) return;
    this.saving.set(true);
    // Only the chosen format's details are saved.
    const keys = new Set(this.fmt().fields.map(f => f.key));
    const d = parseDetails(this.details()); const mine: Record<string, string | boolean> = {};
    for (const [k, v] of Object.entries(d)) if (keys.has(k)) mine[k] = v;
    const id = await this.studio.createMovie(this.title().trim(), this.genre().trim(), '', this.concept().trim(), {
      language: this.language().trim(), format: this.format(), formatDetails: encodeDetails(mine),
      runtimeMinutes: this.fmt().runtime && this.runtime() ? Number(this.runtime()) : null,
    });
    if (this.universe) await this.studio.addMoviesTo(this.universe, [id]);
    // The new screen takes this one's place, so Back from the movie returns to where "New movie" was tapped.
    this.nav.replace(['/movie', id], { tab: 'OVERVIEW' });
  }
}
