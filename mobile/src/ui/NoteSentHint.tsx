/**
 * "Your note has been sent" reassurance modal - shown after a note is written,
 * so the sender knows the message actually got out (since they never see their
 * own note on Home). Includes a "Don't show again" checkbox that persists via
 * the zustand store (bixi.noteSentHintDismissed).
 */
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { fonts } from '@/theme';
import { useBixi } from '@/game/store';
import { Txt } from './primitives';

const BG_CARD = '#1e150c';
const CREAM = '#f5efe3';
const DIM = 'rgba(245,239,227,0.62)';
const FAINT = 'rgba(245,239,227,0.38)';
const ACCENT = '#f0895f';
const LEAF = '#7fc07a';
const SURFACE_LINE = 'rgba(245,239,227,0.14)';

function NoteIcon() {
  return (
    <Svg width={40} height={40} viewBox="0 0 40 40">
      <Path d="M10 8 L28 8 L32 12 L32 32 L10 32 Z" fill={ACCENT} opacity={0.16} stroke={ACCENT} strokeWidth={1.7} strokeLinejoin="round" />
      <Path d="M28 8 L28 12 L32 12" fill="none" stroke={ACCENT} strokeWidth={1.7} strokeLinejoin="round" />
      <Path d="M14 18 H26 M14 22 H26 M14 26 H22" stroke={ACCENT} strokeWidth={1.6} strokeLinecap="round" opacity={0.75} />
    </Svg>
  );
}

function CheckSquare({ checked }: { checked: boolean }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 22 22">
      <Path
        d="M3 5 A2 2 0 0 1 5 3 H17 A2 2 0 0 1 19 5 V17 A2 2 0 0 1 17 19 H5 A2 2 0 0 1 3 17 Z"
        stroke={checked ? ACCENT : FAINT}
        strokeWidth={1.7}
        fill={checked ? ACCENT : 'transparent'}
      />
      {checked ? (
        <Path d="M6.5 11.5 L9.5 14.5 L15.5 7.5" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ) : null}
    </Svg>
  );
}

interface Props {
  visible: boolean;
  partnerName: string;
  onClose: () => void;
}

/** Card body only - no Modal wrapper. Use this to render the hint INLINE
 * (e.g. as an overlay inside the composer Modal) to avoid iOS Modal-stacking
 * bugs that leave the underlying view uninteractable. */
export function NoteSentHintCard({ partnerName, onClose }: { partnerName: string; onClose: () => void }) {
  const [neverAgain, setNeverAgain] = useState(false);
  const dismissForever = useBixi((s) => s.dismissNoteSentHint);
  const close = () => {
    if (neverAgain) dismissForever();
    setNeverAgain(false);
    onClose();
  };
  return (
    <View style={styles.card}>
      <View style={styles.iconWrap}>
        <NoteIcon />
      </View>
      <Txt style={styles.title}>Note sent</Txt>
      <Txt style={styles.body}>
        {partnerName || 'Your person'} will see it the next time they visit Bixi.
      </Txt>
      <Pressable onPress={() => setNeverAgain((v) => !v)} style={styles.checkRow} hitSlop={8}>
        <CheckSquare checked={neverAgain} />
        <Txt style={styles.checkLabel}>Don’t show this again</Txt>
      </Pressable>
      <Pressable onPress={close} style={({ pressed }) => [styles.okBtn, pressed && { opacity: 0.9 }]}>
        <Txt style={styles.okTxt}>Got it</Txt>
      </Pressable>
    </View>
  );
}

/** Standalone Modal version - use when the hint must open on top of a plain
 * screen (not inside another Modal). Prefer NoteSentHintCard when possible. */
export function NoteSentHint({ visible, partnerName, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()}>
          <NoteSentHintCard partnerName={partnerName} onClose={onClose} />
        </Pressable>
      </Pressable>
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
    borderRadius: 22,
    borderWidth: 1,
    borderColor: SURFACE_LINE,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 18,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  iconWrap: {
    width: 62, height: 62, borderRadius: 18,
    backgroundColor: 'rgba(240,137,95,0.10)',
    borderWidth: 1, borderColor: 'rgba(240,137,95,0.28)',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 12,
  },
  title: {
    fontFamily: fonts.serifSemibold,
    fontSize: 20, lineHeight: 24,
    color: CREAM, textAlign: 'center', letterSpacing: -0.3,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 14.5, lineHeight: 21,
    color: DIM, textAlign: 'center',
    marginTop: 6, marginBottom: 18,
    maxWidth: '96%',
  },
  checkRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    alignSelf: 'stretch', paddingVertical: 8, paddingHorizontal: 4,
    marginBottom: 12,
  },
  checkLabel: {
    fontFamily: fonts.sans, fontSize: 14, color: CREAM,
    letterSpacing: 0.1,
  },
  okBtn: {
    alignSelf: 'stretch',
    height: 46,
    borderRadius: 14,
    backgroundColor: LEAF,
    alignItems: 'center',
    justifyContent: 'center',
  },
  okTxt: {
    fontFamily: fonts.sansBold, fontSize: 15.5,
    color: '#1c2a13', letterSpacing: 0.2,
  },
});
