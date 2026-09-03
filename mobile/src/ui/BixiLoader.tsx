/**
 * BixiLoader - shown while the app finishes booting. Now just the splash art
 * (no rotating messages, no breathing dots) so the hand-off from the native
 * splash to the JS loader is seamless and visually quiet.
 */
import { Image, StyleSheet, View } from 'react-native';

const BG = '#140800';

export function BixiLoader() {
  return (
    <View style={styles.fill}>
      <Image
        source={require('../../assets/images/splash.png')}
        style={styles.bg}
        resizeMode="cover"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: BG },
  bg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
});
