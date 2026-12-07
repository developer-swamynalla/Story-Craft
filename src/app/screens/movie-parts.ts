import { Component, computed, input, output, signal } from '@angular/core';
import { Movie } from '../data/models';
import { Dates } from '../domain/utils';
import { Dialog, Field, Poster, StatusChip } from '../ui/common';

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
  brief = computed(() => this.movie().logline.trim() || this.movie().concept.trim());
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

@Component({
  selector: 'sc-new-movie', standalone: true, imports: [Dialog, Field],
  template: `<sc-dialog title="New movie" (dismiss)="dismiss.emit()">
    <div class="col gap-10">
      <sc-field label="Movie title *" [(value)]="title" caps="words" />
      <sc-field label="Genre" placeholder="Action thriller, Family drama…" [(value)]="genre" caps="words" />
      <sc-field label="Story concept (optional)" [(value)]="concept" [multi]="true" [minLines]="2" />
    </div>
    <div actions>
      <button class="btn text" (click)="dismiss.emit()">Cancel</button>
      <button class="btn text" [disabled]="!title().trim()" (click)="create.emit({ title: title().trim(), genre: genre().trim(), concept: concept().trim() }); dismiss.emit()">Create</button>
    </div>
  </sc-dialog>`,
})
export class NewMovieDialog {
  title = signal(''); genre = signal(''); concept = signal('');
  create = output<{ title: string; genre: string; concept: string }>();
  dismiss = output<void>();
}
