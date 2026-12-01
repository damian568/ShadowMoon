/**
 * Keeps the library in step with the signed-in account's cloud copy (see src/sync/merge.ts for the rules).
 *
 * - On sign-in, and when the app comes back to the foreground, the cloud library is downloaded and merged into
 *   the one on this phone.
 * - A few seconds after the library changes, whatever differs from the cloud is uploaded.
 * - Nothing is uploaded until the first download has been merged, so an old copy can never overwrite newer data.
 * - Signed out, or Firebase not set up: it does nothing, and the app works on the phone alone as before.
 * - An account has several profiles (see src/utils/profiles.ts) and the phone holds one at a time. Switching profile
 *   changes the "space" being synced: the library on the phone is swapped for the other profile's, and anything
 *   still in flight for the old profile is dropped when it finishes (it never touches the new profile's data).
 */
import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '../store/auth';
import { useLibrary, useStableCallback } from '../store/library';
import { useProfiles } from '../store/profiles';
import { spaceKey } from '../utils/profiles';
import { entriesToUpload, hashSynced } from './merge';
import { fetchRemoteAppearance, fetchRemoteLibrary, fetchRemoteSettings, uploadAppearance, uploadEntries, uploadSettings } from './remote';
import { settingsToUpload, type SettingsTimes } from './settingsSync';

export type SyncStatus = 'off' | 'syncing' | 'synced' | 'error';

export interface SyncApi {
  status: SyncStatus;
  /** When the last successful download or upload finished. */
  lastSyncedAt: number | null;
  error: string | null;
  /** Download and merge now (also uploads anything that differs). */
  syncNow: () => Promise<void>;
  /**
   * Upload every change that is still waiting, right now. Resolves true when the account is fully up to date
   * (or nobody is signed in), false when something could not be saved.
   */
  flush: () => Promise<boolean>;
}

/** Wait this long after the last change before uploading, so a burst of changes is sent together. */
const UPLOAD_DELAY_MS = 2500;
/** Coming back to the app re-downloads the library at most this often (each download reads every title). */
const FOREGROUND_REFRESH_MS = 2 * 60 * 1000;

const Ctx = createContext<SyncApi | null>(null);

const messageOf = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong.');

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const profiles = useProfiles();
  const { state, adoptAccount, mergeRemote, mergeAppearance, mergeSettings } = useLibrary();
  const uid = auth.status === 'signedIn' ? (auth.user?.uid ?? null) : null;
  const profileId = profiles.activeId;
  /** What is being synced: this account's active profile. Null while signed out or until the profile is known. */
  const key = uid && profiles.ready ? spaceKey(uid, profileId) : null;
  const hydrated = state.hydrated;

  const [status, setStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The profile whose cloud library has been downloaded and merged: only then may we upload. */
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  /** The key right now, for work that finishes later and must check it still belongs to the profile on screen. */
  const keyRef = useRef<string | null>(key);
  useLayoutEffect(() => {
    keyRef.current = key;
  });

  /** title id -> hash of what the cloud holds (set from downloads and uploads). */
  const known = useRef(new Map<string, string>());
  /** The key being downloaded right now (so a download for another profile does not block this one). */
  const downloading = useRef<string | null>(null);
  const uploading = useRef(false);
  const lastPullAt = useRef(0);
  /** The change time of the Dark/Light choice the cloud holds. */
  const knownAppearanceAt = useRef(0);
  /** The change time of each setting the cloud holds. */
  const knownSettingsAt = useRef<SettingsTimes>({});

  // A different account or profile means a different cloud library.
  useEffect(() => {
    known.current.clear();
    lastPullAt.current = 0;
    knownAppearanceAt.current = 0;
    knownSettingsAt.current = {};
  }, [key]);

  const syncNow = useStableCallback(async () => {
    if (!uid || !key || !hydrated || downloading.current === key) return;
    const mine = key;
    const stillMine = () => keyRef.current === mine;
    downloading.current = mine;
    setStatus('syncing');
    setError(null);
    try {
      adoptAccount(mine);
      const remote = await fetchRemoteLibrary(uid, profileId);
      if (!stillMine()) return; // another profile was chosen meanwhile: its own sync takes over
      for (const entry of Object.values(remote)) known.current.set(entry.id, hashSynced(entry));
      mergeRemote(remote);
      try {
        // The Dark/Light choice is saved with the profile. A failure here must not fail the library sync.
        const saved = await fetchRemoteAppearance(uid, profileId);
        if (!stillMine()) return;
        if (saved) {
          knownAppearanceAt.current = saved.at;
          mergeAppearance(saved.appearance, saved.at);
        }
      } catch {}
      try {
        // The other settings are saved with the profile too, so they come back after signing in. Also not allowed to fail the sync.
        const remoteSettings = await fetchRemoteSettings(uid, profileId);
        if (!stillMine()) return;
        knownSettingsAt.current = { ...remoteSettings?.at };
        mergeSettings(remoteSettings);
      } catch {}
      if (!stillMine()) return;
      lastPullAt.current = Date.now();
      setReadyKey(mine);
      setStatus('synced');
      setLastSyncedAt(Date.now());
    } catch (e) {
      if (!stillMine()) return;
      setStatus('error');
      setError(messageOf(e));
    } finally {
      if (downloading.current === mine) downloading.current = null;
    }
  });

  const flush = useStableCallback(async (): Promise<boolean> => {
    if (!uid) return true; // nobody is signed in, so there is nothing to lose
    if (!key || readyKey !== key) return false; // the profile's library was never downloaded: we cannot be sure
    const mine = key;
    const stillMine = () => keyRef.current === mine;
    // Let an upload that is already running finish first (at most ~10 s).
    for (let i = 0; i < 100 && uploading.current; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    let ok = true;
    const appearanceAt = state.settings.appearanceAt ?? 0;
    if (appearanceAt > knownAppearanceAt.current) {
      try {
        await uploadAppearance(uid, profileId, state.settings.appearance, appearanceAt);
        if (stillMine()) knownAppearanceAt.current = appearanceAt;
      } catch (e) {
        setStatus('error');
        setError(messageOf(e));
        ok = false;
      }
    }
    const settingsPending = settingsToUpload(state.settings, knownSettingsAt.current);
    if (settingsPending) {
      try {
        await uploadSettings(uid, profileId, settingsPending.values, settingsPending.at);
        if (stillMine()) knownSettingsAt.current = { ...knownSettingsAt.current, ...settingsPending.at };
      } catch (e) {
        setStatus('error');
        setError(messageOf(e));
        ok = false;
      }
    }
    const pending = entriesToUpload(state.entries, known.current);
    if (pending.length === 0) return ok;
    uploading.current = true;
    setStatus('syncing');
    try {
      await uploadEntries(uid, profileId, pending);
      if (stillMine()) for (const item of pending) known.current.set(item.id, item.hash);
      setStatus('synced');
      setLastSyncedAt(Date.now());
      setError(null);
      return ok;
    } catch (e) {
      setStatus('error');
      setError(messageOf(e));
      return false;
    } finally {
      uploading.current = false;
      setTick((t) => t + 1);
    }
  });

  // Sync when a profile is opened (and once the saved library has loaded).
  useEffect(() => {
    if (!key || !hydrated) return;
    const timer = setTimeout(() => syncNow(), 0);
    return () => clearTimeout(timer);
  }, [key, hydrated, syncNow]);

  // Sync when coming back to the app, unless it just happened.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active' && Date.now() - lastPullAt.current > FOREGROUND_REFRESH_MS) syncNow();
    });
    return () => subscription.remove();
  }, [syncNow]);

  // Upload what changed. Runs again after every change, and after an upload ends (the `tick`).
  useEffect(() => {
    if (!uid || !key || readyKey !== key || !hydrated) return;
    const pending = entriesToUpload(state.entries, known.current);
    if (pending.length === 0) return;
    const timer = setTimeout(async () => {
      if (uploading.current) return;
      uploading.current = true;
      setStatus('syncing');
      try {
        await uploadEntries(uid, profileId, pending);
        if (keyRef.current === key) for (const item of pending) known.current.set(item.id, item.hash);
        setStatus('synced');
        setLastSyncedAt(Date.now());
        setError(null);
      } catch (e) {
        setStatus('error');
        setError(messageOf(e));
      } finally {
        uploading.current = false;
        setTick((t) => t + 1); // look again: more may have changed while uploading
      }
    }, UPLOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state.entries, uid, profileId, key, readyKey, hydrated, tick]);

  // Upload a changed Dark/Light choice.
  useEffect(() => {
    if (!uid || !key || readyKey !== key || !hydrated) return;
    const at = state.settings.appearanceAt ?? 0;
    if (at <= knownAppearanceAt.current) return;
    const appearance = state.settings.appearance;
    const timer = setTimeout(async () => {
      try {
        await uploadAppearance(uid, profileId, appearance, at);
        if (keyRef.current === key) knownAppearanceAt.current = Math.max(knownAppearanceAt.current, at);
      } catch (e) {
        setStatus('error');
        setError(messageOf(e));
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [state.settings.appearance, state.settings.appearanceAt, uid, profileId, key, readyKey, hydrated]);

  // Upload changed settings (a moment after the last change, so a burst of taps is sent once).
  useEffect(() => {
    if (!uid || !key || readyKey !== key || !hydrated) return;
    const pending = settingsToUpload(state.settings, knownSettingsAt.current);
    if (!pending) return;
    const timer = setTimeout(async () => {
      try {
        await uploadSettings(uid, profileId, pending.values, pending.at);
        if (keyRef.current === key) knownSettingsAt.current = { ...knownSettingsAt.current, ...pending.at };
      } catch (e) {
        setStatus('error');
        setError(messageOf(e));
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [state.settings, uid, profileId, key, readyKey, hydrated]);

  const api = useMemo<SyncApi>(
    () => ({
      status: !uid ? 'off' : status === 'idle' ? 'syncing' : status,
      lastSyncedAt,
      error,
      syncNow,
      flush,
    }),
    [uid, status, lastSyncedAt, error, syncNow, flush],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useSync(): SyncApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSync must be used inside SyncProvider');
  return v;
}
