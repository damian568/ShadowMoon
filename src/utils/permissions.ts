/**
 * What the phone allows ShadowMoon to use for choosing a profile photo, in words the user understands.
 * Plain logic (no expo imports), so it can be tested. The phone asks for the access itself, once for the whole app.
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
 *  - ask:     never asked yet, the phone asks the first time;
 *  - blocked: the user said no in the phone (it can be turned on in the phone's settings).
 */
export type AccessState = 'allowed' | 'limited' | 'ask' | 'blocked';

/** What the phone itself allows the app. */
export function accessState(p: PermissionLike | null | undefined): AccessState | null {
  if (!p) return null; // not known yet
  if (p.granted) return p.accessPrivileges === 'limited' ? 'limited' : 'allowed';
  return p.status === 'undetermined' ? 'ask' : 'blocked';
}

const NAMES: Record<AccessKind, string> = { camera: 'Camera', photos: 'Photos' };

export function accessLabel(kind: AccessKind, state: AccessState): string {
  switch (state) {
    case 'allowed':
      return `${NAMES[kind]}: allowed`;
    case 'limited':
      return `${NAMES[kind]}: only the photos you pick`;
    case 'ask':
      return `${NAMES[kind]}: the phone asks the first time you use it`;
    case 'blocked':
      return `${NAMES[kind]}: not allowed`;
  }
}
