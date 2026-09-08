import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { StyleSheet, Text, View } from 'react-native';

/**
 * Sticky corner tag for OTA testing - lets you eyeball whether a device
 * actually picked up the latest push instead of guessing from a stale bundle.
 * The timestamp changes on every `eas update`, so it's the real freshness
 * signal even though the label itself is a fixed test marker.
 * Remove before shipping to real users.
 */
export function OtaWatermark() {
  const stamp = Updates.isEmbeddedLaunch
    ? 'embedded'
    : Updates.createdAt
      ? new Date(Updates.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : '?';
  const version = Constants.expoConfig?.version ?? '?';
  const channel = Updates.channel ?? 'dev';

  return (
    <View style={styles.wrap} pointerEvents="none">
      <Text style={styles.text}>{version} · {channel} · {stamp}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 54,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    zIndex: 9999,
  },
  text: {
    color: '#fff',
    fontSize: 10,
    fontFamily: 'IBMPlexMono_400Regular',
  },
});
