/** Whether the pretend update screen is shown when the app starts in Expo Go (on by default; see src/utils/appUpdate.ts). */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'shadowmoon:update-preview:v1';

export async function readUpdatePreview(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) !== 'off';
  } catch {
    return true;
  }
}

export async function writeUpdatePreview(on: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // only a convenience
  }
}
