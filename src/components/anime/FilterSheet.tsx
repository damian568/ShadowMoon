/**
 * Filters for anime search: genres (an anime must have every genre chosen), format, airing status and year.
 * Changes are made on a copy and only used when you tap "Show anime", so the list is not reloaded at every tap.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ADULT_GENRES, ANIME_FORMAT_FILTERS, ANIME_GENRES, ANIME_STATUS_FILTERS, FORMAT_LABELS } from '../../providers/anilistAnime';
import { countFilters, type TitleFilters } from '../../providers/types';
import { useScheme } from '../../store/appearance';
import { colors, spacing, themedStyles } from '../../theme';
import { Button, Chip } from '../ui';
import { Sheet } from './EditSheets';

export function AnimeFilterSheet({ visible, value, showMature, onApply, onClose }: {
  visible: boolean;
  value: TitleFilters;
  showMature: boolean;
  onApply: (filters: TitleFilters) => void;
  onClose: () => void;
}) {
  useScheme();
  // The sheet is mounted again each time it opens (see the search screen), so this starts from the filters in use.
  const [draft, setDraft] = useState<TitleFilters>(value);
  const [thisYear] = useState(() => new Date().getFullYear());
  const years = Array.from({ length: 12 }, (_, i) => thisYear + 1 - i);
  const genres = ANIME_GENRES.filter((g) => showMature || !ADULT_GENRES.has(g));

  const toggleGenre = (g: string) =>
    setDraft((d) => {
      const has = d.genres?.includes(g);
      const next = has ? d.genres!.filter((x) => x !== g) : [...(d.genres ?? []), g];
      return { ...d, genres: next.length ? next : undefined };
    });
  const pick = <K extends keyof TitleFilters>(key: K, v: TitleFilters[K]) => setDraft((d) => ({ ...d, [key]: d[key] === v ? undefined : v }));

  return (
    <Sheet visible={visible} title="Filter anime" onClose={onClose}>
      <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ paddingBottom: spacing.sm }}>
        <Text style={styles.label}>Genres</Text>
        <View style={styles.wrap}>
          {genres.map((g) => (
            <Chip key={g} label={g} active={!!draft.genres?.includes(g)} onPress={() => toggleGenre(g)} />
          ))}
        </View>
        <Text style={styles.hint}>Shows anime that have every genre you pick.</Text>

        <Text style={styles.label}>Format</Text>
        <View style={styles.wrap}>
          {ANIME_FORMAT_FILTERS.map((f) => (
            <Chip key={f} label={FORMAT_LABELS[f] ?? f} active={draft.format === f} color={colors.moon} onPress={() => pick('format', f)} />
          ))}
        </View>

        <Text style={styles.label}>Airing</Text>
        <View style={styles.wrap}>
          {ANIME_STATUS_FILTERS.map((st) => (
            <Chip key={st.key} label={st.label} active={draft.status === st.key} color={colors.moon} onPress={() => pick('status', st.key)} />
          ))}
        </View>

        <Text style={styles.label}>Year</Text>
        <View style={styles.wrap}>
          {years.map((y) => (
            <Chip key={y} label={String(y)} active={draft.year === y} color={colors.moon} onPress={() => pick('year', y)} />
          ))}
        </View>
      </ScrollView>

      <View style={styles.buttons}>
        <Pressable onPress={() => setDraft({})} disabled={countFilters(draft) === 0} hitSlop={8} style={[styles.clear, countFilters(draft) === 0 && { opacity: 0.4 }]}>
          <Ionicons name="close-circle-outline" size={18} color={colors.accent} />
          <Text style={styles.clearText}>Clear all</Text>
        </Pressable>
        <Button label="Show anime" icon="checkmark" onPress={() => onApply(draft)} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  label: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: spacing.md, marginBottom: spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  hint: { color: colors.textMuted, fontSize: 12, marginTop: spacing.xs },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginTop: spacing.md },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  clearText: { color: colors.accent, fontWeight: '700', fontSize: 14 },
}));
