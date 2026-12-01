import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { forgetAccount, useSavedAccounts } from '../store/accounts';
import { useAuth } from '../store/auth';
import { useScheme } from '../store/appearance';
import { useSwitchAccount } from '../sync/useSignOut';
import { colors, radius, spacing, themedStyles } from '../theme';
import { accountLabel, canSwitch, type SavedAccount } from '../utils/accounts';

/** True when more than one account is saved on this phone: that is when the Switch account button is shown. */
export function useCanSwitchAccount(): boolean {
  return canSwitch(useSavedAccounts());
}

/** The list of accounts saved on this phone. Tapping another account switches to it (see useSwitchAccount). */
export function SwitchAccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  useScheme();
  const auth = useAuth();
  const saved = useSavedAccounts();
  const switchTo = useSwitchAccount();
  const currentUid = auth.status === 'signedIn' ? auth.user?.uid : undefined;

  const pick = (account: SavedAccount) => {
    onClose();
    switchTo(account);
  };

  const forget = (account: SavedAccount) => {
    Alert.alert(
      `Remove ${accountLabel(account)} from this phone?`,
      'This only removes it from the list here. The account itself is not deleted, and you can sign in to it again any time.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void forgetAccount(account.uid) },
      ],
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* The sheet itself must not close when it is tapped. */}
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.title}>Switch account</Text>
          <Text style={styles.hint}>Accounts that have signed in on this phone. Switching asks for the password.</Text>
          <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
            {saved.map((a) => {
              const current = a.uid === currentUid;
              return (
                <View key={a.uid} style={styles.row}>
                  <Pressable
                    onPress={() => (current ? onClose() : pick(a))}
                    style={({ pressed }) => [styles.rowMain, pressed && { opacity: 0.7 }]}
                    accessibilityLabel={current ? `${accountLabel(a)}, signed in` : `Switch to ${accountLabel(a)}`}
                  >
                    <View style={[styles.avatar, current && { backgroundColor: colors.accentStrong }]}>
                      <Text style={styles.avatarText}>{[...accountLabel(a)][0]?.toUpperCase() ?? '?'}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name} numberOfLines={1}>{accountLabel(a)}</Text>
                      <Text style={styles.email} numberOfLines={1}>{a.email}</Text>
                    </View>
                    {current ? (
                      <View style={styles.badge}>
                        <Ionicons name="checkmark" size={12} color={colors.success} />
                        <Text style={styles.badgeText}>Signed in</Text>
                      </View>
                    ) : (
                      <Ionicons name="swap-horizontal-outline" size={20} color={colors.accent} />
                    )}
                  </Pressable>
                  {!current && (
                    <Pressable onPress={() => forget(a)} hitSlop={10} style={styles.remove} accessibilityLabel={`Remove ${accountLabel(a)} from this phone`}>
                      <Ionicons name="close-circle-outline" size={20} color={colors.textDim} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </ScrollView>
          <Pressable onPress={onClose} hitSlop={8} style={styles.cancel}>
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.sm,
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  hint: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  name: { color: colors.text, fontSize: 15, fontWeight: '700' },
  email: { color: colors.textMuted, fontSize: 13, marginTop: 1 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badgeText: { color: colors.success, fontSize: 12, fontWeight: '700' },
  remove: { paddingLeft: spacing.md, paddingVertical: spacing.md },
  cancel: { alignSelf: 'center', paddingTop: spacing.md },
  cancelText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
}));
