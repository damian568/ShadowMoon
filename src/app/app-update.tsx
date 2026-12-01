import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import React, { useCallback, useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { PreviewLaunch } from '../components/UpdateOverlay';
import { UpdateProgress, snapshotFrom } from '../components/UpdateProgress';
import { Button } from '../components/ui';
import { useScheme } from '../store/appearance';
import { readUpdatePreview, writeUpdatePreview } from '../store/updatePreview';
import { colors, radius, spacing, themedStyles } from '../theme';
import { describeUpdate } from '../utils/appUpdate';

/** Settings → App updates: check for a new version by hand and watch it download. */
export default function AppUpdateScreen() {
  useScheme();
  // The update library does not exist on the web, so there is nothing to show or check.
  return Platform.OS === 'web' ? <Unavailable /> : <Body />;
}

function Unavailable() {
  useScheme();
  return (
    <View style={[styles.root, { justifyContent: 'center' }]}>
      <UpdateProgress view={describeUpdate({ enabled: false, checking: false, downloading: false, available: false, pending: false, restarting: false, checked: false })} />
    </View>
  );
}

function Body() {
  useScheme();
  const u = Updates.useUpdates();
  const view = describeUpdate(snapshotFrom(u));
  const busy = u.isChecking || u.isDownloading || u.isRestarting;

  // Expo Go cannot update the app: there the start-up screen is a preview, which can be played or turned off here.
  const [previewAtStart, setPreviewAtStart] = useState(true);
  const [playing, setPlaying] = useState(false);
  const stopPlaying = useCallback(() => setPlaying(false), []);
  useEffect(() => {
    if (!Updates.isEnabled) readUpdatePreview().then(setPreviewAtStart);
  }, []);
  const togglePreview = (on: boolean) => {
    setPreviewAtStart(on);
    void writeUpdatePreview(on);
  };

  const check = useCallback(async () => {
    try {
      const result = await Updates.checkForUpdateAsync();
      if (result.isAvailable) await Updates.fetchUpdateAsync();
    } catch {
      // the library reports the reason through its state, which the screen already shows
    }
  }, []);
  const restart = useCallback(() => {
    Updates.reloadAsync().catch(() => {});
  }, []);

  const info: [string, string][] = [
    ['Version', Constants.expoConfig?.version ?? '1.0.0'],
    ['Update', Updates.updateId ? Updates.updateId.slice(0, 8) : 'Built into the app'],
    ['Channel', Updates.channel ?? '—'],
    ['Published', Updates.createdAt ? Updates.createdAt.toLocaleString() : '—'],
  ];

  return (
    <View style={{ flex: 1 }}>
      <ScrollView style={styles.root} contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Ionicons name={view.phase === 'upToDate' ? 'checkmark-circle-outline' : 'cloud-download-outline'} size={56} color={view.phase === 'error' ? colors.danger : colors.accent} />
          <UpdateProgress view={view} />
        </View>

        {Updates.isEnabled &&
          (view.phase === 'ready' ? (
            <Button label="Restart now" icon="refresh" onPress={restart} />
          ) : (
            <Button label="Check for updates" icon="cloud-download-outline" onPress={check} loading={busy} disabled={busy} />
          ))}

        {!Updates.isEnabled && (
          <View style={styles.card}>
            <View style={styles.infoRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.infoValueLeft}>Show the update screen at start</Text>
                <Text style={styles.previewHint}>A pretend check and download, so you can see how it looks in Expo Go.</Text>
              </View>
              <Switch value={previewAtStart} onValueChange={togglePreview} trackColor={{ true: colors.accentStrong }} />
            </View>
            <View style={[styles.infoBorder, { padding: spacing.md }]}>
              <Button label="Play the preview now" icon="play" variant="secondary" onPress={() => setPlaying(true)} disabled={playing} />
            </View>
          </View>
        )}

        <View style={styles.card}>
          {info.map(([label, value], i) => (
            <View key={label} style={[styles.infoRow, i > 0 && styles.infoBorder]}>
              <Text style={styles.infoLabel}>{label}</Text>
              <Text style={styles.infoValue} numberOfLines={1}>{value}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.hint}>
          The app also checks for a new version each time it opens. If one is found, it downloads here and the app restarts by itself.
        </Text>
      </ScrollView>
      {/* Outside the scroll view, so it covers the whole screen. */}
      {playing && <PreviewLaunch force onDone={stopPlaying} />}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg },
  content: { gap: spacing.lg, paddingBottom: spacing.xl },
  hero: { alignItems: 'center', gap: spacing.lg, paddingVertical: spacing.xl },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, padding: spacing.md },
  infoBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  infoLabel: { color: colors.textMuted, fontSize: 14 },
  infoValue: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  infoValueLeft: { color: colors.text, fontSize: 15, fontWeight: '600' },
  previewHint: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  hint: { color: colors.textDim, fontSize: 13, lineHeight: 18, textAlign: 'center' },
}));
