import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Chip, SourceIcon } from '../components/ui';
import { findOnOtherSources, splitId, type SourceMatch } from '../providers';
import { useScheme } from '../store/appearance';
import { contentRatings, toLite, useLibrary, useSettings, type LibraryEntry } from '../store/library';
import { colors, radius, spacing, themedStyles } from '../theme';
import { runPool } from '../utils/async';

/** How many titles are looked up at the same time (each lookup already asks every source at once). */
const LOOKUPS_AT_ONCE = 2;

function parseIds(raw: string | undefined): string[] {
  try {
    const value = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
  } catch {
    return [];
  }
}

/**
 * Switch source: for each title picked in the Library, the sources that have the same series are shown, and the
 * title can be moved to one of them. Its favourite, list and every chapter read go with it.
 */
export default function SwitchSourceScreen() {
  useScheme();
  const params = useLocalSearchParams<{ ids?: string }>();
  const { state, switchSource } = useLibrary();
  const [settings] = useSettings();

  // The titles picked, fixed when the screen opens (the library changes when titles are moved).
  const [ids] = useState(() => parseIds(params.ids));
  const entries = useMemo(
    () => ids.map((id) => state.entries[id]).filter((e): e is LibraryEntry => !!e),
    [ids, state.entries],
  );

  /** The sources that have each title. A title is missing here until its lookup is done. */
  const [looked, setLooked] = useState<Record<string, SourceMatch[]>>({});
  const [choice, setChoice] = useState<Record<string, string | null>>({});

  useEffect(() => {
    let cancelled = false;
    const opts = { language: settings.language, ratings: contentRatings(settings), showMature: settings.showMature, kind: settings.contentKind };
    void runPool(ids, LOOKUPS_AT_ONCE, async (id) => {
      const entry = state.entries[id];
      if (!entry || cancelled) return;
      const matches = await findOnOtherSources({ id: entry.id, title: entry.title }, opts);
      if (!cancelled) setLooked((prev) => ({ ...prev, [id]: matches }));
    });
    return () => {
      cancelled = true;
    };
    // Looked up once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (ids.length === 0) return <Redirect href="/(tabs)/library" />;

  const chosen = entries.filter((e) => !!choice[e.id]);
  const searching = ids.some((id) => !looked[id]);

  const apply = () => {
    Alert.alert(
      `Switch ${chosen.length} ${chosen.length === 1 ? 'title' : 'titles'}?`,
      'Each one moves to the source you chose. Your favourites, lists and chapters read go with it. The old copy leaves your library.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Switch',
          onPress: () => {
            for (const entry of chosen) {
              const match = looked[entry.id]?.find((m) => m.providerId === choice[entry.id]);
              if (match) switchSource(entry.id, toLite(match.manga));
            }
            if (router.canGoBack()) router.back();
            else router.replace('/(tabs)/library');
          },
        },
      ],
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}>
        <Text style={styles.hint}>
          Only the sources that have the same title are shown. Tap one to move the title there; its progress goes with it.
        </Text>

        {entries.map((entry) => {
          const result = looked[entry.id];
          const picked = choice[entry.id] ?? null;
          const pickedMatch = result?.find((m) => m.providerId === picked);
          return (
            <View key={entry.id} style={styles.card}>
              <View style={styles.head}>
                <Image source={entry.coverUrl || undefined} style={styles.cover} contentFit="cover" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.title} numberOfLines={2}>{entry.title}</Text>
                  <Text style={styles.now}>Now on {splitId(entry.id).provider.name}</Text>
                </View>
              </View>

              {!result ? (
                <View style={styles.looking}>
                  <ActivityIndicator color={colors.accent} />
                  <Text style={styles.lookingText}>Looking on the other sources…</Text>
                </View>
              ) : result.length === 0 ? (
                <Text style={styles.none}>No other source has this title.</Text>
              ) : (
                <>
                  <View style={styles.chips}>
                    {result.map((m) => (
                      <Chip
                        key={m.providerId}
                        label={m.providerName}
                        leading={<SourceIcon name={m.providerName} iconUrl={m.iconUrl} />}
                        active={picked === m.providerId}
                        onPress={() => setChoice((prev) => ({ ...prev, [entry.id]: prev[entry.id] === m.providerId ? null : m.providerId }))}
                      />
                    ))}
                  </View>
                  {pickedMatch ? (
                    <View style={styles.found}>
                      <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                      <Text style={styles.foundText} numberOfLines={2}>
                        Will move to {pickedMatch.providerName}
                        {pickedMatch.manga.title !== entry.title ? `, found as “${pickedMatch.manga.title}”` : ''}
                      </Text>
                    </View>
                  ) : null}
                </>
              )}
            </View>
          );
        })}

        {searching ? <Text style={styles.hint}>Some sources are still being asked. Titles appear here as they are found.</Text> : null}
      </ScrollView>

      <View style={styles.bar}>
        <Button
          label={chosen.length === 0 ? 'Choose a source for a title' : `Switch ${chosen.length} ${chosen.length === 1 ? 'title' : 'titles'}`}
          icon="swap-horizontal"
          onPress={apply}
          disabled={chosen.length === 0}
        />
      </View>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  hint: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginBottom: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.md,
  },
  head: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  cover: { width: 48, height: 68, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt },
  title: { color: colors.text, fontSize: 15, fontWeight: '700' },
  now: { color: colors.accent, fontSize: 12, fontWeight: '700', marginTop: 3 },
  looking: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  lookingText: { color: colors.textMuted, fontSize: 13 },
  none: { color: colors.textMuted, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  found: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  foundText: { flex: 1, color: colors.success, fontSize: 12, fontWeight: '600' },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.lg,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
}));
