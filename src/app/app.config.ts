import { ApplicationConfig, provideBrowserGlobalErrorListeners, provideZonelessChangeDetection, isDevMode } from '@angular/core';
import { ActivatedRouteSnapshot, BaseRouteReuseStrategy, PreloadAllModules, provideRouter, Router, RouteReuseStrategy, withComponentInputBinding, withHashLocation, withPreloading, withViewTransitions } from '@angular/router';
import { inject } from '@angular/core';

/** A screen opened for another movie or scene starts fresh instead of reusing the one on screen. */
class FreshScreens extends BaseRouteReuseStrategy {
  override shouldReuseRoute(f: ActivatedRouteSnapshot, c: ActivatedRouteSnapshot) {
    return f.routeConfig === c.routeConfig && JSON.stringify(f.params) === JSON.stringify(c.params) && JSON.stringify(f.queryParams) === JSON.stringify(c.queryParams);
  }
}
import { routes } from './app.routes';
import { provideServiceWorker } from '@angular/service-worker';
import { Capacitor } from '@capacitor/core';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(routes, withHashLocation(), withComponentInputBinding(),
      // Every screen is loaded in the background at start, so opening one never waits.
      withPreloading(PreloadAllModules),
      // Screens slide in gently like the native app (fade + small slide; going back slides out).
      withViewTransitions({
        skipInitialTransition: true,
        onViewTransitionCreated: () => {
          const router = inject(Router) as any;
          const nav = router.currentNavigation?.() ?? router.getCurrentNavigation?.();
          document.documentElement.classList.toggle('vt-back', nav?.trigger === 'popstate');
        },
      })),
    { provide: RouteReuseStrategy, useClass: FreshScreens },
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode() && !Capacitor.isNativePlatform(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
