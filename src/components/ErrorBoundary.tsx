import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { recordError } from '../store/diagnostics';

/**
 * Catches a mistake made while drawing a screen, so the app shows a message with a way out instead of closing.
 * (It cannot catch the phone running out of memory or a native crash: those are found through Settings → Diagnostics.)
 * It uses fixed colours, because the theme itself may be what failed.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null; copied: boolean }> {
  state = { error: null as Error | null, copied: false };

  static getDerivedStateFromError(error: Error) {
    return { error, copied: false };
  }

  componentDidCatch(error: Error) {
    recordError(error, false);
  }

  private restart = async () => {
    try {
      if (Updates.isEnabled) {
        await Updates.reloadAsync();
        return;
      }
    } catch {
      // fall through to simply trying again
    }
    this.setState({ error: null, copied: false });
  };

  private copy = async () => {
    const e = this.state.error;
    if (!e) return;
    try {
      await Clipboard.setStringAsync(`${e.message}\n${(e.stack ?? '').split('\n').slice(0, 10).join('\n')}`);
      this.setState({ copied: true });
    } catch {
      // nothing to do
    }
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    return (
      <View style={styles.root}>
        <Ionicons name="alert-circle-outline" size={56} color="#B9A8FF" />
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.text}>ShadowMoon hit a problem and stopped this screen. Your library is safe.</Text>
        <ScrollView style={styles.box} contentContainerStyle={{ padding: 12 }}>
          <Text style={styles.detail}>{error.message}</Text>
        </ScrollView>
        <Pressable onPress={this.restart} style={styles.primary} accessibilityRole="button">
          <Text style={styles.primaryText}>{Updates.isEnabled ? 'Restart the app' : 'Try again'}</Text>
        </Pressable>
        <Pressable onPress={this.copy} hitSlop={10} style={{ marginTop: 14 }}>
          <Text style={styles.link}>{copied ? 'Copied' : 'Copy the details'}</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0A14', alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
  title: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  text: { color: '#A9A6C4', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  box: { maxHeight: 140, alignSelf: 'stretch', backgroundColor: '#15152A', borderRadius: 12 },
  detail: { color: '#C9C6E0', fontSize: 12, lineHeight: 17 },
  primary: { alignSelf: 'stretch', height: 48, borderRadius: 12, backgroundColor: '#6C4DFF', alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  link: { color: '#B9A8FF', fontSize: 14, fontWeight: '600' },
});
