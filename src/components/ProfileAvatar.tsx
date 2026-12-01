import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useScheme } from '../store/appearance';
import { colors } from '../theme';
import { avatarColor, type Profile } from '../utils/profiles';

/** The round picture of a profile: its chosen icon on its colour, or the first letter of its name when none was chosen. */
export function ProfileAvatar({ profile, size = 42, ring }: { profile: Pick<Profile, 'id' | 'name' | 'avatar'>; size?: number; ring?: boolean }) {
  useScheme();
  const { avatar } = profile;
  return (
    <View
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: avatar?.color ?? avatarColor(profile.id) },
        ring && { borderWidth: 2, borderColor: colors.accent },
      ]}
    >
      {avatar ? (
        <Ionicons name={avatar.icon} size={Math.round(size * 0.52)} color="#fff" />
      ) : (
        <Text style={[styles.letter, { fontSize: Math.round(size * 0.43) }]}>{[...profile.name][0]?.toUpperCase() ?? '?'}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center' },
  letter: { color: '#fff', fontWeight: '800' },
});
