/**
 * Keeps the diagnostics record (see src/utils/diagnostics.ts) on the phone and feeds it.
 * Nothing leaves the phone: it is only shown in Settings → Diagnostics, where it can be copied.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import {
  addBreadcrumb,
  addError,
  emptyDiagnostics,
  markClean,
  markRunning,
  parseDiagnostics,
  startSession,
  type Diagnostics,
} from '../utils/diagnostics';

const KEY = 'shadowmoon:diagnostics:v1';
/** Several notes in a short time are saved together. */
const SAVE_DELAY_MS = 400;

let data: Diagnostics = emptyDiagnostics();
let ready: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(save, SAVE_DELAY_MS);
}
function save() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  AsyncStorage.setItem(KEY, JSON.stringify(data)).catch(() => {});
}

/** Read the record, note whether the last session ended unexpectedly, and start a new session. Safe to call twice. */
export function startDiagnostics(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      let stored = emptyDiagnostics();
      try {
        stored = parseDiagnostics(await AsyncStorage.getItem(KEY));
      } catch {
        // an unreadable record starts a new one
      }
      // Anything noted while the record was being read (an early error) is kept.
      data = { ...startSession(stored, Date.now(), Constants.expoConfig?.version ?? '?'), errors: [...stored.errors, ...data.errors] };
      save();
      emit();
      AppState.addEventListener('change', (next) => {
        data = next === 'active' ? markRunning(data) : markClean(data);
        if (next !== 'active') save(); // leaving the app saves at once
        else saveSoon();
        emit();
      });
    })();
  }
  return ready;
}

/** Note what the app is doing (the screen, the chapter being read...). Only the latest few notes are kept. */
export function note(text: string) {
  data = addBreadcrumb(data, text, Date.now());
  saveSoon();
}

/** Remember an error, saved at once because the app may be about to close. */
export function recordError(error: unknown, fatal = false) {
  data = addError(data, error, Date.now(), fatal);
  save();
  emit();
}

export function getDiagnostics(): Diagnostics {
  return data;
}

/** Forget the last unexpected exit and the errors (after they have been read). */
export function clearDiagnostics() {
  data = { ...data, lastUnexpectedExit: null, errors: [] };
  save();
  emit();
}

/**
 * Catch the error that closes the app: it is saved before the app's normal handler runs, so the next start can show it.
 * Also records errors that end a promise nobody handled.
 */
export function installErrorHandlers() {
  const g = globalThis as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } };
  const previous = g.ErrorUtils?.getGlobalHandler();
  g.ErrorUtils?.setGlobalHandler((error, fatal) => {
    try {
      recordError(error, !!fatal);
    } catch {
      // recording must never hide the real error
    }
    previous?.(error, fatal);
  });
}

/** The record, kept up to date while a screen shows it. */
export function useDiagnostics(): Diagnostics {
  const [value, setValue] = useState(getDiagnostics);
  useEffect(() => {
    let alive = true;
    void startDiagnostics().then(() => alive && setValue(getDiagnostics()));
    const update = () => setValue(getDiagnostics());
    listeners.add(update);
    return () => {
      alive = false;
      listeners.delete(update);
    };
  }, []);
  return value;
}
