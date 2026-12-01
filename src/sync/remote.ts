/**
 * The Firestore side of sync. Every profile of an account has its own area (see src/utils/profiles.ts for the paths):
 * the first profile keeps users/{uid}/library and users/{uid}/prefs/..., the others live under users/{uid}/profiles/{id}/.
 */
import { collection, doc, getDoc, getDocs, runTransaction, setDoc, writeBatch } from 'firebase/firestore';

import { getFirebaseDb } from '../firebase/client';
import type { Scheme } from '../theme';
import { parseProfiles, profileBase, type Profile } from '../utils/profiles';
import { chunk, docIdFor, parseSynced, type PendingUpload, type SyncedEntry } from './merge';
import { sanitizeRemoteSettings, type RemoteSettings, type SettingsTimes, type SyncedValues } from './settingsSync';

/** Firestore allows 500 writes per batch; stay well under. */
const BATCH_SIZE = 400;

function db() {
  const database = getFirebaseDb();
  if (!database) throw new Error('Cloud sync is not set up.');
  return database;
}

const libraryCollection = (uid: string, profileId: string) => {
  const [root, ...rest] = [...profileBase(uid, profileId), 'library'];
  return collection(db(), root, ...rest);
};

const prefsDoc = (uid: string, profileId: string, name: 'appearance' | 'settings') => {
  const [root, ...rest] = [...profileBase(uid, profileId), 'prefs', name];
  return doc(db(), root, ...rest);
};

/** Download one profile's whole library (one document per title). */
export async function fetchRemoteLibrary(uid: string, profileId: string): Promise<Record<string, SyncedEntry>> {
  const snapshot = await getDocs(libraryCollection(uid, profileId));
  const out: Record<string, SyncedEntry> = {};
  snapshot.forEach((document) => {
    const entry = parseSynced(document.data());
    if (entry) out[entry.id] = entry;
  });
  return out;
}

/** The profile's saved Dark/Light choice, or null when there is none yet. */
export async function fetchRemoteAppearance(uid: string, profileId: string): Promise<{ appearance: Scheme; at: number } | null> {
  const snapshot = await getDoc(prefsDoc(uid, profileId, 'appearance'));
  const data = snapshot.data();
  if (!data || (data.appearance !== 'dark' && data.appearance !== 'light') || typeof data.at !== 'number') return null;
  return { appearance: data.appearance, at: data.at };
}

export async function uploadAppearance(uid: string, profileId: string, appearance: Scheme, at: number): Promise<void> {
  await setDoc(prefsDoc(uid, profileId, 'appearance'), { appearance, at });
}

/** The profile's saved settings, or null when there are none yet or they are unreadable. */
export async function fetchRemoteSettings(uid: string, profileId: string): Promise<RemoteSettings | null> {
  const snapshot = await getDoc(prefsDoc(uid, profileId, 'settings'));
  return sanitizeRemoteSettings(snapshot.data());
}

/**
 * Save changed settings. `merge` keeps the settings that are not part of this upload, so two phones that changed
 * different settings do not wipe each other out.
 */
export async function uploadSettings(uid: string, profileId: string, values: Partial<SyncedValues>, at: SettingsTimes): Promise<void> {
  await setDoc(prefsDoc(uid, profileId, 'settings'), { values, at }, { merge: true });
}

/** Write titles to the cloud, replacing their documents. */
export async function uploadEntries(uid: string, profileId: string, items: PendingUpload[]): Promise<void> {
  const database = db();
  const [root, ...rest] = [...profileBase(uid, profileId), 'library'];
  for (const part of chunk(items, BATCH_SIZE)) {
    const batch = writeBatch(database);
    for (const item of part) {
      batch.set(doc(database, root, ...rest, docIdFor(item.id)), { ...item.data });
    }
    await batch.commit();
  }
}

// ---------------------------------------------------------------------------
// The list of profiles (users/{uid}/prefs/profiles)
// ---------------------------------------------------------------------------

const profilesDoc = (uid: string) => doc(db(), 'users', uid, 'prefs', 'profiles');

/** The account's profiles. An account that has never made another profile has just the first one. */
export async function fetchRemoteProfiles(uid: string, accountName: string): Promise<Profile[]> {
  const snapshot = await getDoc(profilesDoc(uid));
  return parseProfiles(snapshot.data(), accountName);
}

/**
 * Change the list of profiles safely: read the newest list, apply the change to it (the change may throw), write it.
 * A transaction, so two phones adding a profile at the same moment cannot go over the limit or repeat a name.
 */
export async function changeRemoteProfiles(uid: string, accountName: string, change: (list: Profile[]) => Profile[]): Promise<Profile[]> {
  return runTransaction(db(), async (transaction) => {
    const snapshot = await transaction.get(profilesDoc(uid));
    const next = change(parseProfiles(snapshot.data(), accountName));
    transaction.set(profilesDoc(uid), { list: next });
    return next;
  });
}

/** Delete everything a profile saved in the cloud (its library and its settings). Never used for the first profile. */
export async function deleteRemoteProfileData(uid: string, profileId: string): Promise<void> {
  const database = db();
  const library = await getDocs(libraryCollection(uid, profileId));
  const refs = library.docs.map((d) => d.ref);
  refs.push(prefsDoc(uid, profileId, 'appearance'), prefsDoc(uid, profileId, 'settings'));
  for (const part of chunk(refs, BATCH_SIZE)) {
    const batch = writeBatch(database);
    for (const ref of part) batch.delete(ref);
    await batch.commit();
  }
}
