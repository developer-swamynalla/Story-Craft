/*
 * DATABASE SCHEMA (same records and field names as the Android/iPhone app, so backups and Drive sync match)
 *
 *   movies ─┬─< story_sections        (one row per StorySection per movie)
 *           ├─< scenes ─┬─< scene_characters >─ characters
 *           │           └─ script (JSON list of ScriptElement)
 *           ├─< characters ─┬─< character_relationships
 *           │               └─< character_stages (life stages, looks, personalities)
 *           ├─< dialogues / world_entries / timeline_events / production_items
 *   ideas  (independent library; optional movieId)
 *   universes ─┬─< universe_movies >─ movies          (a shared cinematic universe; links only, never copies)
 *              └─< universe_characters >─ characters
 *
 * Every enum is stored by its name, exactly like the Kotlin app.
 */

export const now = () => Date.now();

// ---------------- Enums (name -> label) ----------------

export const ProjectStatus = {
  NEW_IDEA: 'New Idea',
  STORY_DEVELOPMENT: 'Story Development',
  SCREENPLAY_WRITING: 'Screenplay Writing',
  PRE_PRODUCTION: 'Pre-production',
  COMPLETED: 'Completed',
  ARCHIVED: 'Archived',
} as const;
export type ProjectStatus = keyof typeof ProjectStatus;
export const PROJECT_STATUSES = Object.keys(ProjectStatus) as ProjectStatus[];
export const inDevelopment = (s: ProjectStatus) => s === 'STORY_DEVELOPMENT' || s === 'SCREENPLAY_WRITING' || s === 'PRE_PRODUCTION';

export const StorySectionInfo = {
  ONE_LINE: ['One-line Story', 'Your entire film in a single sentence.'],
  IDEA: ['Story Idea', 'The spark. What made you want to tell this story?'],
  CONCEPT: ['Story Concept', 'The premise, world and central dramatic question.'],
  INTRODUCTION: ['Introduction', 'How the audience enters this world and meets the hero.'],
  BEGINNING: ['Beginning', 'The setup, the normal world and the inciting incident.'],
  FIRST_HALF: ['First Half', 'Rising action leading towards the interval.'],
  INTERVAL: ['Interval Block', 'The interval bang — the twist or high point that ends the first half.'],
  SECOND_HALF: ['Second Half', 'Complications, escalation and the road to the climax.'],
  CLIMAX: ['Climax', 'The final confrontation and the highest point of the story.'],
  ENDING: ['Ending', 'Resolution, aftermath and the final image.'],
  NARRATION: ['Complete Story Narration', 'The full narration, as you would narrate it to a producer or hero.'],
} as const;
export type StorySection = keyof typeof StorySectionInfo;
/** The parts shown in the Story tab (One-line, Idea and Concept are covered by Overview now). */
export const STORY_SHOWN: StorySection[] = (Object.keys(StorySectionInfo) as StorySection[]).filter(s => s !== 'ONE_LINE' && s !== 'IDEA' && s !== 'CONCEPT');
export const sectionLabel = (s: StorySection) => StorySectionInfo[s]?.[0] ?? s;
export const sectionHint = (s: StorySection) => StorySectionInfo[s]?.[1] ?? '';

export const CharacterCategory = {
  HERO: 'Hero', HEROINE: 'Heroine', ANTAGONIST: 'Antagonist', SUPPORTING: 'Supporting', COMEDIAN: 'Comedian', CAMEO: 'Cameo', OTHER: 'Other',
} as const;
export type CharacterCategory = keyof typeof CharacterCategory;
export const CHARACTER_CATEGORIES = Object.keys(CharacterCategory) as CharacterCategory[];

export const DialogueCategory = {
  GENERAL: 'General', PUNCH: 'Punch', EMOTIONAL: 'Emotional', COMEDY: 'Comedy', VILLAIN: 'Villain', ROMANTIC: 'Romantic', VOICE_OVER: 'Voice-over',
} as const;
export type DialogueCategory = keyof typeof DialogueCategory;
export const DIALOGUE_CATEGORIES = Object.keys(DialogueCategory) as DialogueCategory[];

export const WorldCategory = {
  UNIVERSE: 'Movie Universe', LOCATION: 'Fictional Locations', HISTORY: 'Historical Background', RULES: 'World Rules',
  POLITICS: 'Political Systems', ORGANIZATION: 'Organizations', FAMILY: 'Families & Generations', MYTHOLOGY: 'Mythology References',
  TECHNOLOGY: 'Technology & Fictional Elements', FACT: 'Important Story Facts',
} as const;
export type WorldCategory = keyof typeof WorldCategory;
export const WORLD_CATEGORIES = Object.keys(WorldCategory) as WorldCategory[];

export const IdeaType = {
  STORY: 'Story Idea', CHARACTER: 'Character', SCENE: 'Scene Idea', CLIMAX: 'Climax Idea', TWIST: 'Twist Idea', DIALOGUE: 'Dialogue Idea',
  MUSIC: 'Background Music', VISUAL: 'Visual Reference', CONCEPT: 'Future Movie Concept',
} as const;
export type IdeaType = keyof typeof IdeaType;
export const IDEA_TYPES = Object.keys(IdeaType) as IdeaType[];

/** label, hasCost, hasDate, personLabel */
export const ProductionCategoryInfo = {
  CAST: ['Cast', false, false, 'Character / Role'],
  CREW: ['Crew', false, false, 'Department / Role'],
  LOCATION: ['Locations', true, false, 'Address / Contact'],
  PROP: ['Props', true, false, 'Source / Owner'],
  COSTUME: ['Costumes', true, false, 'Character'],
  VEHICLE: ['Vehicles', true, false, 'Source / Owner'],
  KEY_SCENE: ['Shooting Scenes', false, false, 'Scene reference'],
  SCHEDULE: ['Shooting Schedule', false, true, 'Location / Call time'],
  CHECKLIST: ['Checklist', false, true, 'Owner'],
  BUDGET: ['Budget', true, false, 'Department'],
  NOTE: ['Production Notes', false, false, 'Topic'],
} as const;
export type ProductionCategory = keyof typeof ProductionCategoryInfo;
export const PRODUCTION_CATEGORIES = Object.keys(ProductionCategoryInfo) as ProductionCategory[];

export const IntExt = { INT: 'INT.', EXT: 'EXT.', INT_EXT: 'INT./EXT.' } as const;
export type IntExt = keyof typeof IntExt;
export const INT_EXTS = Object.keys(IntExt) as IntExt[];

export const TIMES_OF_DAY = ['DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING', 'DAWN', 'DUSK', 'CONTINUOUS', 'LATER'] as const;
export type TimeOfDay = typeof TIMES_OF_DAY[number];

export const ScriptElementTypeLabel = {
  ACTION: 'Action', CHARACTER: 'Character', PARENTHETICAL: 'Parenthetical', DIALOGUE: 'Dialogue', VOICE_OVER: 'Voice-over',
  TRANSITION: 'Transition', SHOT: 'Camera', FLASHBACK: 'Flashback', MONTAGE: 'Montage',
} as const;
export type ScriptElementType = keyof typeof ScriptElementTypeLabel;
export const SCRIPT_TYPES = Object.keys(ScriptElementTypeLabel) as ScriptElementType[];
/** The element type that most naturally follows this one when pressing "next". */
export function nextScriptType(t: ScriptElementType): ScriptElementType {
  switch (t) {
    case 'CHARACTER': case 'VOICE_OVER': case 'PARENTHETICAL': return 'DIALOGUE';
    case 'DIALOGUE': return 'CHARACTER';
    default: return 'ACTION';
  }
}

export const KIND_STAGE = 'STAGE';
export const KIND_PERSONA = 'PERSONA';
export const KIND_LOOK = 'LOOK';

// ---------------- Records ----------------

export interface Movie {
  id: number; title: string; alternativeTitle: string; posterPath: string | null; genre: string; language: string; format: string;
  concept: string; logline: string; shortSynopsis: string; detailedSynopsis: string; theme: string; targetAudience: string;
  runtimeMinutes: number | null; directorNotes: string; status: ProjectStatus; isFavorite: boolean; tags: string;
  createdAt: number; updatedAt: number; lastOpenedAt: number; deletedAt: number | null;
  /** Format-specific details (seasons, interval, song…) as JSON; '' when none. Added in 2.5.7. */
  formatDetails: string;
}
export interface StorySectionRow { id: number; movieId: number; section: StorySection; content: string; updatedAt: number; }
export interface Scene {
  id: number; movieId: number; position: number; sceneNumber: number; title: string; intExt: IntExt; location: string; timeOfDay: TimeOfDay;
  isFlashback: boolean; description: string; action: string; dialogueNotes: string; emotionalTone: string; purpose: string;
  durationMinutes: number | null; directorNotes: string; continuityNotes: string; script: string; createdAt: number; updatedAt: number;
}
export interface Character {
  id: number; movieId: number; name: string; photoPath: string | null; category: CharacterCategory; age: string; gender: string; occupation: string;
  appearance: string; personality: string; background: string; family: string; strengths: string; weaknesses: string; goals: string;
  motivations: string; fears: string; secrets: string; relationshipsNotes: string; arc: string; importantDialogues: string; directorNotes: string;
  isFavorite: boolean; createdAt: number; updatedAt: number;
}
export interface CharacterStage {
  id: number; characterId: number; label: string; age: string; period: string; actor: string; photoPath: string | null; appearance: string;
  personality: string; notes: string; sortOrder: number; createdAt: number; updatedAt: number; kind: string;
}
export interface SceneCharacter { sceneId: number; characterId: number; }
export interface Relationship { id: number; movieId: number; fromCharacterId: number; toCharacterId: number; relationType: string; description: string; }
export interface Dialogue {
  id: number; movieId: number; characterId: number | null; sceneId: number | null; text: string; category: DialogueCategory; context: string;
  isFavorite: boolean; createdAt: number; updatedAt: number;
}
export interface WorldEntry { id: number; movieId: number; category: WorldCategory; title: string; content: string; createdAt: number; updatedAt: number; }
export interface TimelineEvent { id: number; movieId: number; position: number; whenLabel: string; title: string; description: string; }
export interface ProductionItem {
  id: number; movieId: number; category: ProductionCategory; title: string; person: string; details: string; dateLabel: string;
  cost: number | null; isDone: boolean; position: number; createdAt: number;
}
/** A shared cinematic universe. Movies and characters are connected to it, never copied or moved. */
export interface Universe {
  id: number; name: string; description: string; notes: string; coverPath: string | null; createdAt: number; updatedAt: number;
}
/** A movie connected to a universe; [position] is its place in the universe's order. */
export interface UniverseMovie { universeId: number; movieId: number; position: number; addedAt: number; }
/** A character connected to a universe. */
export interface UniverseCharacter { universeId: number; characterId: number; addedAt: number; }

export interface Idea {
  id: number; type: IdeaType; title: string; content: string; imagePath: string | null; movieId: number | null; isFavorite: boolean;
  tags: string; createdAt: number; updatedAt: number; deletedAt: number | null;
}

// ---------------- Defaults (same as the Kotlin data classes) ----------------

export function newMovie(p: Partial<Movie> & { title: string }): Movie {
  const t = now();
  return {
    id: 0, alternativeTitle: '', posterPath: null, genre: '', language: '', format: '', concept: '', logline: '', shortSynopsis: '',
    detailedSynopsis: '', theme: '', targetAudience: '', runtimeMinutes: null, directorNotes: '', status: 'NEW_IDEA', isFavorite: false, tags: '',
    createdAt: t, updatedAt: t, lastOpenedAt: 0, deletedAt: null, formatDetails: '', ...p,
  };
}
export function newUniverse(p: Partial<Universe> & { name: string }): Universe {
  const t = now();
  return { id: 0, description: '', notes: '', coverPath: null, createdAt: t, updatedAt: t, ...p };
}
export function newScene(p: Partial<Scene> & { movieId: number; position: number; sceneNumber: number }): Scene {
  const t = now();
  return {
    id: 0, title: '', intExt: 'INT', location: '', timeOfDay: 'DAY', isFlashback: false, description: '', action: '', dialogueNotes: '',
    emotionalTone: '', purpose: '', durationMinutes: null, directorNotes: '', continuityNotes: '', script: '[]', createdAt: t, updatedAt: t, ...p,
  };
}
export function newCharacter(p: Partial<Character> & { movieId: number; name: string }): Character {
  const t = now();
  return {
    id: 0, photoPath: null, category: 'SUPPORTING', age: '', gender: '', occupation: '', appearance: '', personality: '', background: '', family: '',
    strengths: '', weaknesses: '', goals: '', motivations: '', fears: '', secrets: '', relationshipsNotes: '', arc: '', importantDialogues: '',
    directorNotes: '', isFavorite: false, createdAt: t, updatedAt: t, ...p,
  };
}
export function newStage(p: Partial<CharacterStage> & { characterId: number; label: string }): CharacterStage {
  const t = now();
  return { id: 0, age: '', period: '', actor: '', photoPath: null, appearance: '', personality: '', notes: '', sortOrder: 0, createdAt: t, updatedAt: t, kind: KIND_STAGE, ...p };
}
export function newDialogue(p: Partial<Dialogue> & { movieId: number; text: string }): Dialogue {
  const t = now();
  return { id: 0, characterId: null, sceneId: null, category: 'GENERAL', context: '', isFavorite: false, createdAt: t, updatedAt: t, ...p };
}
export function newWorldEntry(p: Partial<WorldEntry> & { movieId: number; category: WorldCategory; title: string }): WorldEntry {
  const t = now();
  return { id: 0, content: '', createdAt: t, updatedAt: t, ...p };
}
export function newTimelineEvent(p: Partial<TimelineEvent> & { movieId: number; position: number; title: string }): TimelineEvent {
  return { id: 0, whenLabel: '', description: '', ...p };
}
export function newProductionItem(p: Partial<ProductionItem> & { movieId: number; category: ProductionCategory; title: string }): ProductionItem {
  return { id: 0, person: '', details: '', dateLabel: '', cost: null, isDone: false, position: 0, createdAt: now(), ...p };
}
export function newIdea(p: Partial<Idea> & { title: string }): Idea {
  const t = now();
  return { id: 0, type: 'STORY', content: '', imagePath: null, movieId: null, isFavorite: false, tags: '', createdAt: t, updatedAt: t, deletedAt: null, ...p };
}

/** Field order of every record, exactly as the Kotlin classes declare them (used for backups and Drive sync). */
export const FIELD_ORDER: Record<string, string[]> = {
  movies: ['id', 'title', 'alternativeTitle', 'posterPath', 'genre', 'language', 'format', 'concept', 'logline', 'shortSynopsis', 'detailedSynopsis', 'theme',
    'targetAudience', 'runtimeMinutes', 'directorNotes', 'status', 'isFavorite', 'tags', 'createdAt', 'updatedAt', 'lastOpenedAt', 'deletedAt', 'formatDetails'],
  story: ['id', 'movieId', 'section', 'content', 'updatedAt'],
  scenes: ['id', 'movieId', 'position', 'sceneNumber', 'title', 'intExt', 'location', 'timeOfDay', 'isFlashback', 'description', 'action', 'dialogueNotes',
    'emotionalTone', 'purpose', 'durationMinutes', 'directorNotes', 'continuityNotes', 'script', 'createdAt', 'updatedAt'],
  characters: ['id', 'movieId', 'name', 'photoPath', 'category', 'age', 'gender', 'occupation', 'appearance', 'personality', 'background', 'family',
    'strengths', 'weaknesses', 'goals', 'motivations', 'fears', 'secrets', 'relationshipsNotes', 'arc', 'importantDialogues', 'directorNotes', 'isFavorite',
    'createdAt', 'updatedAt'],
  character_stages: ['id', 'characterId', 'label', 'age', 'period', 'actor', 'photoPath', 'appearance', 'personality', 'notes', 'sortOrder', 'createdAt', 'updatedAt', 'kind'],
  scene_characters: ['sceneId', 'characterId'],
  relationships: ['id', 'movieId', 'fromCharacterId', 'toCharacterId', 'relationType', 'description'],
  dialogues: ['id', 'movieId', 'characterId', 'sceneId', 'text', 'category', 'context', 'isFavorite', 'createdAt', 'updatedAt'],
  world: ['id', 'movieId', 'category', 'title', 'content', 'createdAt', 'updatedAt'],
  timeline: ['id', 'movieId', 'position', 'whenLabel', 'title', 'description'],
  production: ['id', 'movieId', 'category', 'title', 'person', 'details', 'dateLabel', 'cost', 'isDone', 'position', 'createdAt'],
  ideas: ['id', 'type', 'title', 'content', 'imagePath', 'movieId', 'isFavorite', 'tags', 'createdAt', 'updatedAt', 'deletedAt'],
  universes: ['id', 'name', 'description', 'notes', 'coverPath', 'createdAt', 'updatedAt'],
  universe_movies: ['universeId', 'movieId', 'position', 'addedAt'],
  universe_characters: ['universeId', 'characterId', 'addedAt'],
};

/**
 * Fields added after 2.5.6 that are left out of backups and Drive sync while they are empty, so records that don't
 * use them look exactly as before (older devices see no change, and nothing is re-sent after updating).
 */
export const OMIT_WHEN_EMPTY: Record<string, string[]> = { movies: ['formatDetails'] };

/** Fills missing fields with the app's defaults (records from older backups or the other app). */
export const DEFAULTS: Record<string, () => any> = {
  movies: () => newMovie({ title: '' }),
  story: () => ({ id: 0, movieId: 0, section: 'NARRATION', content: '', updatedAt: now() }),
  scenes: () => newScene({ movieId: 0, position: 0, sceneNumber: 0 }),
  characters: () => newCharacter({ movieId: 0, name: '' }),
  character_stages: () => newStage({ characterId: 0, label: '' }),
  scene_characters: () => ({ sceneId: 0, characterId: 0 }),
  relationships: () => ({ id: 0, movieId: 0, fromCharacterId: 0, toCharacterId: 0, relationType: '', description: '' }),
  dialogues: () => newDialogue({ movieId: 0, text: '' }),
  world: () => newWorldEntry({ movieId: 0, category: 'UNIVERSE', title: '' }),
  timeline: () => newTimelineEvent({ movieId: 0, position: 0, title: '' }),
  production: () => newProductionItem({ movieId: 0, category: 'NOTE', title: '' }),
  ideas: () => newIdea({ title: '' }),
  universes: () => newUniverse({ name: '' }),
  universe_movies: () => ({ universeId: 0, movieId: 0, position: 0, addedAt: now() }),
  universe_characters: () => ({ universeId: 0, characterId: 0, addedAt: now() }),
};

/** Puts a record's fields in the Kotlin order, with defaults for anything missing. */
export function ordered(table: string, row: any): any {
  const d = DEFAULTS[table]();
  const out: any = {};
  for (const k of FIELD_ORDER[table]) out[k] = row[k] === undefined ? d[k] : row[k];
  return out;
}
