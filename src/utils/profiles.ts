/**
 * Profiles: one account can hold up to 10 profiles, and every profile is its own reader (its own library, reading
 * progress, settings and Dark/Light choice). Pure rules, no React and no Firebase, so they can be tested.
 *
 * Where a profile's data lives in the cloud (all under the account's own area, covered by the existing rules):
 *  - the first profile ("main") keeps the paths the app always used: users/{uid}/library, users/{uid}/prefs/...
 *    so an account that existed before profiles keeps everything it had;
 *  - every other profile uses users/{uid}/profiles/{profileId}/library and .../prefs/...
 *  - the list of profiles itself is users/{uid}/prefs/profiles.
 */
import type Ionicons from '@expo/vector-icons/Ionicons';

export const MAX_PROFILES = 10;
export const PROFILE_NAME_MIN = 1;
export const PROFILE_NAME_MAX = 20;
/** The first profile of every account. It cannot be deleted. */
export const MAIN_PROFILE_ID = 'main';

export interface Profile {
  id: string;
  name: string;
  createdAt: number;
  /** The picture of the profile: an icon on a colour. Without one, the profile shows its first letter. */
  avatar?: Avatar;
  /** A photo (from the gallery or the camera) as a small JPEG data address. When there is one, it is shown instead of the icon. */
  photo?: string;
}

/**
 * A photo is stored inside the account's list of profiles (a Firestore document is limited to 1 MB for all 10
 * profiles), so it is shrunk to a small JPEG first and must stay under this many characters.
 */
export const PHOTO_PREFIX = 'data:image/jpeg;base64,';
export const MAX_PHOTO_CHARS = 45_000;

/** The photo if it looks like one of ours (a small JPEG data address), otherwise undefined. */
export function parsePhoto(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > MAX_PHOTO_CHARS || !raw.startsWith(PHOTO_PREFIX)) return undefined;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(raw.slice(PHOTO_PREFIX.length)) && raw.length > PHOTO_PREFIX.length ? raw : undefined;
}

/** A picked image's base64 text as a photo, or undefined when it is empty or too big to keep. */
export const photoFromBase64 = (base64: string | undefined | null): string | undefined => parsePhoto(`${PHOTO_PREFIX}${base64 ?? ''}`);

/** Give a profile this photo, or take it away (null; its icon picture or first letter shows again). */
export function setProfilePhoto(list: readonly Profile[], id: string, photo: string | null): Profile[] {
  if (!list.some((p) => p.id === id)) throw new ProfileError('This profile no longer exists.');
  const valid = photo === null ? null : parsePhoto(photo);
  if (photo !== null && !valid) throw new ProfileError('This photo is too big. Try another one.');
  return list.map((p) => {
    if (p.id !== id) return p;
    const { photo: _old, ...rest } = p;
    return valid ? { ...rest, photo: valid } : rest;
  });
}

/** Icons to choose from (Ionicons names; the type check makes sure each one exists). */
export const AVATAR_ICONS = [
  'moon', 'planet', 'star', 'flame', 'skull', 'paw', 'rocket', 'heart', 'flash', 'leaf',
  'flower', 'happy', 'game-controller', 'headset', 'musical-notes', 'diamond', 'trophy', 'sparkles', 'sunny', 'snow',
  'water', 'glasses', 'book', 'bug', 'fish', 'cafe', 'pizza', 'ice-cream', 'shield', 'eye',
] as const satisfies readonly (keyof typeof Ionicons.glyphMap)[];

/** Colours to choose from, and the ones profiles get by default (see avatarColor). */
export const AVATAR_COLORS = ['#7c5cff', '#2bb3a3', '#e0773a', '#d4527f', '#4f8fe0', '#8aa61f', '#b45be0', '#c9a227', '#3fa66a', '#e05c5c'] as const;

export interface Avatar {
  icon: (typeof AVATAR_ICONS)[number];
  color: (typeof AVATAR_COLORS)[number];
}

/** A valid avatar from saved data, or undefined (anything unknown is dropped, so a bad value can never break the screen). */
export function parseAvatar(raw: unknown): Avatar | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { icon, color } = raw as Record<string, unknown>;
  const okIcon = AVATAR_ICONS.find((i) => i === icon);
  const okColor = AVATAR_COLORS.find((c) => c === color);
  return okIcon && okColor ? { icon: okIcon, color: okColor } : undefined;
}

/** Give a profile this avatar, or take it away (null) so it shows its first letter again. */
export function setProfileAvatar(list: readonly Profile[], id: string, avatar: Avatar | null): Profile[] {
  if (!list.some((p) => p.id === id)) throw new ProfileError('This profile no longer exists.');
  const valid = avatar === null ? null : parseAvatar(avatar);
  if (avatar !== null && !valid) throw new ProfileError('Choose an icon and a colour.');
  return list.map((p) => {
    if (p.id !== id) return p;
    // An icon picture replaces a photo: a profile has one picture.
    const { avatar: _old, photo: _photo, ...rest } = p;
    return valid ? { ...rest, avatar: valid } : rest;
  });
}

export const normalizeProfileName = (name: string): string => name.trim().replace(/\s+/g, ' ');

const sameName = (a: string, b: string) => normalizeProfileName(a).toLocaleLowerCase() === normalizeProfileName(b).toLocaleLowerCase();

/** What is wrong with this name, or undefined when it is fine. Every profile of an account has a different name. */
export function validateProfileName(name: string, existing: readonly Profile[], exceptId?: string): string | undefined {
  const v = normalizeProfileName(name);
  const length = [...v].length; // characters, not UTF-16 units
  if (length < PROFILE_NAME_MIN) return 'Give the profile a name.';
  if (length > PROFILE_NAME_MAX) return `Use at most ${PROFILE_NAME_MAX} characters.`;
  if (/[\u0000-\u001F\u007F]/.test(v)) return 'Remove the special characters.';
  if (existing.some((p) => p.id !== exceptId && sameName(p.name, v))) return 'You already have a profile with this name.';
  return undefined;
}

export const canAddProfile = (list: readonly Profile[]): boolean => list.length < MAX_PROFILES;

/** A new, hard-to-clash id. Safe inside a Firestore path (letters and digits only). */
export function newProfileId(now: number = Date.now(), random: () => number = Math.random): string {
  return `p${now.toString(36)}${Math.floor(random() * 36 ** 4).toString(36).padStart(4, '0')}`;
}

export class ProfileError extends Error {}

/** The list with one more profile. Throws a ProfileError (friendly text) when it is full or the name is not allowed. */
export function addProfile(list: readonly Profile[], name: string, id: string, now: number, avatar?: Avatar | null): Profile[] {
  if (!canAddProfile(list)) throw new ProfileError(`An account can have up to ${MAX_PROFILES} profiles.`);
  const problem = validateProfileName(name, list);
  if (problem) throw new ProfileError(problem);
  const picture = parseAvatar(avatar);
  return [...list, { id, name: normalizeProfileName(name), createdAt: now, ...(picture ? { avatar: picture } : {}) }];
}

export function renameProfile(list: readonly Profile[], id: string, name: string): Profile[] {
  if (!list.some((p) => p.id === id)) throw new ProfileError('This profile no longer exists.');
  const problem = validateProfileName(name, list, id);
  if (problem) throw new ProfileError(problem);
  return list.map((p) => (p.id === id ? { ...p, name: normalizeProfileName(name) } : p));
}

export function removeProfile(list: readonly Profile[], id: string): Profile[] {
  if (id === MAIN_PROFILE_ID) throw new ProfileError('The first profile cannot be deleted.');
  if (!list.some((p) => p.id === id)) throw new ProfileError('This profile no longer exists.');
  return list.filter((p) => p.id !== id);
}

/** The list to use when the account has none saved yet: just the first profile, named like the account. */
export const defaultProfiles = (accountName: string, now = 0): Profile[] => [
  { id: MAIN_PROFILE_ID, name: normalizeProfileName(accountName).slice(0, PROFILE_NAME_MAX) || 'Me', createdAt: now },
];

/** Read the saved list, dropping anything malformed. The first profile is always present and first; at most 10 are kept. */
export function parseProfiles(raw: unknown, accountName: string): Profile[] {
  const items = Array.isArray((raw as { list?: unknown } | null)?.list) ? ((raw as { list: unknown[] }).list) : [];
  const out: Profile[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const { id, name, createdAt, avatar, photo } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || seen.has(id)) continue;
    if (typeof name !== 'string' || !normalizeProfileName(name)) continue;
    seen.add(id);
    const picture = parseAvatar(avatar);
    const image = parsePhoto(photo);
    out.push({
      id,
      name: normalizeProfileName(name).slice(0, PROFILE_NAME_MAX),
      createdAt: typeof createdAt === 'number' ? createdAt : 0,
      ...(picture ? { avatar: picture } : {}),
      ...(image ? { photo: image } : {}),
    });
  }
  if (!seen.has(MAIN_PROFILE_ID)) out.unshift(...defaultProfiles(accountName));
  else out.sort((a, b) => (a.id === MAIN_PROFILE_ID ? -1 : b.id === MAIN_PROFILE_ID ? 1 : 0));
  return out.slice(0, MAX_PROFILES);
}

/** The profile to use: the remembered one if it still exists, otherwise the first profile. */
export const pickActiveProfile = (list: readonly Profile[], remembered: string | null | undefined): string =>
  remembered && list.some((p) => p.id === remembered) ? remembered : MAIN_PROFILE_ID;

/**
 * Which stored library this phone currently holds: the account id for the first profile (so everything saved before
 * profiles existed still matches) and `uid#profileId` for the others. The store resets itself when this changes.
 */
export const spaceKey = (uid: string, profileId: string): string => (profileId === MAIN_PROFILE_ID ? uid : `${uid}#${profileId}`);

/** Firestore path of a profile's area: ['users', uid] for the first profile, ['users', uid, 'profiles', id] for the rest. */
export const profileBase = (uid: string, profileId: string): string[] =>
  profileId === MAIN_PROFILE_ID ? ['users', uid] : ['users', uid, 'profiles', profileId];

/** A steady colour for a profile's round picture, from its id, so every profile looks different. */
export function avatarColor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
