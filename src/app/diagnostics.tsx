import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '../components/ui';
import { useScheme } from '../store/appearance';
import { clearDiagnostics, useDiagnostics } from '../store/diagnostics';
import { colors, radius, spacing, themedStyles } from '../theme';
import { formatReport } from '../utils/diagnostics';

const clock = (t: number) => new Date(t).toLocaleString();

/**
 * Settings → Diagnostics: if the app closed on its own, what it was doing. A crash that ends the app leaves no message,
 * so the app notes its last actions on the phone (nothing is sent anywhere) and shows them here the next time it opens.
 */
export default function DiagnosticsScreen() {
  useScheme();
  const d = useDiagnostics();
  const [copied, setCopied] = useState(false);
  const exit = d.lastUnexpectedExit;

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(formatReport(d));
      setCopied(true);
    } catch {
      Alert.alert('Could not copy', 'Please try again.');
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: spacing.lg, paddingBottom: 56, gap: spacing.lg }}>
      <View style={styles.card}>
        <View style={styles.head}>
          <Ionicons name={exit ? 'warning-outline' : 'checkmark-circle-outline'} size={26} color={exit ? colors.danger : colors.success} />
          <Text style={styles.title}>{exit ? 'The app closed unexpectedly' : 'No unexpected closing recorded'}</Text>
        </View>
        {exit ? (
          <Text style={styles.text}>
            Noticed {clock(exit.noticedAt)}. The app had started {clock(exit.startedAt)} (version {exit.version}) and was not closed in the
            normal way. Running out of memory is the most common reason, usually while reading a chapter with very large pictures.
          </Text>
        ) : (
          <Text style={styles.text}>
            If the app closes on its own, open this screen afterwards: it shows what the app was doing just before. Nothing leaves your phone.
          </Text>
        )}
      </View>

      {exit ? (
        <View style={styles.card}>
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

      {d.errors.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.section}>Recent errors</Text>
          {d.errors.map((e, i) => (
            <View key={`${e.at}-${i}`} style={{ gap: 2 }}>
              <Text style={styles.crumb}>
                {clock(e.at)}
                {e.fatal ? ' · closed the app' : ''}
              </Text>
              <Text style={styles.errorText}>{e.message}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <Button label={copied ? 'Copied' : 'Copy the report'} icon="copy-outline" onPress={copy} />
      {exit || d.errors.length > 0 ? (
        <Button
          label="Clear"
          variant="secondary"
          icon="trash-outline"
          onPress={() =>
            Alert.alert('Clear the report?', 'This only removes the record shown here.', [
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
  errorText: { color: colors.danger, fontSize: 12, lineHeight: 17 },
}));
