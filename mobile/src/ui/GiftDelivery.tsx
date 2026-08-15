/**
 * Full-screen gift delivery cinematic, shown on the recipient's Home when a gift
 * is waiting.
 *   flower → "giving" clip loops with a tap-to-accept hint → tap → "accepted"
 *            clip → upgraded-Bixi idle → onDone.
 *   hug    → hug clip plays once (no tap) → upgraded-Bixi idle → onDone.
 * Each clip is played the instant it's `readyToPlay` (never before), so playback
 * is seamless and doesn't silently no-op on a not-yet-loaded player.
 */
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { GiftKind } from '@/lib/api';
import type { BixiStyle } from '@/game/types';
import { fonts } from '@/theme/typography';

const IDLE = require('../../assets/bixi/idle_happy.mp4');
const UP_IDLE = require('../../assets/bixi/up_idle.mp4');
const LIL_IDLE = require('../../assets/bixi/lil_idle.mp4');
// per-skin gift clip sets (flower give / flower accepted / hug) + their durations (ms)
const GIFTS = {
  base: {
    flowerGive: require('../../assets/bixi/flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/hug_give.mp4'),
    acceptMs: 5042 + 120,
    hugMs: 11625 + 120,
  },
  little: {
    flowerGive: require('../../assets/bixi/lil_flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/lil_flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/lil_hug_give.mp4'),
    acceptMs: 958 + 120,
    hugMs: 10083 + 120,
  },
  upgraded: {
    flowerGive: require('../../assets/bixi/up_flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/up_flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/up_hug_give.mp4'),
    acceptMs: 5042 + 120,
    hugMs: 9208 + 120,
  },
};
const IDLE_HOLD_MS = 2600;

export function GiftDelivery({ kind, line, style = 'original', onDone }: { kind: GiftKind; line: string; style?: BixiStyle; onDone: () => void }) {
  const g = style === 'little' ? GIFTS.little : style === 'upgraded' ? GIFTS.upgraded : GIFTS.base; // gift clips match the active skin
  const idleSrc = style === 'little' ? LIL_IDLE : style === 'upgraded' ? UP_IDLE : IDLE;
  const [step, setStep] = useState<'give' | 'accepted' | 'idle'>('give');
  const flowerGive = useVideoPlayer(g.flowerGive, (p) => { p.loop = true; p.muted = true; });
  const flowerAccepted = useVideoPlayer(g.flowerAccepted, (p) => { p.loop = false; p.muted = true; });
  const hugGive = useVideoPlayer(g.hugGive, (p) => { p.loop = false; p.muted = true; });
  const idle = useVideoPlayer(idleSrc, (p) => { p.loop = true; p.muted = true; });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduled = useRef('');

  const player = step === 'idle' ? idle
    : kind === 'hug' ? hugGive
    : step === 'accepted' ? flowerAccepted
    : flowerGive;

  const status = useEvent(player, 'statusChange', { status: player.status }).status;
  const ready = status === 'readyToPlay';

  // play the current step's clip the moment it can play; schedule the advance once
  useEffect(() => {
    if (!ready) return;
    try { player.currentTime = 0; player.play(); } catch {}
    if (scheduled.current === step) return;
    scheduled.current = step;
    if (step === 'give' && kind === 'hug') timer.current = setTimeout(() => setStep('idle'), g.hugMs);
    else if (step === 'accepted') timer.current = setTimeout(() => setStep('idle'), g.acceptMs);
    else if (step === 'idle') timer.current = setTimeout(onDone, IDLE_HOLD_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, step]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const accept = () => {
    if (kind !== 'flower' || step !== 'give') return;
    try { flowerGive.pause(); } catch {}
    setStep('accepted');
  };

  const showTap = kind === 'flower' && step === 'give';
  const inner = (
    <>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} />
      {step !== 'idle' && (
        <View style={styles.overlay} pointerEvents="none">
          <Text style={styles.line}>{line}</Text>
          {showTap && <View style={styles.tapPill}><Text style={styles.tapText}>Tap to accept</Text></View>}
        </View>
      )}
    </>
  );

  return showTap ? (
    <Pressable style={StyleSheet.absoluteFill} onPress={accept}>{inner}</Pressable>
  ) : (
    <View style={StyleSheet.absoluteFill}>{inner}</View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 130 },
  line: { fontFamily: fonts.serif, fontSize: 21, color: '#fff', textAlign: 'center', paddingHorizontal: 30, marginBottom: 18, textShadowColor: 'rgba(0,0,0,0.55)', textShadowRadius: 8 },
  tapPill: { backgroundColor: 'rgba(255,255,255,0.94)', paddingHorizontal: 26, paddingVertical: 13, borderRadius: 999 },
  tapText: { fontFamily: fonts.sansSemibold, fontSize: 15, color: '#241811' },
});
