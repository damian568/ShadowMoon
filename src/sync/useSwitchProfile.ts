import { useCallback } from 'react';
import { Alert } from 'react-native';

import { useStableCallback } from '../store/library';
import { useProfiles } from '../store/profiles';
import { useSync } from './SyncProvider';
import { switchProfileSafely } from './switchProfile';

const askAboutUnsavedChanges = () =>
  new Promise<boolean>((resolve) => {
    Alert.alert(
      'Some changes are not saved',
      'The latest changes of this profile could not be saved to your account (are you offline?). If you switch now they will be lost. Switch anyway?',
      [
        { text: 'Stay here', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Switch anyway', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });

/**
 * Returns a function that opens another profile of the account. The open profile's changes are saved first, then the
 * phone shows the other profile's library, settings and look (the sync service swaps them in). Resolves true when the
 * switch happened.
 */
export function useSwitchProfile(): (id: string) => Promise<boolean> {
  const sync = useSync();
  const profiles = useProfiles();

  const run = useStableCallback(async (id: string): Promise<boolean> => {
    if (id === profiles.activeId) return false;
    try {
      const result = await switchProfileSafely({
        flush: sync.flush,
        confirmLoss: askAboutUnsavedChanges,
        select: () => profiles.select(id),
      });
      return result === 'switched';
    } catch (e) {
      Alert.alert('Could not switch profile', e instanceof Error ? e.message : 'Please try again.');
      return false;
    }
  });

  return useCallback((id: string) => run(id), [run]);
}
