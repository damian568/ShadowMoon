/**
 * Choosing a profile photo: from the gallery or with the camera, cropped square, then shrunk to a small JPEG so it
 * can be saved with the profile in the account (see the photo limits in src/utils/profiles.ts).
 *
 * Access to the camera and the photos is asked by the phone itself (its own box, with its own choices such as
 * "Select Photos"). If the phone blocked it earlier it cannot ask again, so the user is offered the settings instead.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';

import type { AccessKind } from './permissions';
import { photoFromBase64 } from './profiles';

export type PhotoSource = 'camera' | 'library';

/** An error whose message can be shown to the user as it is. */
export class PhotoError extends Error {}

/** Width of the saved photo. It is shown at most about 84 points wide, so this is sharp enough on any screen. */
const PHOTO_WIDTH = 256;
/** Tried in turn until the photo is small enough to keep. */
const QUALITIES = [0.6, 0.4, 0.25];

async function shrink(uri: string): Promise<string> {
  for (const quality of QUALITIES) {
    const context = ImageManipulator.manipulate(uri);
    context.resize({ width: PHOTO_WIDTH });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: quality, base64: true });
    const photo = photoFromBase64(saved.base64);
    if (photo) return photo;
  }
  throw new PhotoError('This photo is too big to use. Try another one.');
}

const offerSettings = (kind: AccessKind) =>
  Alert.alert(
    kind === 'camera' ? 'Camera access is off' : 'Photo access is off',
    kind === 'camera'
      ? 'To take a profile picture, allow ShadowMoon to use the camera in your phone’s settings.'
      : 'To choose a profile picture, allow ShadowMoon to use your photos in your phone’s settings.',
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open settings', onPress: () => void Linking.openSettings() },
    ],
  );

/**
 * Make sure the phone lets ShadowMoon use the camera or the photos, asking with the phone's own box when it never
 * has been asked. Resolves true when it may, false when access is off (the user is pointed to the settings).
 * Rejects with a PhotoError when the user refuses in the phone's box.
 */
async function ensureAccess(source: PhotoSource): Promise<boolean> {
  const kind: AccessKind = source === 'camera' ? 'camera' : 'photos';
  const get = source === 'camera' ? ImagePicker.getCameraPermissionsAsync : ImagePicker.getMediaLibraryPermissionsAsync;
  const request = source === 'camera' ? ImagePicker.requestCameraPermissionsAsync : ImagePicker.requestMediaLibraryPermissionsAsync;

  let permission = await get();
  if (permission.granted) return true;
  if (!permission.canAskAgain) {
    offerSettings(kind); // refused for good earlier: only the phone's settings can change that
    return false;
  }
  permission = await request(); // the phone's own box
  if (permission.granted) return true;
  throw new PhotoError(
    kind === 'camera' ? 'Camera access was not allowed, so no photo can be taken.' : 'Photo access was not allowed, so no photo can be chosen.',
  );
}

/**
 * Let the user pick or take a photo. Resolves to the photo, or null when they cancelled.
 * Rejects with a PhotoError (friendly text) when it cannot be done.
 */
export async function pickProfilePhoto(source: PhotoSource): Promise<string | null> {
  try {
    if (!(await ensureAccess(source))) return null;
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 };
    const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? undefined : result.assets?.[0];
    if (!asset) return null;
    return await shrink(asset.uri);
  } catch (e) {
    if (e instanceof PhotoError) throw e;
    throw new PhotoError(source === 'camera' ? 'Could not use the camera. Please try again.' : 'Could not open the gallery. Please try again.');
  }
}
