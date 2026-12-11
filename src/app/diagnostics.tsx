import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../components/ui';
import { useScheme } from '../store/appearance';
import { clearDiagnostics, deleteProblem, saveNote, useDiagnostics } from '../store/diagnostics';
import { colors, radius, spacing, themedStyles } from '../theme';
import { formatReport, problemKindLabel, type Problem, type ProblemKind } from '../utils/diagnostics';

const clock = (t: number) => new Date(t).toLocaleString();

const KIND_ICON: Record<ProblemKind, React.ComponentProps<typeof Ionicons>['name']> = {
  load: 'cloud-offline-outline',
  slow: 'hourglass-outline',
  memory: 'hardware-chip-outline',
  picture: 'image-outline',
  update: 'refresh-outline',
  error: 'bug-outline',
  crash: 'warning-outline',
  note: 'create-outline',
};

/**
 * Settings → Diagnostics: every problem the app ran into is saved here (a chapter that did not load, pictures that would
 * not show, an update check that failed, an error, the app closing on its own) so it can be looked at and fixed later.
 * Nothing is sent anywhere: it stays on the phone until cleared, and can be copied as text. "Add a note" saves
 * something noticed by hand, together with what the app was doing at that moment.
 */
export default function DiagnosticsScreen() {
  useScheme();
  const d = useDiagnostics();
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(false);
  const exit = d.lastUnexpectedExit;
  const problems = [...d.problems].reverse(); // newest first
  const anything = problems.length > 0 || !!exit || d.errors.length > 0;

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(formatReport(d));
      setCopied(true);
    } catch {
      Alert.alert('Could not copy', 'Please try again.');
    }
  };

  const addNote = () => {
    if (!text.trim()) return;
    saveNote(text);
    setText('');
    setSaved(true);
  };

  const askDelete = (p: Problem) =>
    Alert.alert('Remove this problem?', p.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => deleteProblem(p) },
    ]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: spacing.lg, paddingBottom: 56, gap: spacing.lg }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <View style={styles.head}>
          <Ionicons name={problems.length > 0 ? 'albums-outline' : 'checkmark-circle-outline'} size={26} color={problems.length > 0 ? colors.accent : colors.success} />
          <Text style={styles.title}>
            {problems.length > 0 ? `${problems.length} saved ${problems.length === 1 ? 'problem' : 'problems'}` : 'No problems saved'}
          </Text>
        </View>
        <Text style={styles.text}>
          Whatever goes wrong (a chapter that will not load or loads slowly, pictures that do not show or take long, an update check that fails,
          the phone running low on memory, the app closing on its own) is saved here so it can be fixed later. It stays on your phone. Tap
          “Copy the report” to send it.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.section}>Add a note</Text>
        <Text style={styles.text}>Noticed something wrong? Write it down; the app adds what it was doing just before.</Text>
        <TextInput
          value={text}
          onChangeText={(v) => {
            setText(v);
            if (saved) setSaved(false);
          }}
          placeholder="For example: Chapter 12 shows blank pages"
          placeholderTextColor={colors.textDim}
          multiline
          maxLength={200}
          style={styles.input}
        />
        <Button label={saved ? 'Saved' : 'Save the note'} icon={saved ? 'checkmark' : 'add-circle-outline'} onPress={addNote} disabled={text.trim().length === 0} />
      </View>

      {exit ? (
        <View style={styles.card}>
          <View style={styles.head}>
            <Ionicons name="warning-outline" size={22} color={colors.danger} />
            <Text style={[styles.title, { fontSize: 15 }]}>The app closed unexpectedly</Text>
          </View>
          <Text style={styles.text}>
            Noticed {clock(exit.noticedAt)}. It had started {clock(exit.startedAt)} (version {exit.version}) and was not closed in the normal way.
            Running out of memory is the most common reason, usually while reading a chapter with very large pictures.
          </Text>
          <Text style={styles.section}>What it was doing (oldest first)</Text>
          {exit.breadcrumbs.length === 0 ? (
            <Text style={styles.text}>Nothing was recorded.</Text>
          ) : (
            exit.breadcrumbs.map((b, i) => (
              <Text key={`${b.at}-${i}`} style={styles.crumb}>
                {new Date(b.at).toLocaleTimeString()}  {b.text}
              </Text>
            ))
          )}
        </View>
      ) : null}

      {problems.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          <Text style={styles.section}>Saved problems, newest first</Text>
          {problems.map((p) => (
            <View key={`${p.kind}-${p.firstAt}-${p.title}`} style={styles.card}>
              <View style={styles.head}>
                <Ionicons name={KIND_ICON[p.kind]} size={18} color={p.kind === 'note' ? colors.accent : colors.danger} />
                <Text style={styles.kind}>{problemKindLabel[p.kind]}</Text>
                {p.count > 1 ? <Text style={styles.count}>×{p.count}</Text> : null}
                <View style={{ flex: 1 }} />
                <Pressable onPress={() => askDelete(p)} hitSlop={10} accessibilityLabel="Remove this problem">
                  <Ionicons name="close" size={18} color={colors.textDim} />
                </Pressable>
              </View>
              <Text style={styles.problemTitle}>{p.title}</Text>
              {p.detail ? <Text style={styles.detail}>{p.detail}</Text> : null}
              <Text style={styles.when}>
                {clock(p.at)} · version {p.version}
                {p.count > 1 ? ` · first seen ${clock(p.firstAt)}` : ''}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <Button label={copied ? 'Copied' : 'Copy the report'} icon="copy-outline" onPress={copy} />
      {anything ? (
        <Button
          label="Clear everything"
          variant="secondary"
          icon="trash-outline"
          onPress={() =>
            Alert.alert('Clear all saved problems?', 'This removes everything shown here. It cannot be undone.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Clear', style: 'destructive', onPress: clearDiagnostics },
            ])
          }
        />
      ) : null}
    </ScrollView>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '800' },
  text: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  section: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 },
  crumb: { color: colors.text, fontSize: 12, lineHeight: 18 },
  input: {
    color: colors.text,
    fontSize: 15,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 10,
    minHeight: 70,
    textAlignVertical: 'top',
  },
  kind: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  count: { color: colors.accent, fontSize: 12, fontWeight: '800' },
  problemTitle: { color: colors.text, fontSize: 14, fontWeight: '700', lineHeight: 19 },
  detail: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  when: { color: colors.textDim, fontSize: 11 },
}));
