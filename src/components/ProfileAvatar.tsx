import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useScheme } from '../store/appearance';
import { colors } from '../theme';
import { avatarColor, type Profile } from '../utils/profiles';

/** The round picture of a profile: its photo, else its chosen icon on its colour, else the first letter of its name. */
export function ProfileAvatar({ profile, size = 42, ring }: { profile: Pick<Profile, 'id' | 'name' | 'avatar' | 'photo'>; size?: number; ring?: boolean }) {
  useScheme();
  const { avatar, photo } = profile;
  if (photo) {
    return (
      <Image
        source={{ uri: photo }}
        style={[{ width: size, height: size, borderRadius: size / 2 }, ring && { borderWidth: 2, borderColor: colors.accent }]}
        contentFit="cover"
        accessibilityLabel={`Photo of ${profile.name}`}
      />
    );
  }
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
