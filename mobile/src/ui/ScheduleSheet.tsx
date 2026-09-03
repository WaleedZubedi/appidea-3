/**
 * "This week's cares" — a compact centered CARD (not full-screen), with the
 * warm leaf bloom + Bixi poster anchor + hairline-divided columns the earlier
 * design had, just sized to fit inside a floating card ~340pt wide.
 *
 * Callers build the tile lists so this stays presentational and can be
 * opened from Home (with "don't show again") or from You (without).
 */
import { BlurView } from '@/ui/BlurShim';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { MotiView } from 'moti';
import { X } from 'phosphor-react-native';
import { useMemo, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { fonts } from '@/theme';
import { tapHaptic } from '@/lib/haptics';

const CREAM = '#f5efe3';
const DIM = 'rgba(245,239,227,0.62)';
const FAINT = 'rgba(245,239,227,0.44)';
const LINE = 'rgba(245,239,227,0.11)';
const LEAF = '#7fc07a';
const CARD_DARK = '#1c130b';   // warm dark card body
const CTA_DARK = '#2a1c10';    // slightly lifted for the Understood button

// Skin-aware still poster for the avatar anchor. Falls back to the base idle
// poster for skins without a dedicated file (radiant, legend).
const POSTERS: Record<string, number> = {
  original: require('../../assets/bixi/idle_poster.jpg'),
  little: require('../../assets/bixi/lil_idle_poster.jpg'),
  upgraded: require('../../assets/bixi/up_idle_poster.jpg'),
};
const DEFAULT_POSTER = POSTERS.original;

export type ScheduleTile = { key: string; label: string; tint: string; icon: ReactNode };

export function ScheduleSheet({
  visible,
  bixiName,
  bixiStyle,
  partnerName,
  mine,
  theirs,
  daysUntilRotation,
  onClose,
  onDontShowAgain,
}: {
  visible: boolean;
  bixiName: string;
  bixiStyle?: string;
  partnerName: string;
  mine: ScheduleTile[];
  theirs: ScheduleTile[];
  daysUntilRotation: number;
  onClose: () => void;
  /** if provided, shows a quiet "don't show this again" link under the CTA */
  onDontShowAgain?: () => void;
}) {
  const daysLabel = useMemo(() => {
    const n = Math.max(0, Math.round(daysUntilRotation));
    if (n <= 0) return 'reshuffles today';
    if (n === 1) return 'reshuffles tomorrow';
    return `reshuffles in ${n} days`;
  }, [daysUntilRotation]);

  const poster = (bixiStyle && POSTERS[bixiStyle]) || DEFAULT_POSTER;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.scrim}>
        {/* dark blur backdrop with a tap-anywhere-to-close catcher */}
        <BlurView intensity={26} tint="dark" style={StyleSheet.absoluteFill} />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        {/* the card itself — the design you liked, just sized as a floating
            card instead of full-screen */}
        <MotiView
          from={{ opacity: 0, scale: 0.93, translateY: 10 }}
          animate={{ opacity: 1, scale: 1, translateY: 0 }}
          transition={{ type: 'spring', damping: 18, stiffness: 220 }}
          style={styles.card}
        >
          {/* soft leaf bloom behind the avatar — the same warm wash the
              previous version had, contained inside the card */}
          <LinearGradient
            colors={[LEAF + '2a', 'transparent']}
            style={styles.bloom}
            pointerEvents="none"
          />

          <Pressable
            hitSlop={12}
            onPress={() => { tapHaptic(); onClose(); }}
            style={styles.closeBtn}
          >
            <X size={14} color={CREAM} weight="bold" />
          </Pressable>

          {/* Bixi avatar (skin-aware still, kept small so the card breathes) */}
          <MotiView
            from={{ opacity: 0, scale: 0.86 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: 'spring', damping: 14, stiffness: 220 }}
            style={styles.avatarWrap}
          >
            <View style={styles.avatarRing}>
              <Image
                source={poster}
                style={styles.avatar}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            </View>
          </MotiView>

          {/* Title + sub */}
          <MotiView
            from={{ opacity: 0, translateY: 4 }}
            animate={{ opacity: 1, translateY: 0 }}
            transition={{ type: 'timing', duration: 260, delay: 60 }}
            style={styles.header}
          >
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              This week with {bixiName}
            </Text>
            <Text style={styles.sub} numberOfLines={3}>
              Unique tasks for you and {partnerName}. Bixi needs them all.
            </Text>
          </MotiView>

          {/* Two hairline-divided columns */}
          <MotiView
            from={{ opacity: 0, translateY: 8 }}
            animate={{ opacity: 1, translateY: 0 }}
            transition={{ type: 'spring', damping: 20, stiffness: 200, delay: 120 }}
            style={styles.grid}
          >
            <Column heading="YOU" tiles={mine} side="left" />
            <View style={styles.divider} />
            <Column heading={partnerName.toUpperCase()} tiles={theirs} side="right" />
          </MotiView>

          <Text style={styles.rotate}>{daysLabel}</Text>

          {/* dark Understood button so it blends with the card body */}
          <Pressable
            onPress={() => { tapHaptic(); onClose(); }}
            style={({ pressed }) => [styles.cta, pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] }]}
          >
            <Text style={styles.ctaTxt}>Understood</Text>
          </Pressable>

          {onDontShowAgain ? (
            <Pressable
              hitSlop={10}
              onPress={() => { tapHaptic(); onDontShowAgain(); }}
              style={styles.dontShowBtn}
            >
              <Text style={styles.dontShowTxt}>don’t show this again</Text>
            </Pressable>
          ) : null}
        </MotiView>
      </View>
    </Modal>
  );
}

function Column({ heading, tiles, side }: { heading: string; tiles: ScheduleTile[]; side: 'left' | 'right' }) {
  return (
    <View style={styles.col}>
      <Text style={styles.colHead} numberOfLines={1}>{heading}</Text>
      {tiles.length === 0 ? (
        <Text style={styles.emptyTxt}>—</Text>
      ) : (
        tiles.map((t, i) => (
          <MotiView
            key={`${heading}-${t.key}`}
            from={{ opacity: 0, translateX: side === 'left' ? -6 : 6 }}
            animate={{ opacity: 1, translateX: 0 }}
            transition={{ type: 'timing', duration: 220, delay: 160 + 45 * i }}
            style={styles.row}
          >
            <View style={[styles.rowIcon, { borderColor: t.tint + '55', backgroundColor: t.tint + '14' }]}>
              {t.icon}
            </View>
            <Text style={styles.rowLabel} numberOfLines={1}>{t.label}</Text>
          </MotiView>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1, backgroundColor: 'rgba(6,4,2,0.5)',
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 20,
  },
  // centered floating card — flexes to screen width up to 340pt
  card: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 340,
    backgroundColor: CARD_DARK,
    borderRadius: 24,
    borderWidth: 1, borderColor: LINE,
    paddingHorizontal: 22, paddingTop: 20, paddingBottom: 18,
    overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 28, shadowOffset: { width: 0, height: 14 },
  },
  bloom: {
    position: 'absolute', top: 0, left: 0, right: 0, height: 180,
  },

  closeBtn: {
    position: 'absolute', top: 10, right: 10, zIndex: 10,
    width: 28, height: 28, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(245,239,227,0.08)',
    borderWidth: 1, borderColor: LINE,
  },

  avatarWrap: { alignItems: 'center', marginTop: 2, marginBottom: 4 },
  avatarRing: {
    width: 64, height: 64, borderRadius: 32, padding: 3,
    backgroundColor: 'rgba(127,192,122,0.18)',
    borderWidth: 1, borderColor: 'rgba(127,192,122,0.4)',
    shadowColor: LEAF, shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 0 },
  },
  avatar: {
    width: 58, height: 58, borderRadius: 29,
    backgroundColor: '#2a1b0d',
  },

  header: { alignItems: 'center', marginTop: 10, marginBottom: 18, paddingHorizontal: 4 },
  title: {
    fontFamily: fonts.serifSemibold, fontSize: 21, color: CREAM,
    textAlign: 'center', lineHeight: 26, letterSpacing: -0.2,
    paddingHorizontal: 20,
  },
  sub: {
    fontFamily: fonts.sans, fontSize: 13, color: DIM,
    textAlign: 'center', lineHeight: 18, marginTop: 6,
  },

  grid: { flexDirection: 'row', gap: 14, alignItems: 'stretch' },
  divider: { width: StyleSheet.hairlineWidth, backgroundColor: LINE },
  col: { flex: 1, gap: 9 },
  colHead: {
    fontFamily: fonts.sansBold, fontSize: 10.5, letterSpacing: 1.4,
    color: FAINT, marginBottom: 2, textAlign: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  rowIcon: {
    width: 28, height: 28, borderRadius: 9, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  rowLabel: { flex: 1, fontFamily: fonts.sansSemibold, fontSize: 13, color: CREAM },
  emptyTxt: { fontFamily: fonts.sans, fontSize: 13, color: FAINT, textAlign: 'center', paddingVertical: 8 },

  rotate: {
    fontFamily: fonts.sansSemibold, fontSize: 12, color: FAINT,
    textAlign: 'center', marginTop: 16, marginBottom: 12, letterSpacing: 0.3,
  },
  cta: {
    height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    backgroundColor: CTA_DARK,
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.18)',
  },
  ctaTxt: { fontFamily: fonts.sansBold, fontSize: 15, color: CREAM, letterSpacing: 0.2 },
  dontShowBtn: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 16, marginTop: 4 },
  dontShowTxt: { fontFamily: fonts.sans, fontSize: 12.5, color: FAINT, textAlign: 'center' },
});
