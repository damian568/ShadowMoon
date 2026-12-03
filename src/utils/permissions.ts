/**
 * What the phone allows ShadowMoon to use for choosing a profile photo, in words the user understands.
 * Plain logic (no expo imports), so it can be tested.
 *
 * The phone's permission belongs to the whole app, but every profile is asked for itself: a profile that has not
 * agreed yet is asked first, even when another profile already allowed it (see src/store/photoConsent.ts).
 */
export type AccessKind = 'camera' | 'photos';

/** The part of an expo-image-picker permission answer that is needed here. */
export interface PermissionLike {
  granted: boolean;
  canAskAgain: boolean;
  /** 'granted' | 'denied' | 'undetermined' */
  status: string;
  /** iOS only, for photos: 'all' | 'limited' | 'none'. */
  accessPrivileges?: string;
}

/**
 *  - allowed: can be used;
 *  - limited: photos only, the ones the user picked (iOS "Select Photos");
 *  - ask:     not agreed to yet, ShadowMoon asks the first time;
 *  - blocked: the user said no in the phone (it can be turned on in the phone's settings).
 */
export type AccessState = 'allowed' | 'limited' | 'ask' | 'blocked';

/** What the phone itself allows the app. */
export function accessState(p: PermissionLike | null | undefined): AccessState | null {
  if (!p) return null; // not known yet
  if (p.granted) return p.accessPrivileges === 'limited' ? 'limited' : 'allowed';
  return p.status === 'undetermined' ? 'ask' : 'blocked';
}

/**
 * What it means for ONE profile: the phone must allow it and the profile must have agreed. A profile that has not
 * agreed is asked first, whatever the phone says (unless the phone has blocked it, which only the settings can undo).
 */
export function profileAccessState(phone: AccessState | null, profileAgreed: boolean): AccessState | null {
  if (phone === null) return null;
  if (phone === 'blocked') return 'blocked';
  return profileAgreed ? phone : 'ask';
}

const NAMES: Record<AccessKind, string> = { camera: 'Camera', photos: 'Photos' };

export function accessLabel(kind: AccessKind, state: AccessState): string {
  switch (state) {
    case 'allowed':
      return `${NAMES[kind]}: allowed`;
    case 'limited':
      return `${NAMES[kind]}: only the photos you pick`;
    case 'ask':
      return `${NAMES[kind]}: this profile asks first`;
    case 'blocked':
      return `${NAMES[kind]}: not allowed`;
  }
}

/** What ShadowMoon uses the access for, shown before the phone asks. `profileName` is the profile that is asking. */
export function accessReason(kind: AccessKind, profileName: string): { title: string; message: string } {
  if (kind === 'camera') {
    return {
      title: `Allow the camera for “${profileName}”?`,
      message:
        'ShadowMoon uses the camera only to take the profile picture of this profile. The photo is made small and saved to this profile in your account. It is not added to your phone’s gallery, and nothing else is recorded. Every profile is asked for itself.',
    };
  }
  return {
    title: `Allow photos for “${profileName}”?`,
    message:
      'ShadowMoon uses your photos only so you can choose one as the profile picture of this profile. It reads just the photo you pick. The phone may let you share all photos or only selected ones. The picked photo is made small and saved to this profile in your account. Every profile is asked for itself.',
  };
}
