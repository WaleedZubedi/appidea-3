/**
 * BixiLoader - the warm "waking Bixi up" screen shown while the app finishes
 * booting (auth restore + first server sync). It keeps the splash art on screen
 * so the hand-off from the native splash is seamless, then fades cute little
 * status lines over it while the user waits.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts } from '@/theme';

const CREAM = '#f5efe3';
const LEAF = '#a8ec8e';
const BG = '#140800';

// keep these gentle + em-dash-free; one shows at a time, on a soft rotation
const MESSAGES = [
  'Bixi was napping, brushing the sleep off his leaves',
  'Fluffing the moss and tidying his little shell',
  'Warming up the nightlight, just for you two',
  'Watering the tiny sprout on his head',
  'Straightening the cozy blanket on the couch',
  'Counting the stars outside the window',
  'Peeking around for the note you left',
  'Putting the kettle on for two',
  'Bixi heard you are back, wiggling over now',
];

export function BixiLoader() {
  const insets = useSafeAreaInsets();
  // random starting line, then a random (non-repeating) line each rotation
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * MESSAGES.length));
  const fade = useRef(new Animated.Value(0)).current;
  const d0 = useRef(new Animated.Value(0)).current;
  const d1 = useRef(new Animated.Value(0)).current;
  const d2 = useRef(new Animated.Value(0)).current;

  // fade the first line in, then cross-fade to the next every couple seconds
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 400, useNativeDriver: true }).start();
    const t = setInterval(() => {
      Animated.timing(fade, { toValue: 0, duration: 280, useNativeDriver: true }).start(() => {
        setIdx((i) => {
          let n = Math.floor(Math.random() * MESSAGES.length);
          if (n === i) n = (n + 1) % MESSAGES.length; // avoid an immediate repeat
          return n;
        });
        Animated.timing(fade, { toValue: 1, duration: 280, useNativeDriver: true }).start();
      });
    }, 2400);
    return () => clearInterval(t);
  }, [fade]);

  // three little breathing dots, gently staggered
  useEffect(() => {
    const dots = [d0, d1, d2];
    const loops = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 200),
          Animated.timing(d, { toValue: 1, duration: 520, useNativeDriver: true }),
          Animated.timing(d, { toValue: 0, duration: 520, useNativeDriver: true }),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [d0, d1, d2]);

  const dotStyle = (d: Animated.Value) => ({
    opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }),
    transform: [{ scale: d.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
  });

  return (
    <View style={styles.fill}>
      <Image
        source={require('../../assets/images/splash.png')}
        style={styles.bg}
        resizeMode="cover"
      />
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 48 }]}>
        <View style={styles.dots}>
          <Animated.View style={[styles.dot, dotStyle(d0)]} />
          <Animated.View style={[styles.dot, dotStyle(d1)]} />
          <Animated.View style={[styles.dot, dotStyle(d2)]} />
        </View>
        <Animated.Text style={[styles.msg, { opacity: fade }]} numberOfLines={2}>
          {MESSAGES[idx]}
        </Animated.Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: BG },
  bg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', paddingHorizontal: 40 },
  dots: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  dot: { width: 5.5, height: 5.5, borderRadius: 3, backgroundColor: LEAF },
  msg: {
    fontFamily: fonts.sans, fontSize: 13, color: CREAM, textAlign: 'center', lineHeight: 18,
    letterSpacing: 0.2,
    textShadowColor: 'rgba(0,0,0,0.85)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 8,
  },
});
