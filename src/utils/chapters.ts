/**
 * The chapters to mark as read when one is ticked in the list: that chapter and every chapter shown below it.
 * `shown` is the list in the order it is displayed (newest first, so "below" means older, or the other way round).
 * Returns just the tapped chapter's key when it is not in the list.
 */
export function keysFromHere(shown: readonly { key: string }[], key: string): string[] {
  const i = shown.findIndex((c) => c.key === key);
  return i < 0 ? [key] : shown.slice(i).map((c) => c.key);
}

/**
 * Which chapter to mark read when the end of a chapter is reached. The screen that opened the reader already knows the
 * chapter's key and passes it along, so marking does not have to wait for the chapter list to load (or fail to load, or
 * not list this exact chapter id, for example when a site has several versions of one chapter). The list's own key is
 * the fallback for links that carry no key.
 */
export function chapterKeyToMark(passedKey: string | undefined, chapter: { key: string } | undefined): string | undefined {
  return passedKey ? passedKey : chapter?.key;
}
