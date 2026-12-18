/**
 * Finished an anime? Its story usually goes on in the manga (or manhwa) it is based on. When an anime is Completed,
 * ShadowMoon finds that comic on the manga sources and puts it in the Manga & Manhwa library's For later list.
 *
 * - The comic is the anime's source as AniList lists it (see `sourceMangaOf` in src/providers/anilistAnime.ts).
 * - A series already in the manga library (same name, any source, any list) is left exactly as it is.
 * - The source chosen in Settings is asked first, then the others (see `findMangaByNames`).
 * - Switched off with Settings → Watching → "Save the manga when I finish".
 */
import { contentRatings, isInLibrary, toLite, type LibraryEntry, type MangaLite, type ReadingStatus, type Settings } from '../store/library';
import { findMangaByNames, kindOfId, type SourceMatch } from '../providers';
import type { SourceManga } from '../providers/anilistAnime';
import { isSameTitle } from './sameTitle';

export type SaveSourceResult =
  | { status: 'already'; entry: LibraryEntry }
  | { status: 'saved'; match: SourceMatch }
  | { status: 'notFound' };

/** The series in the manga library with one of these names, if any. */
export function mangaInLibrary(entries: Record<string, LibraryEntry>, names: readonly string[]): LibraryEntry | undefined {
  return Object.values(entries).find((e) => isInLibrary(e) && kindOfId(e.id) === 'manga' && isSameTitle(names, [e.title]));
}

/** Find the comic an anime is based on and save it to For later (unless it is in the manga library already). */
export async function saveSourceManga(
  source: SourceManga,
  deps: {
    entries: Record<string, LibraryEntry>;
    settings: Settings;
    setStatus: (m: MangaLite, status: ReadingStatus | null) => void;
    find?: typeof findMangaByNames;
  },
): Promise<SaveSourceResult> {
  const have = mangaInLibrary(deps.entries, source.names);
  if (have) return { status: 'already', entry: have };
  const find = deps.find ?? findMangaByNames;
  const match = await find(source.names, {
    language: deps.settings.language,
    ratings: contentRatings(deps.settings),
    showMature: deps.settings.showMature,
    prefer: deps.settings.provider,
  });
  if (!match) return { status: 'notFound' };
  // It may have been saved under the name this source uses while we were looking.
  if (isInLibrary(deps.entries[match.manga.id])) return { status: 'already', entry: deps.entries[match.manga.id] };
  deps.setStatus(toLite(match.manga), 'later');
  return { status: 'saved', match };
}
