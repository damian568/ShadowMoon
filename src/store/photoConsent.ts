/**
 * Which profiles have agreed, on this phone, to use the camera and the photos for their picture.
 *
 * The phone's own permission belongs to the whole app and cannot be given per profile, so ShadowMoon keeps its own
 * answer for every profile: each profile is asked (with an explanation) the first time it uses the camera or the
 * photos, even when another profile already said yes. The answer is only about this phone, so it is not synced.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { AccessKind } from '../utils/permissions';

const KEY = 'shadowmoon:photo-consent:v1';

/** profile key (see spaceKey in src/utils/profiles.ts) -> what that profile agreed to */
type Consents = Record<string, Partial<Record<AccessKind, true>>>;

async function readAll(): Promise<Consents> {
  try {
    const value = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as unknown;
    if (!value || typeof value !== 'object') return {};
    const out: Consents = {};
    for (const [profile, kinds] of Object.entries(value as Record<string, unknown>)) {
      if (!kinds || typeof kinds !== 'object') continue;
      const k = kinds as Record<string, unknown>;
      out[profile] = { ...(k.camera === true ? { camera: true as const } : {}), ...(k.photos === true ? { photos: true as const } : {}) };
    }
    return out;
  } catch {
    return {};
  }
}

/** What this profile has agreed to so far. */
export async function readConsent(profileKey: string): Promise<{ camera: boolean; photos: boolean }> {
  const mine = (await readAll())[profileKey] ?? {};
  return { camera: mine.camera === true, photos: mine.photos === true };
}

/** Remember that this profile agreed to use the camera or the photos. */
export async function grantConsent(profileKey: string, kind: AccessKind): Promise<void> {
  try {
    const all = await readAll();
    all[profileKey] = { ...all[profileKey], [kind]: true };
    await AsyncStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Only a convenience: the profile is simply asked again next time.
  }
}

/** Forget every answer (signing out resets the phone). */
export async function clearConsents(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // nothing to do
  }
}
