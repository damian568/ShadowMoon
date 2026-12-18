/**
 * Keeping the settings in step with the signed-in account, so they come back after signing in again
 * (signing out resets this phone to defaults, and the account is what remembers them).
 *
 * Every synced setting has its own "last changed" time (`Settings.settingsAt`). The cloud holds the same pair of maps
 * (`values` and `at`) in users/{uid}/prefs/settings, and for each setting the more recent change wins, so two phones
 * changing different settings never undo each other. Plain logic (no React, no Firebase), so it can be tested.
 *
 * The Dark/Light choice is synced separately (users/{uid}/prefs/appearance) and is not part of this.
 */
import type { Settings } from '../store/reducer';

export const SYNCED_SETTING_KEYS = [
  'contentKind',
  'provider',
  'novelProvider',
  'novelFontSize',
  'language',
  'dataSaver',
  'readerMode',
  'showMature',
  'autoUpdateMinutes',
  'saveSourceManga',
] as const;

export type SyncedSettingKey = (typeof SYNCED_SETTING_KEYS)[number];
export type SyncedValues = Pick<Settings, SyncedSettingKey>;
/** setting -> when it was last changed, in milliseconds. */
export type SettingsTimes = Partial<Record<SyncedSettingKey, number>>;

export interface RemoteSettings {
  values: Partial<SyncedValues>;
  at: SettingsTimes;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 60;

/** Whether a value read from the cloud is acceptable for that setting (anything else is ignored, never trusted). */
const VALID: { [K in SyncedSettingKey]: (v: unknown) => boolean } = {
  contentKind: (v) => v === 'manga' || v === 'novel' || v === 'anime',
  provider: isText,
  novelProvider: isText,
  novelFontSize: (v) => typeof v === 'number' && Number.isFinite(v) && v >= 10 && v <= 48,
  language: isText,
  dataSaver: (v) => typeof v === 'boolean',
  readerMode: (v) => v === 'auto' || v === 'vertical' || v === 'paged',
  showMature: (v) => typeof v === 'boolean',
  autoUpdateMinutes: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1440,
  saveSourceManga: (v) => typeof v === 'boolean',
};

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Read the cloud document, keeping only settings that have a valid value and a valid change time. */
export function sanitizeRemoteSettings(data: unknown): RemoteSettings | null {
  if (!isObject(data) || !isObject(data.values) || !isObject(data.at)) return null;
  const values: Record<string, unknown> = {};
  const at: Record<string, number> = {};
  for (const key of SYNCED_SETTING_KEYS) {
    const value = data.values[key];
    const time = data.at[key];
    if (VALID[key](value) && typeof time === 'number' && Number.isFinite(time) && time > 0) {
      values[key] = value;
      at[key] = time;
    }
  }
  return Object.keys(values).length > 0 ? { values: values as Partial<SyncedValues>, at } : null;
}

/** When a settings change is made, note the time for each synced setting that really changed. */
export function stampChanged(prev: Settings, next: Settings, now: number): SettingsTimes | undefined {
  let times: SettingsTimes | undefined = prev.settingsAt;
  for (const key of SYNCED_SETTING_KEYS) {
    if (next[key] !== prev[key]) times = { ...times, [key]: now };
  }
  return times;
}

/**
 * Bring the account's settings into this phone. For each setting:
 *  - the account has a newer value: take it;
 *  - the account has none and this phone has a value that is not the default (for example chosen before signing in
 *    for the first time): keep it and mark it as changed now, so it is uploaded to the account;
 *  - otherwise: keep what is here.
 * Returns the same object when nothing changed.
 */
export function mergeSettings(local: Settings, remote: RemoteSettings | null, defaults: Settings, now: number): Settings {
  let next: Settings = local;
  let times: SettingsTimes = { ...local.settingsAt };
  for (const key of SYNCED_SETTING_KEYS) {
    const localAt = local.settingsAt?.[key] ?? 0;
    const remoteAt = remote?.at[key] ?? 0;
    const remoteValue = remote?.values[key];
    if (remoteValue !== undefined && remoteAt > localAt) {
      if (next[key] !== remoteValue) next = { ...next, [key]: remoteValue };
      times[key] = remoteAt;
    } else if (localAt === 0 && remoteAt === 0 && local[key] !== defaults[key]) {
      times[key] = now;
    }
  }
  const changedTimes = SYNCED_SETTING_KEYS.some((k) => times[k] !== local.settingsAt?.[k]);
  if (!changedTimes && next === local) return local;
  return { ...next, settingsAt: times };
}

/** The settings whose latest change the account does not have yet, or null when it is up to date. */
export function settingsToUpload(local: Settings, known: SettingsTimes): { values: Partial<SyncedValues>; at: SettingsTimes } | null {
  const values: Record<string, unknown> = {};
  const at: Record<string, number> = {};
  for (const key of SYNCED_SETTING_KEYS) {
    const time = local.settingsAt?.[key] ?? 0;
    if (time > (known[key] ?? 0)) {
      values[key] = local[key];
      at[key] = time;
    }
  }
  return Object.keys(at).length > 0 ? { values: values as Partial<SyncedValues>, at } : null;
}
