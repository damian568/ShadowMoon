import AsyncStorage from '@react-native-async-storage/async-storage';

import { _resetSavedAccounts, forgetAccount, getSavedAccounts, loadSavedAccounts, rememberAccount } from '../store/accounts';
import { switchAccountSafely, type SignOutSteps } from '../sync/signout';

// The saved accounts live in AsyncStorage, which has no native module under Jest.
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

describe('switchAccountSafely', () => {
  const steps = (over: Partial<SignOutSteps> = {}) => {
    const calls: string[] = [];
    const s: SignOutSteps = {
      flush: jest.fn(async () => {
        calls.push('flush');
        return true;
      }),
      confirmLoss: jest.fn(async () => {
        calls.push('confirm');
        return true;
      }),
      signOut: jest.fn(async () => {
        calls.push('signOut');
      }),
      reset: jest.fn(() => {
        calls.push('reset');
      }),
      ...over,
    };
    return { s, calls };
  };

  it('signs out (saving first, then resetting) and only then opens the sign-in screen', async () => {
    const { s, calls } = steps();
    const open = jest.fn(() => calls.push('open'));
    await expect(switchAccountSafely(s, open)).resolves.toBe('signed-out');
    expect(calls).toEqual(['flush', 'signOut', 'reset', 'open']);
  });

  it('does not open the sign-in screen, or sign out, when the user stays because changes are unsaved', async () => {
    const { s } = steps({ flush: jest.fn(async () => false), confirmLoss: jest.fn(async () => false) });
    const open = jest.fn();
    await expect(switchAccountSafely(s, open)).resolves.toBe('cancelled');
    expect(s.signOut).not.toHaveBeenCalled();
    expect(s.reset).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('switches anyway when the user accepts losing unsaved changes', async () => {
    const { s } = steps({ flush: jest.fn(async () => false), confirmLoss: jest.fn(async () => true) });
    const open = jest.fn();
    await expect(switchAccountSafely(s, open)).resolves.toBe('signed-out');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('changes nothing and does not open sign-in when signing out fails', async () => {
    const { s } = steps({ signOut: jest.fn(async () => Promise.reject(new Error('offline'))) });
    const open = jest.fn();
    await expect(switchAccountSafely(s, open)).rejects.toThrow('offline');
    expect(s.reset).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('remembered accounts on the phone', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    _resetSavedAccounts();
  });

  it('remembers an account that signs in, and keeps it after the app is restarted', async () => {
    await rememberAccount({ uid: 'a', email: 'a@example.com', displayName: 'Ann' });
    expect(getSavedAccounts().map((x) => x.uid)).toEqual(['a']);

    _resetSavedAccounts(); // a fresh start of the app: memory is empty, storage is not
    await loadSavedAccounts();
    expect(getSavedAccounts()).toMatchObject([{ uid: 'a', email: 'a@example.com', displayName: 'Ann' }]);
  });

  it('keeps every account that has signed in, newest first, without duplicates', async () => {
    await rememberAccount({ uid: 'a', email: 'a@example.com', displayName: null });
    await rememberAccount({ uid: 'b', email: 'b@example.com', displayName: null });
    await rememberAccount({ uid: 'a', email: 'a@example.com', displayName: 'Ann' });
    expect(getSavedAccounts().map((x) => x.uid)).toEqual(['a', 'b']);
    expect(getSavedAccounts()[0].displayName).toBe('Ann');
  });

  it('forgets an account when asked, and that stays forgotten after a restart', async () => {
    await rememberAccount({ uid: 'a', email: 'a@example.com', displayName: null });
    await rememberAccount({ uid: 'b', email: 'b@example.com', displayName: null });
    await forgetAccount('a');
    expect(getSavedAccounts().map((x) => x.uid)).toEqual(['b']);

    _resetSavedAccounts();
    await loadSavedAccounts();
    expect(getSavedAccounts().map((x) => x.uid)).toEqual(['b']);
  });

  it('never writes a password or token to storage', async () => {
    await rememberAccount({ uid: 'a', email: 'a@example.com', displayName: 'Ann' });
    const raw = (await AsyncStorage.getItem('shadowmoon:accounts:v1')) ?? '';
    expect(Object.keys(JSON.parse(raw)[0]).sort()).toEqual(['displayName', 'email', 'lastUsedAt', 'uid']);
    expect(raw.toLowerCase()).not.toContain('password');
  });

  it('survives a broken value in storage', async () => {
    await AsyncStorage.setItem('shadowmoon:accounts:v1', '{oops');
    await loadSavedAccounts();
    expect(getSavedAccounts()).toEqual([]);
    await rememberAccount({ uid: 'a', email: 'a@example.com', displayName: null });
    expect(getSavedAccounts()).toHaveLength(1);
  });
});
