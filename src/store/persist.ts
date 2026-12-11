/**
 * How the library is saved on the phone and read back (pure logic; src/store/library.tsx does the storage calls).
 *
 *  - Chapters read are kept twice in memory (a list and a log with times). Only the log is saved, and the list is rebuilt
 *    when the library loads, which makes the saved text much smaller (Android can fail to read a stored value of a few
 *    MB, and every save writes the whole thing).
 *  - A saved text that cannot be understood is never silently replaced by an empty library: the damaged text is kept
 *    under another key first.
 */
import { readKeys, readLogOf } from '../sync/merge';
import type { LibraryEntry, State } from './reducer';

/** What is written to storage: the state without `hydrated`, and without the list of chapters read (the log has them). */
export function serializeState(state: State): string {
  const { hydrated: _hydrated, ...data } = state;
  const entries: Record<string, unknown> = {};
  for (const [id, entry] of Object.entries(data.entries)) {
    if (entry.readLog) {
      const { readChapters: _list, ...rest } = entry;
      entries[id] = rest;
    } else {
      entries[id] = entry; // an old entry with no log yet keeps its list
    }
  }
  return JSON.stringify({ ...data, entries });
}

/** An entry as it comes from storage: the list of chapters read is rebuilt from the log (and from an old entry's list). */
export function reviveEntry(raw: LibraryEntry): LibraryEntry {
  const readLog = readLogOf({ readChapters: raw.readChapters ?? [], readLog: raw.readLog, lastReadAt: raw.lastReadAt, addedAt: raw.addedAt });
  return { ...raw, readLog, readChapters: readKeys(readLog) };
}

export type StoredResult =
  | { ok: true; payload: Partial<State> }
  | { ok: false; reason: 'damaged' };

/** Read what was saved. Empty storage is fine (a new install); text that cannot be read is reported as damaged. */
export function parseStored(raw: string | null): StoredResult {
  if (!raw) return { ok: true, payload: {} };
  try {
    const value = JSON.parse(raw) as Partial<State> | null;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, reason: 'damaged' };
    const entries: Record<string, LibraryEntry> = {};
    for (const [id, entry] of Object.entries(value.entries ?? {})) {
      if (entry && typeof entry === 'object') entries[id] = reviveEntry(entry);
    }
    return { ok: true, payload: { ...value, entries } };
  } catch {
    return { ok: false, reason: 'damaged' };
  }
}
