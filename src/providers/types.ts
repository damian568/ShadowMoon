/**
 * The contract every content source ("provider") implements.
 * The UI only ever talks to providers through `src/providers/index.ts`,
 * so adding a source never requires touching screens.
 */

export type MangaType = 'manga' | 'manhwa' | 'manhua' | 'novel' | 'anime' | 'other';
/**
 * What a source offers. Manga sources give chapters made of images; novel sources give chapters made of text.
 * Anime sources give episodes, which are watched on the official streaming sites (the app tracks them).
 * The app keeps one library (and one set of sources) per kind, chosen in Settings.
 */
export type ContentKind = 'manga' | 'novel' | 'anime';
export type ContentRating = 'safe' | 'suggestive' | 'erotica' | 'pornographic';
export type SortOrder = 'relevance' | 'followedCount' | 'latestUploadedChapter' | 'rating' | 'createdAt';

export interface Manga {
  /** Provider-local id when returned by a provider; app-wide id after passing through the registry. */
  id: string;
  title: string;
  altTitle?: string;
  description: string;
  coverUrl: string;
  coverUrlLarge: string;
  type: MangaType;
  originalLanguage: string;
  pubStatus: string;
  year: number | null;
  contentRating: ContentRating;
  tags: string[];
  authors: string[];
  lastChapter: string | null;
  /** Any value that changes whenever a new chapter is uploaded (cheap change detection). */
  latestUploadedChapter: string | null;
  availableLanguages: string[];
  chapterNumbersResetOnNewVolume: boolean;
}

export interface Chapter {
  /** Provider-local chapter id (passed back to `getChapterPages`). */
  id: string;
  /** Stable identifier used for read-progress tracking (independent of the uploader). */
  key: string;
  chapter: string | null;
  volume: string | null;
  title: string | null;
  pages: number;
  /** Set when the chapter can only be read on an external (official) site. */
  externalUrl: string | null;
  readableAt: string;
  group: string | null;
}

export interface MangaStats {
  rating: number | null;
  follows: number | null;
}

export interface SearchOptions {
  title?: string;
  type?: MangaType | 'all';
  order?: SortOrder;
  limit?: number;
  offset?: number;
  language: string;
  ratings: ContentRating[];
  /** Extra filters (anime: genres, format, airing status, year). A source ignores the ones it does not know. */
  filters?: TitleFilters;
}

export interface TitleFilters {
  /** Every one of these genres. */
  genres?: string[];
  /** For anime: TV, MOVIE, OVA, ONA, SPECIAL, TV_SHORT. */
  format?: string;
  /** For anime: RELEASING, FINISHED, NOT_YET_RELEASED. */
  status?: string;
  /** The year it started. */
  year?: number;
}

/** How many filters are chosen (for a "Filters (3)" label). */
export const countFilters = (f: TitleFilters | undefined): number =>
  (f?.genres?.length ?? 0) + (f?.format ? 1 : 0) + (f?.status ? 1 : 0) + (f?.year ? 1 : 0);

export interface Page<T> {
  items: T[];
  total: number;
  offset: number;
  limit: number;
}

export interface Language {
  code: string;
  label: string;
}

export interface Provider {
  /** Short, stable, lowercase id, e.g. "mangadex". Used as the id prefix for non-default providers. */
  id: string;
  name: string;
  description: string;
  /** The website's own icon (favicon). Optional: the UI falls back to a letter badge. */
  iconUrl?: string;
  /** Chapter languages this source offers. */
  languages: Language[];
  /** Which type filters the source can apply (the UI hides the others). */
  types: MangaType[];
  /** Which sort orders the source supports (the UI hides the others). */
  sorts: SortOrder[];
  /** What this source serves. Default: 'manga' (image chapters). 'novel' sources must implement `getChapterText`. */
  kind?: ContentKind;
  /** An 18+ source: hidden everywhere (lists, search, Discover) unless "Show mature titles" is on. */
  adult?: boolean;
  /**
   * Each page is a very large file (several MB). The reader then downloads fewer pages at the same time, nearest
   * first, and looks further ahead (see src/utils/prefetch.ts), so the page being read is not slowed down by the rest.
   */
  largeImages?: boolean;
  /** The source is not tied to a chapter language (anime: episodes are watched on official sites in any language). */
  anyLanguage?: boolean;

  search(opts: SearchOptions): Promise<Page<Manga>>;
  getManga(id: string): Promise<Manga>;
  /** Optional batch lookup used by the update checker; falls back to `getManga` per title. */
  getMangaByIds?(ids: string[]): Promise<Manga[]>;
  /** All chapters in one language, de-duplicated and sorted ascending. */
  getChapters(manga: Manga, language: string): Promise<Chapter[]>;
  /** Image URLs for one chapter, in reading order. */
  getChapterPages(chapterId: string, dataSaver: boolean): Promise<string[]>;
  /** Novel sources only: the paragraphs of one chapter, in reading order (plain text, no images). */
  getChapterText?(chapterId: string): Promise<string[]>;
  getStats?(id: string): Promise<MangaStats>;
}

// ---------------------------------------------------------------------------
// Small helpers shared by providers and screens
// ---------------------------------------------------------------------------

export const kindOfProvider = (p: Pick<Provider, 'kind'>): ContentKind => p.kind ?? 'manga';

/** Whether a source can be used with the chosen chapter language. */
export const offersLanguage = (p: Pick<Provider, 'languages' | 'anyLanguage'>, code: string): boolean =>
  !!p.anyLanguage || p.languages.some((l) => l.code === code);

/** The anime source (AniList). Its titles are tracked by episode (see src/providers/anilistAnime.ts). */
export const ANIME_SOURCE_ID = 'anilist';
/** True for an app-wide id of an anime title. Plain text check, so the store can use it without loading the sources. */
export const isAnimeId = (id: string): boolean => id.startsWith(`${ANIME_SOURCE_ID}:`);

/** "Ch. 12" for a chapter, "Ep. 12" for an episode. */
export const shortProgressLabel = (c: Pick<Chapter, 'chapter'>, anime: boolean): string =>
  c.chapter ? `${anime ? 'Ep.' : 'Ch.'} ${c.chapter}` : 'Oneshot';

/** A chapter can be read in-app only if it has real pages and is not an external link. */
export const isReadable = (c: Pick<Chapter, 'externalUrl' | 'pages'>) => !c.externalUrl && c.pages > 0;

export function chapterLabel(c: Pick<Chapter, 'chapter' | 'volume' | 'title'>, withTitle = false): string {
  const base = c.chapter ? `Chapter ${c.chapter}` : c.title || 'Oneshot';
  if (withTitle && c.chapter && c.title) return `${base} · ${c.title}`;
  return base;
}

export function shortChapterLabel(c: Pick<Chapter, 'chapter' | 'title'>): string {
  return c.chapter ? `Ch. ${c.chapter}` : 'Oneshot';
}
