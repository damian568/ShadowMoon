/**
 * Choosing a profile photo: from the gallery or with the camera, cropped square, then shrunk to a small JPEG so it
 * can be saved with the profile in the account (see the photo limits in src/utils/profiles.ts).
 *
 * Before the phone is asked for access, ShadowMoon says what the access is used for. Every profile is asked for itself
 * (see src/store/photoConsent.ts): a profile that has not agreed yet is asked first, even when the phone already allows
 * the app. If the phone blocked the access earlier it cannot ask again, so the user is offered the settings instead.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';

import { grantConsent, readConsent } from '../store/photoConsent';
import { accessReason, type AccessKind } from './permissions';
import { photoFromBase64 } from './profiles';

export type PhotoSource = 'camera' | 'library';

/** The profile that is choosing a picture: its key (see spaceKey) for remembering its answer, and its name for the question. */
export interface PhotoFor {
  key: string;
  name: string;
}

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

const confirmReason = (kind: AccessKind, profileName: string) =>
  new Promise<boolean>((resolve) => {
    const { title, message } = accessReason(kind, profileName);
    Alert.alert(
      title,
      message,
      [
        { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });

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
 * Make sure ShadowMoon may use the camera or the photos. Resolves true when it may, false when the user chose not to
 * go on (or access is off and they were pointed to the settings). Rejects with a PhotoError when they refused it.
 */
async function ensureAccess(source: PhotoSource, who: PhotoFor): Promise<boolean> {
  const kind: AccessKind = source === 'camera' ? 'camera' : 'photos';
  const get = source === 'camera' ? ImagePicker.getCameraPermissionsAsync : ImagePicker.getMediaLibraryPermissionsAsync;
  const request = source === 'camera' ? ImagePicker.requestCameraPermissionsAsync : ImagePicker.requestMediaLibraryPermissionsAsync;

  let permission = await get();
  if (!permission.granted && !permission.canAskAgain) {
    offerSettings(kind); // refused for good earlier: only the phone's settings can change that
    return false;
  }

  // This profile has to agree itself, even when the phone already allows the app (another profile may have said yes).
  const agreed = (await readConsent(who.key))[kind];
  if (!agreed && !(await confirmReason(kind, who.name))) return false;

  if (!permission.granted) {
    permission = await request();
    if (!permission.granted) throw new PhotoError(kind === 'camera' ? 'Camera access was not allowed, so no photo can be taken.' : 'Photo access was not allowed, so no photo can be chosen.');
  }
  await grantConsent(who.key, kind);
  return true;
}

/**
 * Let the user pick or take a photo. Resolves to the photo, or null when they cancelled.
 * Rejects with a PhotoError (friendly text) when it cannot be done.
 */
export async function pickProfilePhoto(source: PhotoSource, who: PhotoFor): Promise<string | null> {
  try {
    if (!(await ensureAccess(source, who))) return null;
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
