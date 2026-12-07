/**
 * Telling whether a title found on another source is the same series. Websites spell the same title a little
 * differently ("Wireless Onahole" / "Wireless Onahole (Uncensored)" / "Wireless-Onahole!"), so titles are compared
 * after removing case, accents, punctuation and tags such as "(Uncensored)".
 */

/** Words in brackets that sites add to a title but that are not part of the name. */
const TAG = /[([{【「](?:[^)\]}】」]*?)[)\]}】」]/g;

export function normalizeTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // accents
    .replace(TAG, ' ')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFC'); // put letters such as Korean syllables back together after the accent step took them apart
}

/** `shorter` appears inside `longer` as whole words. */
function containsWords(longer: string, shorter: string): boolean {
  return ` ${longer} `.includes(` ${shorter} `);
}

/**
 * Whether two names are the same series: equal once tidied, or one is the other with a few extra words
 * ("Title" / "Title Season 2" is NOT accepted: the extra part must be small compared to the name).
 */
export function isSameName(a: string, b: string): boolean {
  const x = normalizeTitle(a);
  const y = normalizeTitle(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 8 && containsWords(long, short) && short.length / long.length >= 0.7;
}

/** Whether any name of one title (its title and other names) matches any name of the other. */
export function isSameTitle(names: readonly (string | undefined | null)[], candidateNames: readonly (string | undefined | null)[]): boolean {
  const mine = names.filter((n): n is string => !!n);
  const theirs = candidateNames.filter((n): n is string => !!n);
  return mine.some((a) => theirs.some((b) => isSameName(a, b)));
}

/** True when a name matches exactly once tidied (used to put the surest match first). */
export function isExactName(a: string, b: string): boolean {
  const x = normalizeTitle(a);
  return x !== '' && x === normalizeTitle(b);
}
