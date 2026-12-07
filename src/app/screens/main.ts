import { Component, inject } from '@angular/core';
import { Pager } from '../ui/common';
import { Nav } from '../ui/nav';
import { HomeScreen } from './home';
import { MoviesScreen } from './movies';
import { IdeasScreen } from './ideas';
import { LibraryScreen } from './library';
import { SettingsScreen } from './settings';

/** Home, Movies, Ideas, Library and Settings live side by side in one swipeable pager. */
@Component({
  selector: 'sc-main', standalone: true, imports: [Pager, HomeScreen, MoviesScreen, IdeasScreen, LibraryScreen, SettingsScreen],
  template: `<sc-pager [count]="5" [(index)]="nav.page">
    <ng-template let-i>
      @switch (i) {
        @case (0) { <sc-home /> }
        @case (1) { <sc-movies /> }
        @case (2) { <sc-ideas /> }
        @case (3) { <sc-library /> }
        @default { <sc-settings /> }
      }
    </ng-template>
  </sc-pager>`,
  styles: [':host{display:block;position:absolute;inset:0}'],
})
export class MainScreen { nav = inject(Nav); }
