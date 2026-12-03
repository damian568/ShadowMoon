/**
 * Telling that a title has new chapters when the phone has no record of how many it had before.
 *
 * Normally the app compares the chapter count with the one it saved last time. A library that just arrived from the
 * account (after switching profile, or on a new phone) has no such count, so a title you had finished would show as
 * Done with the new chapter hidden at the end of its list. For a Done title there is a safe way to tell: you read
 * everything, so any chapter after the last one you read must have been added since.
 */

/** How many chapters of `chapterKeys` (oldest first) come after the last one that is read. 0 when none of them is read. */
export function chaptersAfterLastRead(chapterKeys: readonly string[], readKeys: readonly string[]): number {
  if (readKeys.length === 0) return 0;
  const read = new Set(readKeys);
  let last = -1;
  for (let i = 0; i < chapterKeys.length; i++) if (read.has(chapterKeys[i])) last = i;
  return last < 0 ? 0 : chapterKeys.length - 1 - last;
}
