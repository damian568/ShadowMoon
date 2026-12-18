/**
 * Small sheets used on the anime page: set a day (started / finished watching) and save where you stopped in an episode.
 * Plain React Native (a Modal and text fields), so they need no new native code.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useScheme } from '../../store/appearance';
import { localDay } from '../../store/library';
import { colors, radius, spacing, themedStyles } from '../../theme';
import { clockOfSeconds, dayText, isValidDay, secondsOfClock } from '../../utils/animeTime';
import { Button } from '../ui';

export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  useScheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </Pressable>
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Move a "2026-12-18" day by some days. */
function shiftDay(day: string, by: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d + by).getTime());
}

/** Pick a day: type it, or step a day back or forward, or take today. */
export function DaySheet({ visible, title, value, onSave, onClose }: {
  visible: boolean;
  title: string;
  value: string | undefined;
  onSave: (day: string | null) => void;
  onClose: () => void;
}) {
  useScheme();
  // The sheet is mounted again (with a new key) each time it opens, so this starts from the saved day.
  const [text, setText] = useState(() => value ?? localDay(Date.now()));
  const valid = isValidDay(text);
  const step = (by: number) => setText((t) => shiftDay(isValidDay(t) ? t.trim() : localDay(Date.now()), by));
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <View style={styles.row}>
        <RoundButton icon="chevron-back" onPress={() => step(-1)} label="One day earlier" />
        <TextInput
          value={text}
          onChangeText={setText}
          style={[styles.input, !valid && { borderColor: colors.danger }]}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={colors.textDim}
          keyboardType="numbers-and-punctuation"
          autoCorrect={false}
          maxLength={10}
        />
        <RoundButton icon="chevron-forward" onPress={() => step(1)} label="One day later" />
      </View>
      <Text style={styles.hint}>{valid ? dayText(text.trim()) : 'Write the day as year-month-day, for example 2026-12-18.'}</Text>
      <View style={styles.buttons}>
        <Button label="Today" icon="today-outline" variant="secondary" onPress={() => setText(localDay(Date.now()))} style={{ flex: 1 }} />
        <Button label="No day" icon="close-circle-outline" variant="secondary" onPress={() => onSave(null)} style={{ flex: 1 }} />
      </View>
      <Button label="Save" icon="checkmark" disabled={!valid} onPress={() => onSave(text.trim())} style={{ marginTop: spacing.sm }} />
    </Sheet>
  );
}

/** Save which episode you stopped in and how far into it ("12:34"). */
export function ResumeSheet({ visible, episodes, startKey, startSeconds, durationMinutes, onSave, onClear, onClose }: {
  visible: boolean;
  /** Episode numbers you can choose from (the ones that have aired). */
  episodes: number[];
  startKey: string | null;
  startSeconds: number;
  /** Length of one episode, when known: the time cannot go past it. */
  durationMinutes: number | null;
  onSave: (key: string, seconds: number) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  useScheme();
  const first = startKey ? Number(startKey.replace(/^ep-/, '')) : (episodes[0] ?? 1);
  const [index, setIndex] = useState(Math.max(0, episodes.indexOf(first)));
  const [text, setText] = useState(clockOfSeconds(startSeconds));
  const seconds = secondsOfClock(text);
  const max = durationMinutes ? durationMinutes * 60 : null;
  const valid = seconds !== null && (max === null || seconds <= max);
  const episode = episodes[index];
  const nudge = (by: number) => setText((t) => clockOfSeconds(Math.max(0, Math.min(max ?? Infinity, (secondsOfClock(t) ?? 0) + by))));

  return (
    <Sheet visible={visible} title="Where I stopped" onClose={onClose}>
      <Text style={styles.label}>Episode</Text>
      <View style={styles.row}>
        <RoundButton icon="remove" onPress={() => setIndex((i) => Math.max(0, i - 1))} disabled={index <= 0} label="Earlier episode" />
        <Text style={styles.big}>{episode !== undefined ? `Episode ${episode}` : '—'}</Text>
        <RoundButton icon="add" onPress={() => setIndex((i) => Math.min(episodes.length - 1, i + 1))} disabled={index >= episodes.length - 1} label="Later episode" />
      </View>

      <Text style={[styles.label, { marginTop: spacing.lg }]}>Stopped at</Text>
      <View style={styles.row}>
        <RoundButton icon="play-back" onPress={() => nudge(-60)} label="One minute back" />
        <TextInput
          value={text}
          onChangeText={setText}
          style={[styles.input, !valid && { borderColor: colors.danger }]}
          placeholder="12:34"
          placeholderTextColor={colors.textDim}
          keyboardType="numbers-and-punctuation"
          autoCorrect={false}
          maxLength={8}
        />
        <RoundButton icon="play-forward" onPress={() => nudge(60)} label="One minute on" />
      </View>
      <Text style={styles.hint}>
        {valid
          ? `Minutes and seconds into the episode${max ? ` (it is about ${durationMinutes} min long)` : ''}.`
          : max && seconds !== null
            ? `The episode is only about ${durationMinutes} minutes long.`
            : 'Write the time as minutes:seconds, for example 12:34.'}
      </Text>

      <View style={styles.buttons}>
        <Button label="Clear" icon="trash-outline" variant="secondary" onPress={onClear} style={{ flex: 1 }} />
        <Button
          label="Save"
          icon="checkmark"
          disabled={!valid || episode === undefined}
          onPress={() => onSave(`ep-${episode}`, seconds ?? 0)}
          style={{ flex: 2 }}
        />
      </View>
    </Sheet>
  );
}

export interface MenuAction {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  run: () => void;
}

/** A list of actions (Android's alert box only fits three buttons, so this is used on both systems). */
export function MenuSheet({ menu, onClose }: { menu: { title: string; actions: MenuAction[] } | null; onClose: () => void }) {
  useScheme();
  return (
    <Sheet visible={!!menu} title={menu?.title ?? ''} onClose={onClose}>
      {menu?.actions.map((a) => (
        <Pressable
          key={a.label}
          onPress={() => {
            onClose();
            a.run();
          }}
          style={({ pressed }) => [styles.menuRow, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name={a.icon} size={20} color={colors.accent} />
          <Text style={styles.menuText}>{a.label}</Text>
        </Pressable>
      ))}
    </Sheet>
  );
}

function RoundButton({ icon, onPress, disabled, label }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  disabled?: boolean;
  label: string;
}) {
  useScheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} accessibilityLabel={label} style={[styles.round, disabled && { opacity: 0.35 }]}>
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    paddingBottom: spacing.xl + spacing.lg,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  label: { color: colors.textMuted, fontSize: 13, fontWeight: '700', marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  big: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  input: {
    flex: 1,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  round: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  hint: { color: colors.textMuted, fontSize: 12, marginTop: spacing.sm, lineHeight: 17, textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  menuText: { color: colors.text, fontSize: 16, fontWeight: '600', flex: 1 },
}));
