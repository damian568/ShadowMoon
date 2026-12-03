/**
 * Choosing a profile photo: from the gallery or with the camera, cropped square, then shrunk to a small JPEG so it
 * can be saved with the profile in the account (see the photo limits in src/utils/profiles.ts).
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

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

/**
 * Let the user pick or take a photo. Resolves to the photo, or null when they cancelled.
 * Rejects with a PhotoError (friendly text) when it cannot be done.
 */
export async function pickProfilePhoto(source: PhotoSource): Promise<string | null> {
  try {
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        throw new PhotoError(
          permission.canAskAgain
            ? 'ShadowMoon needs camera access to take a photo.'
            : 'Camera access is turned off. Turn it on for ShadowMoon in your phone settings.',
        );
      }
    }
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
