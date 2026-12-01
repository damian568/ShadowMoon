import { nicknameFor } from './auth';

/**
 * The accounts that have signed in on this phone. Only the email and nickname are kept (never a password), so
 * switching asks for the password again. Plain logic, no React or storage, so it can be tested.
 */
export interface SavedAccount {
  uid: string;
  email: string;
  displayName: string | null;
  /** When this account was last signed in or changed, in milliseconds. Newest first in the list. */
  lastUsedAt: number;
}

export const MAX_SAVED_ACCOUNTS = 6;

/** Add an account, or refresh it if it is already there (matched by uid). The most recent account comes first. */
export function upsertAccount(
  list: readonly SavedAccount[],
  account: { uid: string; email: string | null; displayName: string | null },
  now: number,
): SavedAccount[] {
  if (!account.uid || !account.email) return [...list]; // an account without an email cannot be signed back in
  const next: SavedAccount = { uid: account.uid, email: account.email, displayName: account.displayName, lastUsedAt: now };
  return [next, ...list.filter((a) => a.uid !== account.uid)].slice(0, MAX_SAVED_ACCOUNTS);
}

export const removeAccount = (list: readonly SavedAccount[], uid: string): SavedAccount[] => list.filter((a) => a.uid !== uid);

/** Every saved account except the one that is signed in. */
export const otherAccounts = (list: readonly SavedAccount[], currentUid: string | null | undefined): SavedAccount[] =>
  list.filter((a) => a.uid !== currentUid);

/** The Switch account button only shows when more than one account is saved on this phone. */
export const canSwitch = (list: readonly SavedAccount[]): boolean => new Set(list.map((a) => a.uid)).size > 1;

export const accountLabel = (a: Pick<SavedAccount, 'email' | 'displayName'>): string => nicknameFor(a);

/** Read the saved list back from storage. Anything that is not a valid account is dropped, so a bad value cannot break the app. */
export function parseSavedAccounts(raw: string | null | undefined): SavedAccount[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: SavedAccount[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    if (typeof a.uid !== 'string' || !a.uid || typeof a.email !== 'string' || !a.email || seen.has(a.uid)) continue;
    seen.add(a.uid);
    out.push({
      uid: a.uid,
      email: a.email,
      displayName: typeof a.displayName === 'string' && a.displayName ? a.displayName : null,
      lastUsedAt: typeof a.lastUsedAt === 'number' && Number.isFinite(a.lastUsedAt) ? a.lastUsedAt : 0,
    });
  }
  return out.sort((x, y) => y.lastUsedAt - x.lastUsedAt).slice(0, MAX_SAVED_ACCOUNTS);
}
