import { Injectable, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';

export const TOP = ['home', 'movies', 'ideas', 'library', 'settings'] as const;
export type TopRoute = typeof TOP[number];
export const TOP_DESTS: { route: TopRoute; label: string; icon: string }[] = [
  { route: 'home', label: 'Home', icon: 'home' },
  { route: 'movies', label: 'Movies', icon: 'movie' },
  { route: 'ideas', label: 'Ideas', icon: 'lightbulb' },
  { route: 'library', label: 'Library', icon: 'local_library' },
  { route: 'settings', label: 'Settings', icon: 'settings' },
];

/** Moving between screens, like the app's navigation: main sections sit side by side, other screens stack on top. */
@Injectable({ providedIn: 'root' })
export class Nav {
  private router = inject(Router);
  private location = inject(Location);
  /** Which main section is showing (Home, Movies, Ideas, Library, Settings). */
  readonly page = signal(0);
  readonly onMain = signal(true);
  private depth = 0;
  private popping = false;

  constructor() {
    this.router.events.subscribe(e => {
      if (e instanceof NavigationStart) this.popping = e.navigationTrigger === 'popstate';
      if (e instanceof NavigationEnd) {
        const path = e.urlAfterRedirects.split('?')[0];
        this.onMain.set(path === '/' || path === '');
        if (this.popping) this.depth = Math.max(0, this.depth - 1); else if (!this.replacing) this.depth++;
        this.replacing = false;
      }
    });
  }
  private replacing = false;

  go(commands: any[], query?: Record<string, any>) { this.router.navigate(commands, { queryParams: query }); }
  replace(commands: any[], query?: Record<string, any>) { this.replacing = true; this.router.navigate(commands, { queryParams: query, replaceUrl: true }); }

  /** Shows one of the main sections, returning to them first if needed. */
  top(route: TopRoute) {
    this.page.set(Math.max(0, TOP.indexOf(route)));
    if (!this.onMain()) { this.replacing = true; this.router.navigate(['/'], { replaceUrl: true }); this.depth = 1; }
  }

  back() {
    if (this.depth > 1) this.location.back();
    else { this.replacing = true; this.router.navigate(['/'], { replaceUrl: true }); }
  }

  workspace(id: number, tab?: string) { this.go(['/movie', id], tab ? { tab } : undefined); }
}
