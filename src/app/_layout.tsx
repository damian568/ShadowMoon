import { Image } from 'expo-image';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { AppState, View } from 'react-native';

import { ErrorBoundary } from '../components/ErrorBoundary';
import { UpdateOverlay } from '../components/UpdateOverlay';
import { AppearanceProvider, useScheme } from '../store/appearance';
import { releaseMemory } from '../providers';
import { AuthProvider } from '../store/auth';
import { installErrorHandlers, note, reportProblem, startDiagnostics } from '../store/diagnostics';
import { LibraryProvider } from '../store/library';
import { ProfilesProvider } from '../store/profiles';
import { UpdatesProvider } from '../store/updates';
import { SyncProvider } from '../sync/SyncProvider';
import { colors } from '../theme';

// Noted from the very start, so even an error while the app opens is recorded (see Settings → Diagnostics).
installErrorHandlers();
void startDiagnostics();

/** Notes which screen is open, for Settings → Diagnostics. */
function ScreenTracker() {
  const pathname = usePathname();
  useEffect(() => {
    note(`screen ${pathname}`);
  }, [pathname]);
  return null;
}

/** When the phone says it is short of memory, let go of what can be fetched again (kept pages and decoded pictures). */
function MemoryGuard() {
  useEffect(() => {
    const subscription = AppState.addEventListener('memoryWarning', () => {
      note('the phone reported low memory');
      reportProblem('memory', 'The phone reported low memory', 'The app let go of kept pages and pictures. If the app closes soon after, running out of memory is the likely cause; see what was open just before.');
      releaseMemory();
      void Image.clearMemoryCache();
    });
    return () => subscription.remove();
  }, []);
  return null;
}

export default function RootLayout() {
  return (
    <ErrorBoundary>
    <AuthProvider>
      <LibraryProvider>
        <AppearanceProvider>
          <ProfilesProvider>
            <SyncProvider>
              <UpdatesProvider>
                <ThemedNavigator />
              </UpdatesProvider>
            </SyncProvider>
          </ProfilesProvider>
        </AppearanceProvider>
      </LibraryProvider>
    </AuthProvider>
    </ErrorBoundary>
  );
}

/** The navigator and its colours; it re-renders when the Dark/Light setting changes. */
function ThemedNavigator() {
  const scheme = useScheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      background: colors.bg,
      card: colors.bg,
      text: colors.text,
      border: colors.border,
      notification: colors.danger,
    },
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ThemeProvider value={theme}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.bg },
            headerTintColor: colors.text,
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.bg },
            headerBackButtonDisplayMode: 'minimal',
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="manga/[id]" options={{ title: '', headerTransparent: true }} />
          <Stack.Screen name="anime/[id]" options={{ title: '', headerTransparent: true }} />
          <Stack.Screen
            name="reader/[chapterId]"
            options={{ headerShown: false, animation: 'fade', gestureEnabled: true }}
          />
          <Stack.Screen name="profile" options={{ title: 'Account' }} />
          <Stack.Screen name="diagnostics" options={{ title: 'Diagnostics' }} />
          <Stack.Screen name="switch-source" options={{ title: 'Switch source' }} />
          <Stack.Screen name="account-settings" options={{ title: 'Account settings' }} />
          <Stack.Screen name="profiles" options={{ title: 'Profiles' }} />
          <Stack.Screen name="app-update" options={{ title: 'App updates' }} />
          <Stack.Screen name="auth/login" options={{ title: 'Sign in', presentation: 'modal' }} />
          <Stack.Screen name="auth/register" options={{ title: 'Create account', presentation: 'modal' }} />
        </Stack>
        {/* When a new version is found at start-up, this covers the app with a download screen and a progress bar. */}
        <UpdateOverlay />
        <ScreenTracker />
        <MemoryGuard />
      </ThemeProvider>
    </View>
  );
}
