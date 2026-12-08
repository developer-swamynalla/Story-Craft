import { Routes } from '@angular/router';
import { MainScreen } from './screens/main';
import { ProfileScreen } from './screens/profile';
import { AppearanceScreen, BackupSettings, DocumentsSettings, PrivacySettings, WritingSettings } from './screens/settings';
import { TrashScreen } from './screens/library';
import { IdeaEditScreen } from './screens/ideas';

export const routes: Routes = [
  { path: '', component: MainScreen },
  { path: 'profile', component: ProfileScreen },
  { path: 'appearance', component: AppearanceScreen },
  { path: 'settings/writing', component: WritingSettings },
  { path: 'settings/documents', component: DocumentsSettings },
  { path: 'settings/backup', component: BackupSettings },
  { path: 'settings/privacy', component: PrivacySettings },
  { path: 'trash', component: TrashScreen },
  { path: 'newMovie', loadComponent: () => import('./screens/movie-parts').then(m => m.NewMovieScreen) },
  { path: 'idea/:id', component: IdeaEditScreen },
  { path: 'movie/:id', loadComponent: () => import('./screens/workspace').then(m => m.WorkspaceScreen) },
  { path: 'story/:movieId/:section', loadComponent: () => import('./screens/story').then(m => m.StoryEditorScreen) },
  { path: 'storyRead/:movieId', loadComponent: () => import('./screens/story').then(m => m.StoryReaderScreen) },
  { path: 'sceneScript/:id', loadComponent: () => import('./screens/screenplay').then(m => m.SceneScriptScreen) },
  { path: 'screenplayRead/:movieId', loadComponent: () => import('./screens/screenplay').then(m => m.ScreenplayReaderScreen) },
  { path: 'scene/:id', loadComponent: () => import('./screens/scene').then(m => m.SceneDetailScreen) },
  { path: 'character/:id', loadComponent: () => import('./screens/character').then(m => m.CharacterEditScreen) },
  { path: 'search', loadComponent: () => import('./screens/search').then(m => m.SearchScreen) },
  { path: 'universes', loadComponent: () => import('./screens/universes').then(m => m.UniversesScreen) },
  { path: 'universe/:id', loadComponent: () => import('./screens/universes').then(m => m.UniverseScreen) },
  { path: 'voice', loadComponent: () => import('./screens/voice-notes').then(m => m.VoiceNotesScreen) },
  { path: '**', redirectTo: '' },
];
