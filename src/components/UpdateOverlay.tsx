import Ionicons from '@expo/vector-icons/Ionicons';
import * as Updates from 'expo-updates';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useScheme } from '../store/appearance';
import { colors, themedStyles } from '../theme';
import { readUpdatePreview } from '../store/updatePreview';
import { describeLaunch, PREVIEW_TOTAL_MS, previewSnapshot, type UpdateView } from '../utils/appUpdate';
import { snapshotFrom, UpdateProgress } from './UpdateProgress';

/**
 * How long the app is held back while it asks whether there is a new version. A slow or missing connection must not
 * keep the home page away: after this the app opens, and a download that was still being looked for finishes in the
 * background (used the next time the app opens).
 */
const CHECK_TIMEOUT_MS = 5000;

/**
 * The start-up update screen. It covers the app from the very first frame, so the home page is never shown before
 * the check is done:
 *  - no new version: it disappears after a moment and the app opens;
 *  - a new version: it shows the download with a progress bar, then the app restarts into the new version by itself
 *    ("Skip for now" keeps using the current version; the download finishes in the background).
 * Expo Go, development builds and the web cannot update the app (Expo Go always opens the project's current code), so
 * there the screen is only a PREVIEW with a pretend check and download, to see how it looks (see PreviewLaunch).
 */
export function UpdateOverlay() {
  if (Platform.OS === 'web') return null;
  return Updates.isEnabled ? <LaunchUpdate /> : <PreviewLaunch />;
}

/**
 * The pretend update screen for Expo Go. It is on by default and can be turned off in Settings → App updates.
 * `force` plays it regardless of that choice (used by the "Play the preview" button, which then calls `onDone`).
 */
export function PreviewLaunch({ force, onDone }: { force?: boolean; onDone?: () => void }) {
  useScheme();
  const [ms, setMs] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (force) return;
    readUpdatePreview().then((on) => {
      if (!on) setDone(true);
    });
  }, [force]);

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => {
      const elapsed = Date.now() - start;
      if (elapsed >= PREVIEW_TOTAL_MS) {
        clearInterval(timer);
        setDone(true);
        onDone?.();
      } else {
        setMs(elapsed);
      }
    }, 80);
    return () => clearInterval(timer);
  }, [onDone]);

  const snapshot = done ? null : previewSnapshot(ms);
  if (!snapshot) return null;
  const view = describeLaunch(snapshot);
  return (
    <LaunchCover
      view={view}
      note="Preview only: Expo Go cannot download real updates. In the installed app this screen shows when a new version is found."
      onSkip={() => {
        setDone(true);
        onDone?.();
      }}
    />
  );
}

function LaunchUpdate() {
  useScheme();
  const u = Updates.useUpdates();
  const [launching, setLaunching] = useState(Updates.isEnabled);
  const skipped = useRef(false);

  // The newest update state, for the timer below (which must not restart on every change).
  const latest = useRef(u);
  useEffect(() => {
    latest.current = u;
  });

  useEffect(() => {
    if (!Updates.isEnabled) return;
    let alive = true;
    (async () => {
      try {
        const check = await Updates.checkForUpdateAsync();
        if (check.isAvailable) {
          await Updates.fetchUpdateAsync();
          if (!skipped.current) await Updates.reloadAsync(); // restarts into the new version; nothing after this runs
        }
      } catch {
        // The "App updates" screen shows the reason; the app simply carries on with the version it has.
      }
      if (alive && !skipped.current) setLaunching(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Do not keep the app waiting on a slow check. Once the app has been let in, an update found later is only
  // downloaded (never restarted into in the middle of reading), so it counts as skipped.
  useEffect(() => {
    if (!Updates.isEnabled) return;
    const timer = setTimeout(() => {
      const s = latest.current;
      if (s.isDownloading || s.isUpdatePending || s.isRestarting) return; // a download is under way: stay and show it
      skipped.current = true;
      setLaunching(false);
    }, CHECK_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  // The library may already have downloaded the update by itself while the app was starting.
  useEffect(() => {
    if (launching && u.isUpdatePending && !skipped.current) Updates.reloadAsync().catch(() => setLaunching(false));
  }, [launching, u.isUpdatePending]);

  if (!launching) return null;

  return (
    <LaunchCover
      view={describeLaunch(snapshotFrom(u))}
      onSkip={() => {
        skipped.current = true;
        setLaunching(false);
      }}
    />
  );
}

/** The full-screen cover: "Checking for updates…", or the download with its progress bar and "Skip for now". */
function LaunchCover({ view, onSkip, note }: { view: UpdateView; onSkip: () => void; note?: string }) {
  useScheme();
  const downloading = view.phase === 'downloading' || view.phase === 'available';
  return (
    <View style={styles.cover} accessibilityViewIsModal>
      <View style={styles.card}>
        <Ionicons name={view.phase === 'checking' ? 'moon' : 'cloud-download-outline'} size={56} color={colors.accent} />
        {view.phase === 'checking' ? (
          <>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.checking}>{view.title}</Text>
          </>
        ) : (
          <UpdateProgress view={view} />
        )}
        {downloading && (
          <Pressable onPress={onSkip} hitSlop={12}>
            <Text style={styles.skip}>Skip for now</Text>
          </Pressable>
        )}
        {note ? <Text style={styles.note}>{note}</Text> : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  card: { alignSelf: 'stretch', alignItems: 'center', gap: 24, maxWidth: 420, width: '100%' },
  checking: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  skip: { color: colors.textMuted, fontSize: 14, fontWeight: '600', paddingVertical: 6 },
  note: { color: colors.textDim, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 8 },
}));
