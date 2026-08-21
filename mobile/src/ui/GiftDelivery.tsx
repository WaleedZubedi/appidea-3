/**
 * Full-screen gift delivery cinematic, shown on the recipient's Home when a gift
 * is waiting. Clips + idle match the pair's active skin.
 *   hug    → hug clip plays once → skin idle → onDone.
 *   flower (Little / Growing) → give clip plays in FULL and freezes on the last
 *            frame; a glowing Accept button appears. On Accept, the accepted
 *            clip plays from the start → skin idle → onDone.
 *   flower (Original / Adult) → legacy pause-before-end model retained.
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
  flowerGiveMs?: number;   // full give-clip length
  pauseTailMs?: number;    // legacy: how many seconds of the give clip play AFTER Accept (base only)
  flowerFreezeEnd?: boolean; // NEW: play give in full then freeze on last frame; Accept plays flowerAccepted from start
};
// per-skin gift clip sets + durations. Skin naming (see wardrobe.tsx):
//   base     = original "Baby Bixi" (the one they hatched)
//   little   = "Little Bixi" (day 2, a bit bigger)
//   upgraded = "Growing Bixi" (day 15, full-grown)
const GIFTS: Record<'base' | 'little' | 'upgraded', GiftSet> = {
  base: {
    flowerGive: require('../../assets/bixi/flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/hug_give.mp4'),
    acceptMs: 3470 + 120, hugMs: 11625 + 120, flowerGiveMs: 12045, flowerFreezeEnd: true,
  },
  little: {
    flowerGive: require('../../assets/bixi/lil_flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/lil_flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/lil_hug_give.mp4'),
    acceptMs: 5042 + 120, hugMs: 10083 + 120, flowerGiveMs: 12333, flowerFreezeEnd: true,
  },
  upgraded: {
    flowerGive: require('../../assets/bixi/up_flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/up_flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/up_hug_give.mp4'),
    acceptMs: 5042 + 120, hugMs: 9208 + 120,
  },
};
const ACCEPT_READY_MS = 2000; // how long into the give clip until the Accept button appears (freezeEnd model)
const IDLE_HOLD_MS = 2200;

type Step = 'give' | 'held' | 'accepted' | 'tail' | 'idle';

export function GiftDelivery({ kind, line, style = 'original', onDone }: {
  kind: GiftKind; line: string; style?: BixiStyle; me?: string; partner?: string; onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const g = style === 'little' ? GIFTS.little : style === 'upgraded' ? GIFTS.upgraded : GIFTS.base;
  const idleSrc = style === 'little' ? LIL_IDLE : style === 'upgraded' ? UP_IDLE : IDLE;
  const freezeEnd = kind === 'flower' && !!g.flowerFreezeEnd; // Little/Growing: freeze-on-last-frame model
  const flowerPause = kind === 'flower' && !g.flowerFreezeEnd && style !== 'upgraded'; // legacy base: pause-before-end
  const tailMs = (g.pauseTailMs ?? 3000) + 150;

  const [step, setStep] = useState<Step>('give');
  const [acceptReady, setAcceptReady] = useState(false);
  // upgraded/Growing keeps the legacy loop model (no freezeEnd, no pauseTailMs)
  const flowerGive = useVideoPlayer(g.flowerGive, (p) => { p.loop = kind === 'flower' && !g.flowerFreezeEnd && !g.pauseTailMs; p.muted = true; });
  const flowerAccepted = useVideoPlayer(g.flowerAccepted, (p) => { p.loop = false; p.muted = true; });
  const hugGive = useVideoPlayer(g.hugGive, (p) => { p.loop = false; p.muted = true; });
  const idle = useVideoPlayer(idleSrc, (p) => { p.loop = true; p.muted = true; });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    } else if (step === 'give' && freezeEnd) {
      // Accept button appears 2s into the clip; the video keeps playing and then
      // holds on the last frame if the user hasn't tapped yet.
      setAcceptReady(false);
      readyTimer.current = setTimeout(() => setAcceptReady(true), ACCEPT_READY_MS);
      timer.current = setTimeout(() => { try { flowerGive.pause(); } catch {} setStep('held'); },
        Math.max(300, g.flowerGiveMs ?? 5000));
    } else if (step === 'give' && flowerPause) {
      // legacy (base): play up to a couple seconds before the end, then hold for Accept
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

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (readyTimer.current) clearTimeout(readyTimer.current);
  }, []);

  const accept = () => {
    if (kind !== 'flower') return;
    if (freezeEnd) {
      // held on last frame, OR live but the 2s gate has opened → play flowerAccepted from start
      if (step !== 'held' && !(step === 'give' && acceptReady)) return;
      // CRITICAL: cancel the pending readyTimer AND the pending "pause+held" timer that was
      // scheduled when step='give' started. If the give timer is still armed and we've already
      // moved to 'accepted', it will later fire setStep('held'), which visibly resurrects the
      // give video + Accept button for ~1-2s right before the reply modal. That's the glitch.
      if (readyTimer.current) { clearTimeout(readyTimer.current); readyTimer.current = null; }
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      try { flowerGive.pause(); } catch {}
      setStep('accepted');
      return;
    }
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

  const showAccept = kind === 'flower' && (
    step === 'held'
    || (freezeEnd && step === 'give' && acceptReady)
    || (!freezeEnd && !flowerPause && step === 'give') // legacy loop model (upgraded/Growing)
  );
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
    shadowColor: '#e8a3c4', shadowOpacity: 0.85, shadowRadius: 14, shadowOffset: { width: 0, height: 0 },
  },
  acceptBtn: {
    paddingHorizontal: 22, paddingVertical: 9, borderRadius: 999, backgroundColor: '#e8a3c4',
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.55)',
  },
  acceptTxt: { fontFamily: fonts.sansBold, fontSize: 13, color: '#241811', letterSpacing: 0.3 },
});
