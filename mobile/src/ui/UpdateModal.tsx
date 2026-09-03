/**
 * "New version available" modal. Two flavors, driven by the same component:
 *  • soft → dismissible ("Later"), for regular releases
 *  • hard → non-dismissible ("Update in App Store" only), for forced updates
 * Palette + fonts match the rest of Bixi. Opens the store when tapped.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { fonts } from '@/theme';
import { Txt } from './primitives';
import type { UpdateMode } from '@/lib/appUpdate';
import { storeUrl } from '@/lib/appUpdate';

const BG_CARD = '#1e150c';
const CREAM = '#f5efe3';
const DIM = 'rgba(245,239,227,0.62)';
const FAINT = 'rgba(245,239,227,0.38)';
const ACCENT = '#f0895f';
const SURFACE_LINE = 'rgba(245,239,227,0.14)';

function SparkGift() {
  // A tiny gift-with-sparkles icon that matches the "sketched" style used on auth.
  return (
    <Svg width={44} height={44} viewBox="0 0 44 44">
      <Path d="M8 6 L9 9 L12 10 L9 11 L8 14 L7 11 L4 10 L7 9 Z" fill={ACCENT} opacity={0.85} />
      <Path d="M36 8 L36.7 10 L38.7 10.7 L36.7 11.4 L36 13.4 L35.3 11.4 L33.3 10.7 L35.3 10 Z" fill={CREAM} opacity={0.5} />
      <Circle cx={22} cy={26} r={12} stroke={ACCENT} strokeWidth={1.8} fill="none" />
      <Path d="M22 14 V38" stroke={ACCENT} strokeWidth={1.8} strokeLinecap="round" />
      <Path d="M10 26 H34" stroke={ACCENT} strokeWidth={1.8} strokeLinecap="round" />
      <Path d="M22 14 C 19 14 17 15.5 17 17.5 C 17 20 22 20 22 20 C 22 20 27 20 27 17.5 C 27 15.5 25 14 22 14 Z"
            stroke={ACCENT} strokeWidth={1.6} fill="none" strokeLinejoin="round" />
    </Svg>
  );
}

interface Props {
  visible: boolean;
  mode: UpdateMode;
  latestVersion: string;
  message: string | null;
  onDismiss: () => void; // no-op when mode === 'hard'
}

export function UpdateModal({ visible, mode, latestVersion, message, onDismiss }: Props) {
  if (mode === 'none') return null;
  const isHard = mode === 'hard';
  const openStore = () => { void Linking.openURL(storeUrl()).catch(() => {}); };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      // For hard updates, block Android back gesture; soft can be dismissed.
      onRequestClose={isHard ? () => {} : onDismiss}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <SparkGift />
          </View>

          <Txt style={styles.title}>
            {isHard ? `${latestVersion} is required` : `Bixi ${latestVersion} is here`}
          </Txt>

          <Txt style={styles.body}>
            {message ??
              (isHard
                ? 'This version has changes needed to keep Bixi running smoothly. Update to continue.'
                : 'A fresh coat with new touches and small fixes. Grab it whenever you have a moment.')}
          </Txt>

          <Pressable onPress={openStore} style={({ pressed }) => [styles.ctaWrap, pressed && styles.ctaPressed]}>
            <LinearGradient
              colors={['#f5a06d', '#e0703f', '#d05730']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.cta}
            >
              <Txt style={styles.ctaLabel}>Update in App Store</Txt>
              <Svg width={18} height={18} viewBox="0 0 24 24" style={styles.ctaArrow}>
                <Path d="M4 12 H18 M12 6 L18 12 L12 18" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </Svg>
            </LinearGradient>
          </Pressable>

          {!isHard ? (
            <Pressable onPress={onDismiss} hitSlop={10} style={styles.later}>
              <Txt style={styles.laterText}>Not now</Txt>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6,3,1,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  card: {
    alignSelf: 'stretch',
    backgroundColor: BG_CARD,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: SURFACE_LINE,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  iconWrap: {
    width: 72, height: 72, borderRadius: 22,
    backgroundColor: 'rgba(240,137,95,0.10)',
    borderWidth: 1, borderColor: 'rgba(240,137,95,0.28)',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontFamily: fonts.serifSemibold,
    fontSize: 22, lineHeight: 26,
    color: CREAM, textAlign: 'center',
    letterSpacing: -0.3,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 14.5, lineHeight: 21,
    color: DIM, textAlign: 'center',
    marginTop: 8, marginBottom: 22,
    maxWidth: '96%',
  },
  ctaWrap: {
    alignSelf: 'stretch',
    height: 52,
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: ACCENT,
    shadowOpacity: 0.4,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  ctaPressed: { transform: [{ scale: 0.99 }] },
  cta: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  ctaLabel: { fontFamily: fonts.sansBold, fontSize: 16, color: '#fff', letterSpacing: 0.2 },
  ctaArrow: { position: 'absolute', right: 20 },
  later: {
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  laterText: {
    fontFamily: fonts.sans,
    fontSize: 14,
    color: FAINT,
    letterSpacing: 0.2,
  },
});
