import { Movie, StorySection, StorySectionInfo } from '../data/models';

/*
 * FILM FORMATS
 *
 * Each format has its own project details and its own story structure. The structure reuses the app's story
 * parts (the same records the phone app and every backup know), with names and hints that suit the format, so
 * nothing new is stored per part and switching formats never loses writing: a part the new format doesn't use
 * stays saved and is still shown, marked "from an earlier format", until it is emptied.
 *
 * The extra details (seasons, interval, song…) live in Movie.formatDetails as a small JSON object. Values of
 * every format are kept side by side, so switching away and back brings them back.
 */

export type DetailKind = 'number' | 'text' | 'choice' | 'toggle';
export interface FormatField {
  key: string; label: string; kind: DetailKind; placeholder?: string; options?: string[];
  /** Shown only when this toggle is on. */
  when?: string;
  /** Default for toggles. */
  on?: boolean;
  /** Takes a whole row (long text). */
  wide?: boolean;
}
export interface StoryPart { key: StorySection; label: string; hint: string; }
export interface FilmFormat {
  name: string; icon: string; blurb: string;
  /** Label and hint of Movie.runtimeMinutes for this format (null = not asked). */
  runtime: { label: string; placeholder: string } | null;
  fields: FormatField[];
  parts: (d: FormatDetails) => StoryPart[];
}
export type FormatDetails = Record<string, string | boolean>;

const P = (key: StorySection, label?: string, hint?: string): StoryPart =>
  ({ key, label: label ?? StorySectionInfo[key][0], hint: hint ?? StorySectionInfo[key][1] });
const NARRATION = P('NARRATION');

export const FILM_FORMATS: FilmFormat[] = [
  {
    name: 'Feature Film', icon: 'movie', blurb: 'Full-length film with acts, an interval and songs.',
    runtime: { label: 'Runtime (min)', placeholder: '150' },
    fields: [
      { key: 'acts', label: 'Structure', kind: 'choice', options: ['Three acts', 'Four acts', 'Five acts', 'Free form'] },
      { key: 'songs', label: 'Songs', kind: 'number', placeholder: '5' },
      { key: 'interval', label: 'Has an interval', kind: 'toggle', on: true },
      { key: 'intervalAt', label: 'Interval at (min)', kind: 'number', placeholder: '80', when: 'interval' },
      { key: 'intermission', label: 'Intermission length (min)', kind: 'number', placeholder: '15', when: 'interval' },
    ],
    parts: d => [P('INTRODUCTION'), P('BEGINNING'), P('FIRST_HALF', on(d, 'interval', true) ? undefined : 'Middle', on(d, 'interval', true) ? undefined : 'Rising action, complications and the midpoint.'),
      ...(on(d, 'interval', true) ? [P('INTERVAL'), P('SECOND_HALF')] : [P('SECOND_HALF', 'Road to the Climax', 'Escalation, the dark moment and the push to the end.')]),
      P('CLIMAX'), P('ENDING'), NARRATION],
  },
  {
    name: 'Short Film', icon: 'movie_filter', blurb: 'One tight idea told in minutes. No interval.',
    runtime: { label: 'Runtime (min)', placeholder: '15' },
    fields: [
      { key: 'target', label: 'Festivals or platform', kind: 'text', placeholder: 'YouTube, short film festivals' },
      { key: 'shootDays', label: 'Shooting days', kind: 'number', placeholder: '3' },
    ],
    parts: () => [
      P('INTRODUCTION', 'Hook', 'The first image or moment that grabs the audience in the opening minute.'),
      P('BEGINNING', 'Setup', 'Who, where and what they want, in as few strokes as possible.'),
      P('FIRST_HALF', 'Conflict', 'The obstacle or the turn that the whole short builds around.'),
      P('CLIMAX', 'Turn & Climax', 'The twist or peak moment the film exists for.'),
      P('ENDING', 'Resolution', 'The final beat and the image the audience leaves with.'),
      NARRATION],
  },
  {
    name: 'Web Series', icon: 'smart_display', blurb: 'Seasons and episodes for streaming.',
    runtime: { label: 'Episode length (min)', placeholder: '30' },
    fields: [
      { key: 'seasons', label: 'Seasons', kind: 'number', placeholder: '1' },
      { key: 'episodes', label: 'Episodes per season', kind: 'number', placeholder: '8' },
      { key: 'platform', label: 'Platform', kind: 'text', placeholder: 'Netflix, YouTube…', wide: true },
    ],
    parts: () => seriesParts(),
  },
  {
    name: 'TV Series', icon: 'live_tv', blurb: 'Seasons and episodes for television, with ad breaks.',
    runtime: { label: 'Episode length (min)', placeholder: '22' },
    fields: [
      { key: 'seasons', label: 'Seasons', kind: 'number', placeholder: '1' },
      { key: 'episodes', label: 'Episodes per season', kind: 'number', placeholder: '24' },
      { key: 'channel', label: 'Channel', kind: 'text', placeholder: 'Channel name' },
      { key: 'adBreaks', label: 'Ad breaks per episode', kind: 'number', placeholder: '3' },
    ],
    parts: () => seriesParts(),
  },
  {
    name: 'Documentary', icon: 'videocam', blurb: 'Real people and events, built around a subject.',
    runtime: { label: 'Runtime (min)', placeholder: '90' },
    fields: [
      { key: 'subject', label: 'Subject', kind: 'text', placeholder: 'Who or what the film is about', wide: true },
      { key: 'style', label: 'Style', kind: 'choice', options: ['Observational', 'Expository', 'Participatory', 'Investigative', 'Archival', 'Poetic'] },
      { key: 'interviews', label: 'Interviews', kind: 'number', placeholder: '6' },
    ],
    parts: () => [
      P('INTRODUCTION', 'Opening', 'The question, image or moment that pulls the audience in.'),
      P('BEGINNING', 'Subject & Context', 'Who or what this is about, and the world around it.'),
      P('FIRST_HALF', 'The Journey', 'What we follow, discover and witness.'),
      P('SECOND_HALF', 'Revelations', 'What the journey uncovers: the surprises and the stakes.'),
      P('CLIMAX', 'Key Moment', 'The most powerful truth or event in the film.'),
      P('ENDING', 'Conclusion', 'What it all means, and the final image.'),
      P('NARRATION', 'Voice-over Narration', 'The full narration or voice-over, as it will be heard.')],
  },
  {
    name: 'Anthology', icon: 'collections_bookmark', blurb: 'Several stories joined by one thread.',
    runtime: { label: 'Runtime (min)', placeholder: '140' },
    fields: [
      { key: 'stories', label: 'Number of stories', kind: 'number', placeholder: '4' },
      { key: 'thread', label: 'Connecting thread', kind: 'text', placeholder: 'Love, one city, a single night…', wide: true },
      { key: 'interval', label: 'Has an interval', kind: 'toggle', on: false },
    ],
    parts: d => [
      P('INTRODUCTION', 'Framing Story', 'The story or idea that holds all the others together.'),
      P('BEGINNING', 'Story One', 'The first story: its people, conflict and ending.'),
      P('FIRST_HALF', 'Story Two', 'The second story.'),
      ...(on(d, 'interval', false) ? [P('INTERVAL')] : []),
      P('SECOND_HALF', 'Story Three', 'The third story (add more in the narration).'),
      P('CLIMAX', 'Final Story', 'The last story, where the thread pays off.'),
      P('ENDING', 'Closing Frame', 'How the frame closes and what links every story.'),
      NARRATION],
  },
  {
    name: 'Music Video', icon: 'music_video', blurb: 'Visual story set to a song.',
    runtime: { label: 'Song length (min)', placeholder: '4' },
    fields: [
      { key: 'song', label: 'Song', kind: 'text', placeholder: 'Song title' },
      { key: 'artist', label: 'Artist', kind: 'text', placeholder: 'Singer or band' },
      { key: 'composer', label: 'Music by', kind: 'text', placeholder: 'Composer', wide: true },
    ],
    parts: () => [
      P('NARRATION', 'Visual Concept', 'The idea, the look and the story the video tells.'),
      P('INTRODUCTION', 'Intro', 'The opening shots before the vocals begin.'),
      P('BEGINNING', 'Verse One', 'What we see during the first verse.'),
      P('FIRST_HALF', 'Chorus', 'The chorus visuals: the hook of the video.'),
      P('SECOND_HALF', 'Verse Two & Bridge', 'How the story moves on, and the bridge.'),
      P('CLIMAX', 'Final Chorus', 'The biggest, most energetic moment.'),
      P('ENDING', 'Outro', 'The last image as the music fades.')],
  },
  {
    name: 'Other', icon: 'category', blurb: 'Any other kind of project.',
    runtime: { label: 'Runtime (min)', placeholder: '60' },
    fields: [],
    parts: () => [P('INTRODUCTION'), P('BEGINNING'), P('FIRST_HALF', 'Middle', 'Rising action, complications and the turning point.'), P('CLIMAX'), P('ENDING'), NARRATION],
  },
];

function seriesParts(): StoryPart[] {
  return [
    P('INTRODUCTION', 'Series Premise', 'The world, the people and the question the whole series explores.'),
    P('BEGINNING', 'Pilot Episode', 'How the first episode opens the world and hooks the audience.'),
    P('FIRST_HALF', 'Season Arc', 'Where the season goes: the big conflict across episodes.'),
    P('INTERVAL', 'Mid-season Turn', 'The twist halfway through the season that changes everything.'),
    P('SECOND_HALF', 'Episode Breakdown', 'One or two lines for each episode, in order.'),
    P('CLIMAX', 'Season Finale', 'The finale and its biggest moment.'),
    P('ENDING', 'Cliffhanger & Next Season', 'How the season ends and what it sets up.'),
    P('NARRATION', 'Complete Series Narration', 'The full pitch, as you would narrate it to a platform or producer.'),
  ];
}

function on(d: FormatDetails, key: string, dflt: boolean): boolean { const v = d[key]; return typeof v === 'boolean' ? v : dflt; }

export const FORMAT_NAMES = FILM_FORMATS.map(f => f.name);
export const DEFAULT_FORMAT = 'Feature Film';

/** The format of a movie ('' means Feature Film, as the app has always shown it; a typed name that isn't listed is treated as Other). */
export function formatOf(name: string | null | undefined): FilmFormat {
  const n = (name ?? '').trim() || DEFAULT_FORMAT;
  return FILM_FORMATS.find(f => f.name.toLowerCase() === n.toLowerCase()) ?? FILM_FORMATS[FILM_FORMATS.length - 1];
}
export function formatName(name: string | null | undefined): string { return (name ?? '').trim() || DEFAULT_FORMAT; }

export function parseDetails(json: string | null | undefined): FormatDetails {
  if (!json || !json.trim()) return {};
  try { const o = JSON.parse(json); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}
export function encodeDetails(d: FormatDetails): string {
  const clean: FormatDetails = {};
  for (const [k, v] of Object.entries(d)) if (typeof v === 'boolean' || (typeof v === 'string' && v.trim())) clean[k] = v;
  return Object.keys(clean).length ? JSON.stringify(clean) : '';
}
export function detailValue(d: FormatDetails, f: FormatField): string | boolean {
  const v = d[f.key];
  if (f.kind === 'toggle') return typeof v === 'boolean' ? v : !!f.on;
  return typeof v === 'string' ? v : '';
}
/** The fields of this format that show right now (a field tied to a toggle shows only when it is on). */
export function visibleFields(f: FilmFormat, d: FormatDetails): FormatField[] {
  return f.fields.filter(x => !x.when || detailValue(d, f.fields.find(t => t.key === x.when)!) === true);
}

/** The story parts of a movie: its format's structure, then any part with writing that the format doesn't use. */
export function storyParts(movie: Pick<Movie, 'format' | 'formatDetails'> | null | undefined, written?: (s: StorySection) => boolean): (StoryPart & { extra?: boolean })[] {
  const f = formatOf(movie?.format);
  const parts = f.parts(parseDetails(movie?.formatDetails));
  if (!written) return parts;
  const used = new Set(parts.map(p => p.key));
  const extra = (Object.keys(StorySectionInfo) as StorySection[])
    .filter(s => s !== 'ONE_LINE' && s !== 'IDEA' && s !== 'CONCEPT' && !used.has(s) && written(s))
    .map(s => ({ ...P(s), extra: true }));
  return [...parts, ...extra];
}
export function partLabel(movie: Pick<Movie, 'format' | 'formatDetails'> | null | undefined, s: StorySection): string {
  return storyParts(movie).find(p => p.key === s)?.label ?? StorySectionInfo[s]?.[0] ?? s;
}

/** Story parts with writing that a format change would hide (they stay saved). */
export function partsHiddenBy(movie: Pick<Movie, 'format' | 'formatDetails'>, next: Partial<Pick<Movie, 'format' | 'formatDetails'>>, written: (s: StorySection) => boolean): StoryPart[] {
  const now = storyParts(movie);
  const after = new Set(storyParts({ ...movie, ...next }).map(p => p.key));
  return now.filter(p => !after.has(p.key) && written(p.key));
}

/** Readable summary of the details for exports ("Seasons: 2 · Episodes per season: 8"). */
export function detailsSummary(movie: Pick<Movie, 'format' | 'formatDetails' | 'runtimeMinutes'>): [string, string][] {
  const f = formatOf(movie.format); const d = parseDetails(movie.formatDetails);
  const out: [string, string][] = [];
  if (f.runtime && movie.runtimeMinutes != null) out.push([f.runtime.label.replace(' (min)', ''), `${movie.runtimeMinutes} minutes`]);
  for (const x of visibleFields(f, d)) {
    const v = detailValue(d, x);
    if (x.kind === 'toggle') out.push([x.label.replace(/^Has an? /, '').replace(/^\w/, c => c.toUpperCase()), v ? 'Yes' : 'No']);
    else if (typeof v === 'string' && v.trim()) out.push([x.label.replace(' (min)', ''), x.label.includes('(min)') ? `${v} minutes` : v]);
  }
  return out;
}
