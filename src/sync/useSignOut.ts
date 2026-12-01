import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '../store/auth';
import { useLibrary, useStableCallback } from '../store/library';
import { accountLabel, type SavedAccount } from '../utils/accounts';
import { useSync } from './SyncProvider';
import { signOutSafely, switchAccountSafely, type SignOutSteps } from './signout';

const askAboutUnsavedChanges = () =>
  new Promise<boolean>((resolve) => {
    Alert.alert(
      'Some changes are not saved',
      'Your latest changes could not be saved to your account (are you offline?). If you sign out now they will be lost. Sign out anyway?',
      [
        { text: 'Stay signed in', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Sign out anyway', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });

/** The real steps of signing out: save pending changes, sign out of the account, then reset this phone. */
function useSignOutSteps(): SignOutSteps {
  const auth = useAuth();
  const sync = useSync();
  const { resetAll } = useLibrary();
  return {
    flush: sync.flush,
    confirmLoss: askAboutUnsavedChanges,
    signOut: auth.signOut,
    reset: async () => {
      resetAll();
      try {
        await Image.clearDiskCache();
        await Image.clearMemoryCache();
      } catch {
        // The cache is only a convenience: a failure here must not stop the sign-out.
      }
    },
  };
}

/**
 * Returns a function that asks for confirmation and then signs out, resetting this phone to defaults.
 * The library and settings stay in the account and come back when you sign in again.
 */
export function useSignOut(): () => void {
  const steps = useSignOutSteps();

  const run = useStableCallback(async () => {
    try {
      await signOutSafely(steps);
    } catch (e) {
      Alert.alert('Could not sign out', e instanceof Error ? e.message : 'Please try again.');
    }
  });

  return useCallback(() => {
    Alert.alert(
      'Sign out?',
      'Your library and settings are removed from this phone. They stay saved in your account and come back when you sign in again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: () => {
            run();
          },
        },
      ],
    );
  }, [run]);
}

/**
 * Returns a function that switches to another saved account: after a confirmation it signs out of this one (resetting
 * this phone, exactly like Sign out) and opens the sign-in screen with the other account's email filled in, so only
 * the password has to be typed. No password is ever stored.
 */
export function useSwitchAccount(): (to: SavedAccount) => void {
  const steps = useSignOutSteps();

  const run = useStableCallback(async (to: SavedAccount) => {
    try {
      await switchAccountSafely(steps, () => router.push({ pathname: '/auth/login', params: { email: to.email } }));
    } catch (e) {
      Alert.alert('Could not switch account', e instanceof Error ? e.message : 'Please try again.');
    }
  });

  return useCallback(
    (to: SavedAccount) => {
      Alert.alert(
        `Switch to ${accountLabel(to)}?`,
        'You will be signed out of this account and your library and settings are removed from this phone (they stay saved in the account). Then sign in to the other account with its password.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Switch',
            onPress: () => {
              run(to);
            },
          },
        ],
      );
    },
    [run],
  );
}
