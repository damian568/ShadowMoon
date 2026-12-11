/**
 * Keeps the diagnostics record (see src/utils/diagnostics.ts) on the phone and feeds it.
 * Nothing leaves the phone: it is only shown in Settings → Diagnostics, where it can be copied.
 * Problems (a chapter that would not load, an update check that failed, the user's own notes) are saved there until cleared.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import {
  addBreadcrumb,
  addError,
  addNote,
  addProblem,
  emptyDiagnostics,
  MAX_PROBLEMS,
  markClean,
  markRunning,
  parseDiagnostics,
  removeProblem,
  startSession,
  type Diagnostics,
  type Problem,
  type ProblemKind,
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
      const started = startSession(stored, Date.now(), Constants.expoConfig?.version ?? '?');
      data = {
        ...started,
        errors: [...stored.errors, ...data.errors],
        problems: [...started.problems, ...data.problems].slice(-MAX_PROBLEMS),
      };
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

/**
 * Save a problem so it can be fixed later (Settings → Diagnostics). Never throws and never waits: it is safe to call
 * from any failure. The same problem again is counted, not added twice.
 */
export function reportProblem(kind: ProblemKind, title: string, detail?: unknown) {
  try {
    const text = detail == null ? undefined : detail instanceof Error ? detail.message : typeof detail === 'string' ? detail : String(detail);
    data = addProblem(data, { kind, title, detail: text }, Date.now());
    saveSoon();
    emit();
  } catch {
    // saving a problem must never cause one
  }
}

/** Save that something took long ("Chapter pictures (Asura) was slow", "Took 14 s"). Only the latest time is kept, with a count. */
export function reportSlow(what: string, ms: number, extra?: string) {
  reportProblem('slow', `${what} was slow`, `Took ${Math.round(ms / 1000)} s${extra ? `. ${extra}` : ''}`);
}

/** A note written by the user, saved with what the app was doing. */
export function saveNote(text: string) {
  data = addNote(data, text, Date.now());
  save();
  emit();
}

export function deleteProblem(problem: Problem) {
  data = removeProblem(data, problem);
  save();
  emit();
}

export function getDiagnostics(): Diagnostics {
  return data;
}

/** Forget the last unexpected exit, the errors and all saved problems. */
export function clearDiagnostics() {
  data = { ...data, lastUnexpectedExit: null, errors: [], problems: [] };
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
