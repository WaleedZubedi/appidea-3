/**
 * Full-screen gift delivery cinematic, shown on the recipient's Home when a gift
 * is waiting. Clips + idle match the pair's active skin.
 *   hug    → hug clip plays once → skin idle → onDone.
 *   flower (Baby / Little) → give clip plays, PAUSES a couple seconds before the
 *            end with a glowing Accept button; on Accept it plays the final
 *            seconds → skin idle → onDone.
 *   flower (Growing) → give clip loops with Accept → accepted clip → idle.
 * The line is small glowing text over Bixi's head (no background); Accept is a
 * glowing button pinned near the bottom, clear of the home "Day · stage" footer.
 */
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { BixiStyle } from '@/game/types';
import type { GiftKind } from '@/lib/api';
import { fonts } from '@/theme/typography';

const IDLE = require('../../assets/bixi/idle_happy.mp4');
const UP_IDLE = require('../../assets/bixi/up_idle.mp4');
const LIL_IDLE = require('../../assets/bixi/lil_idle.mp4');

type GiftSet = {
  flowerGive: number; flowerAccepted: number; hugGive: number;
  acceptMs: number; hugMs: number;
  flowerGiveMs?: number;   // full give-clip length (Baby/Little pause model)
  pauseTailMs?: number;    // how many seconds of the give clip play AFTER Accept
};
// per-skin gift clip sets + durations.
const GIFTS: Record<'base' | 'little' | 'upgraded', GiftSet> = {
  base: {
    flowerGive: require('../../assets/bixi/flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/hug_give.mp4'),
    acceptMs: 5042 + 120, hugMs: 11625 + 120, flowerGiveMs: 5042, pauseTailMs: 3000,
  },
  little: {
    flowerGive: require('../../assets/bixi/lil_flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/lil_flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/lil_hug_give.mp4'),
    acceptMs: 958 + 120, hugMs: 10083 + 120, flowerGiveMs: 3042, pauseTailMs: 1000,
  },
  upgraded: {
    flowerGive: require('../../assets/bixi/up_flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/up_flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/up_hug_give.mp4'),
    acceptMs: 5042 + 120, hugMs: 9208 + 120,
  },
};
const IDLE_HOLD_MS = 2200;

type Step = 'give' | 'held' | 'accepted' | 'tail' | 'idle';

export function GiftDelivery({ kind, line, style = 'original', onDone }: {
  kind: GiftKind; line: string; style?: BixiStyle; me?: string; partner?: string; onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const g = style === 'little' ? GIFTS.little : style === 'upgraded' ? GIFTS.upgraded : GIFTS.base;
  const idleSrc = style === 'little' ? LIL_IDLE : style === 'upgraded' ? UP_IDLE : IDLE;
  const flowerPause = kind === 'flower' && style !== 'upgraded'; // Baby/Little: pause model
  const tailMs = (g.pauseTailMs ?? 3000) + 150;

  const [step, setStep] = useState<Step>('give');
  const flowerGive = useVideoPlayer(g.flowerGive, (p) => { p.loop = kind === 'flower' && style === 'upgraded'; p.muted = true; });
  const flowerAccepted = useVideoPlayer(g.flowerAccepted, (p) => { p.loop = false; p.muted = true; });
  const hugGive = useVideoPlayer(g.hugGive, (p) => { p.loop = false; p.muted = true; });
  const idle = useVideoPlayer(idleSrc, (p) => { p.loop = true; p.muted = true; });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduled = useRef<Step | ''>('');

  const player = step === 'idle' ? idle
    : kind === 'hug' ? hugGive
    : step === 'accepted' ? flowerAccepted
    : flowerGive; // give | held | tail

  const status = useEvent(player, 'statusChange', { status: player.status }).status;
  const ready = status === 'readyToPlay';

  // gentle glow pulse for the Accept button
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: 1100, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [glow]);

  // the line fades in, holds, then fades away
  const lineOpacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.timing(lineOpacity, { toValue: 1, duration: 350, useNativeDriver: true }),
      Animated.delay(2600),
      Animated.timing(lineOpacity, { toValue: 0, duration: 800, useNativeDriver: true }),
    ]).start();
  }, [lineOpacity]);

  useEffect(() => {
    if (!ready) return;
    if (step === 'held' || step === 'tail') return; // paused/resumed manually in accept()
    try { player.currentTime = 0; player.play(); } catch {}
    if (scheduled.current === step) return;
    scheduled.current = step;
    if (step === 'give' && kind === 'hug') {
      timer.current = setTimeout(() => setStep('idle'), g.hugMs);
    } else if (step === 'give' && flowerPause) {
      // play up to a couple seconds before the end, then hold for Accept
      timer.current = setTimeout(() => { try { flowerGive.pause(); } catch {} setStep('held'); },
        Math.max(300, (g.flowerGiveMs ?? 5000) - (g.pauseTailMs ?? 3000)));
    } else if (step === 'accepted') {
      timer.current = setTimeout(() => setStep('idle'), g.acceptMs);
    } else if (step === 'idle') {
      timer.current = setTimeout(onDone, IDLE_HOLD_MS);
    }
    // give + flower + Growing (loop) → no timer, waits for Accept
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, step]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const accept = () => {
    if (kind !== 'flower') return;
    if (flowerPause) {
      if (step !== 'held') return;
      setStep('tail');
      try { flowerGive.play(); } catch {} // resume from the pause point → the final seconds
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setStep('idle'), tailMs);
    } else {
      if (step !== 'give') return;
      try { flowerGive.pause(); } catch {}
      setStep('accepted');
    }
  };

  const showAccept = kind === 'flower' && (flowerPause ? step === 'held' : step === 'give');
  const glowOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.95] });
  const glowScale = glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] });

  return (
    <View style={StyleSheet.absoluteFill}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} />

      {/* Bixi's line - bold, sharp text just above his head; fades in then away */}
      {step !== 'idle' && !!line && (
        <Animated.View style={[styles.lineWrap, { opacity: lineOpacity }]} pointerEvents="none">
          <Text style={styles.lineTxt}>{line}</Text>
        </Animated.View>
      )}

      {/* glowing Accept button, pinned above the home footer with clear space */}
      {showAccept && (
        <View style={[styles.acceptWrap, { bottom: insets.bottom + 172 }]} pointerEvents="box-none">
          <Pressable onPress={accept} style={({ pressed }) => [pressed && { transform: [{ scale: 0.97 }] }]}>
            <Animated.View style={[styles.acceptGlow, { opacity: glowOpacity, transform: [{ scale: glowScale }] }]} />
            <View style={styles.acceptBtn}>
              <Text style={styles.acceptTxt}>Accept {kind === 'flower' ? '🌸' : ''}</Text>
            </View>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // sits ~30% down - just above Bixi's head, clear of the header UI
  lineWrap: { position: 'absolute', top: '30%', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 28 },
  // slick + sharp: bold, tight crisp shadow (no glow), high contrast on the video
  lineTxt: {
    fontFamily: fonts.sansBold, fontSize: 16.5, color: '#fff', textAlign: 'center', letterSpacing: 0.3, lineHeight: 22,
    textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3,
  },
  acceptWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  acceptGlow: {
    ...StyleSheet.absoluteFillObject, borderRadius: 999, backgroundColor: '#e8a3c4',
    shadowColor: '#e8a3c4', shadowOpacity: 1, shadowRadius: 22, shadowOffset: { width: 0, height: 0 },
  },
  acceptBtn: {
    paddingHorizontal: 40, paddingVertical: 15, borderRadius: 999, backgroundColor: '#e8a3c4',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)',
  },
  acceptTxt: { fontFamily: fonts.sansBold, fontSize: 16, color: '#241811', letterSpacing: 0.2 },
});
