/**
 * The accounts remembered on this phone (email and nickname only, never a password), kept in AsyncStorage.
 * It lives outside React state on purpose: signing out resets the library and settings, but must not forget which
 * accounts have been used here, because that is what the Switch account button offers.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { parseSavedAccounts, removeAccount, upsertAccount, type SavedAccount } from '../utils/accounts';

const STORAGE_KEY = 'shadowmoon:accounts:v1';

let accounts: SavedAccount[] = [];
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());
const persist = () => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(accounts)).catch(() => {});

/** Read the saved list once (later calls reuse the first read). */
export function loadSavedAccounts(): Promise<void> {
  loading ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      // Anything remembered while the read was running is newer, so keep it on top of what was stored.
      const stored = parseSavedAccounts(raw);
      const merged = accounts.reduceRight((list, a) => upsertAccount(list, a, a.lastUsedAt), stored);
      accounts = merged;
      emit();
    })
    .catch(() => {});
  return loading;
}

/** Remember an account that has just signed in (or whose nickname or email changed). */
export async function rememberAccount(account: { uid: string; email: string | null; displayName: string | null }): Promise<void> {
  await loadSavedAccounts();
  accounts = upsertAccount(accounts, account, Date.now());
  emit();
  await persist();
}

/** Remove an account from the list of remembered accounts (it is not deleted, only forgotten on this phone). */
export async function forgetAccount(uid: string): Promise<void> {
  await loadSavedAccounts();
  accounts = removeAccount(accounts, uid);
  emit();
  await persist();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  void loadSavedAccounts();
  return () => {
    listeners.delete(l);
  };
};

/** The remembered accounts right now, newest first (use `useSavedAccounts` inside components). */
export const getSavedAccounts = (): readonly SavedAccount[] => accounts;

/** The remembered accounts, newest first. Re-renders when they change. */
export function useSavedAccounts(): readonly SavedAccount[] {
  return useSyncExternalStore(subscribe, () => accounts, () => accounts);
}

/** For tests: forget everything held in memory. */
export function _resetSavedAccounts() {
  accounts = [];
  loading = null;
  listeners.clear();
}
