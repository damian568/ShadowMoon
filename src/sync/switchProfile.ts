/**
 * Switching profile swaps the library on the phone for another profile's, so the open profile's unsaved changes must
 * not be lost: they are uploaded first (or the user is asked when that is not possible, for example when offline).
 * Pure logic (no React, no Firebase) so it can be tested; see src/sync/useSwitchProfile.ts for the screen side.
 */
export interface SwitchProfileSteps {
  /** Upload pending changes of the open profile. Resolves true when nothing unsaved remains. */
  flush: () => Promise<boolean>;
  /** Ask whether to switch even though some changes could not be saved. */
  confirmLoss: () => Promise<boolean>;
  /** Open the other profile. */
  select: () => void;
}

export type SwitchProfileResult = 'switched' | 'cancelled';

export async function switchProfileSafely(steps: SwitchProfileSteps): Promise<SwitchProfileResult> {
  let saved = false;
  try {
    saved = await steps.flush();
  } catch {
    saved = false;
  }
  if (!saved && !(await steps.confirmLoss())) return 'cancelled';
  steps.select();
  return 'switched';
}
