/**
 * The profiles of the signed-in account (up to 10, see src/utils/profiles.ts) and which one this phone is using.
 *
 * - The list lives in the cloud (users/{uid}/prefs/profiles) and is cached on the phone so the app starts offline.
 * - Which profile is open is a choice of this phone only (another phone can use another profile of the same account).
 * - This provider only changes the choice. Swapping the library on the phone, with the safety of saving first, is
 *   done by useSwitchProfile (src/sync/useSwitchProfile.ts) and the sync service (src/sync/SyncProvider.tsx).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { clearConsents } from './photoConsent';
import { changeRemoteProfiles, deleteRemoteProfileData, fetchRemoteProfiles } from '../sync/remote';
import { nicknameFor } from '../utils/auth';
import {
  MAIN_PROFILE_ID,
  ProfileError,
  addProfile,
  canAddProfile,
  defaultProfiles,
  newProfileId,
  parseProfiles,
  pickActiveProfile,
  removeProfile,
  renameProfile,
  setProfileAvatar,
  setProfilePhoto,
  type Avatar,
  type Profile,
} from '../utils/profiles';
import { useAuth } from './auth';

const STORAGE_KEY = 'shadowmoon:profiles:v1';

/** What the phone remembers: which profile is open for each account, and the last known list of profiles. */
interface Saved {
  active: Record<string, string>;
  lists: Record<string, Profile[]>;
}
const EMPTY: Saved = { active: {}, lists: {} };

function parseSaved(raw: string | null): Saved {
  try {
    const value = JSON.parse(raw ?? 'null') as { active?: unknown; lists?: unknown } | null;
    const saved: Saved = { active: {}, lists: {} };
    if (value && typeof value.active === 'object' && value.active) {
      for (const [uid, id] of Object.entries(value.active)) if (typeof id === 'string') saved.active[uid] = id;
    }
    if (value && typeof value.lists === 'object' && value.lists) {
      for (const [uid, list] of Object.entries(value.lists)) saved.lists[uid] = parseProfiles({ list }, '');
    }
    return saved;
  } catch {
    return EMPTY;
  }
}

export interface ProfilesApi {
  /** False until it is known which profile to open (so nothing is synced into the wrong one). */
  ready: boolean;
  /** The account's profiles, the first profile first. Empty while signed out. */
  profiles: Profile[];
  activeId: string;
  active: Profile;
  canAdd: boolean;
  /** Choose the profile this phone uses. Use useSwitchProfile instead: it saves the open profile first. */
  select: (id: string) => void;
  /** Make a new profile (rejects with a friendly message when the name is taken or there are already 10). */
  add: (name: string, avatar?: Avatar | null) => Promise<Profile>;
  /** Choose the picture of a profile (null = back to the first letter). Replaces a photo. */
  setAvatar: (id: string, avatar: Avatar | null) => Promise<void>;
  /** Give a profile a photo (a small JPEG data address), or take it away (null). */
  setPhoto: (id: string, photo: string | null) => Promise<void>;
  rename: (id: string, name: string) => Promise<void>;
  /** Delete a profile and everything it saved. The first profile and the open one cannot be deleted. */
  remove: (id: string) => Promise<void>;
  /** Forget the phone's profile choices (signing out resets the phone). */
  forgetAll: () => void;
}

const Ctx = createContext<ProfilesApi | null>(null);

const friendly = (e: unknown): Error =>
  e instanceof ProfileError ? e : new Error('Could not save the profile. Check your connection and try again.');

export function ProfilesProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const uid = auth.status === 'signedIn' ? (auth.user?.uid ?? null) : null;
  const accountName = nicknameFor(auth.user);

  const savedRef = useRef<Saved>(EMPTY);
  const [saved, setSaved] = useState<Saved | null>(null); // null until read from the phone
  /** The list the cloud gave (or a fallback when it could not be reached and nothing is cached). */
  const [cloud, setCloud] = useState<{ uid: string; list: Profile[] } | null>(null);

  const update = useCallback((change: (s: Saved) => Saved) => {
    const next = change(savedRef.current);
    savedRef.current = next;
    setSaved(next);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .catch(() => null)
      .then((raw) => {
        savedRef.current = parseSaved(raw);
        setSaved(savedRef.current);
      });
  }, []);

  const commitList = useCallback(
    (forUid: string, list: Profile[]) => {
      setCloud({ uid: forUid, list });
      update((s) => ({ ...s, lists: { ...s.lists, [forUid]: list } }));
    },
    [update],
  );

  const accountNameRef = useRef(accountName);
  useEffect(() => {
    accountNameRef.current = accountName;
  });

  const refresh = useCallback(async () => {
    if (!uid) return;
    try {
      commitList(uid, await fetchRemoteProfiles(uid, accountNameRef.current));
    } catch {
      // Offline: keep using the cached list. With none cached, the first profile alone keeps the app usable.
      if (!savedRef.current.lists[uid]) setCloud((prev) => (prev?.uid === uid ? prev : { uid, list: defaultProfiles(accountNameRef.current) }));
    }
  }, [uid, commitList]);

  const loaded = saved !== null;
  useEffect(() => {
    if (!uid || !loaded) return;
    void refresh();
  }, [uid, loaded, refresh]);

  // Another phone may have added or deleted a profile: look again when coming back to the app.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  const cached = uid && saved ? saved.lists[uid] : undefined;
  const list: Profile[] | null = uid ? (cloud?.uid === uid ? cloud.list : (cached ?? null)) : null;
  const activeId = uid && list ? pickActiveProfile(list, saved?.active[uid]) : MAIN_PROFILE_ID;

  const api = useMemo<ProfilesApi>(() => {
    const profiles = list ?? [];
    const active = profiles.find((p) => p.id === activeId) ?? { id: MAIN_PROFILE_ID, name: accountName, createdAt: 0 };

    const requireUid = (): string => {
      if (!uid) throw new Error('Sign in to use profiles.');
      return uid;
    };

    return {
      ready: !uid || (loaded && list !== null),
      profiles,
      activeId,
      active,
      canAdd: !!uid && canAddProfile(profiles),
      select: (id) => {
        if (!uid || !profiles.some((p) => p.id === id)) return;
        update((s) => ({ ...s, active: { ...s.active, [uid]: id } }));
      },
      setAvatar: async (id, avatar) => {
        const forUid = requireUid();
        try {
          commitList(forUid, await changeRemoteProfiles(forUid, accountName, (current) => setProfileAvatar(current, id, avatar)));
        } catch (e) {
          throw friendly(e);
        }
      },
      setPhoto: async (id, photo) => {
        const forUid = requireUid();
        try {
          commitList(forUid, await changeRemoteProfiles(forUid, accountName, (current) => setProfilePhoto(current, id, photo)));
        } catch (e) {
          throw friendly(e);
        }
      },
      add: async (name, avatar) => {
        const forUid = requireUid();
        const id = newProfileId();
        try {
          const next = await changeRemoteProfiles(forUid, accountName, (current) => addProfile(current, name, id, Date.now(), avatar));
          commitList(forUid, next);
          return next.find((p) => p.id === id) as Profile;
        } catch (e) {
          throw friendly(e);
        }
      },
      rename: async (id, name) => {
        const forUid = requireUid();
        try {
          commitList(forUid, await changeRemoteProfiles(forUid, accountName, (current) => renameProfile(current, id, name)));
        } catch (e) {
          throw friendly(e);
        }
      },
      remove: async (id) => {
        const forUid = requireUid();
        if (id === activeId) throw new ProfileError('Switch to another profile first, then delete this one.');
        try {
          commitList(forUid, await changeRemoteProfiles(forUid, accountName, (current) => removeProfile(current, id)));
        } catch (e) {
          throw friendly(e);
        }
        // The profile is gone from the list. Clearing what it saved is best effort: leftovers are never shown.
        try {
          await deleteRemoteProfileData(forUid, id);
        } catch {}
      },
      forgetAll: () => {
        void clearConsents(); // the phone forgets what each profile agreed to
        setCloud(null);
        update(() => EMPTY);
      },
    };
  }, [uid, loaded, list, activeId, accountName, update, commitList]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useProfiles(): ProfilesApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useProfiles must be used inside ProfilesProvider');
  return v;
}
