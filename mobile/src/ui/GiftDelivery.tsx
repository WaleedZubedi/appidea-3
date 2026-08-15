/**
 * Full-screen gift delivery cinematic, shown on the recipient's Home when a gift
 * is waiting. Clips + idle match the pair's active skin.
 *   hug    → hug clip plays once → skin idle → onDone. A name bubble floats over
 *            each Bixi (both parents) so it reads as the two of them hugging.
 *   flower (Baby / Little) → give clip plays, PAUSES a couple seconds before the
 *            end with a glowing Accept button; on Accept it plays the final
 *            seconds → skin idle → onDone.
 *   flower (Growing) → give clip loops with Accept → accepted clip → idle.
 * The line is a soft speech bubble over Bixi's head; Accept is a glowing button
 * pinned near the bottom, clear of the home "Day · stage" footer.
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
    acceptMs: 958 + 120, hugMs: 10083 + 120, flowerGiveMs: 5042, pauseTailMs: 2000,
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

/** Two soft name bubbles that gently float over each Bixi during a hug, so it
 * reads as the two parents hugging. Reused in the gift-tab preview. */
export function HugNameBubbles({ me, partner }: { me?: string; partner?: string }) {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1600, useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1600, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [bob]);
  if (!me || !partner) return null;
  const up = bob.interpolate({ inputRange: [0, 1], outputRange: [3, -5] });
  const down = bob.interpolate({ inputRange: [0, 1], outputRange: [-5, 3] });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[hugStyles.bubble, hugStyles.left, { transform: [{ translateY: up }] }]}>
        <Text style={hugStyles.txt} numberOfLines={1}>{me}</Text>
        <View style={hugStyles.tail} />
      </Animated.View>
      <Animated.View style={[hugStyles.bubble, hugStyles.right, { transform: [{ translateY: down }] }]}>
        <Text style={hugStyles.txt} numberOfLines={1}>{partner}</Text>
        <View style={hugStyles.tail} />
      </Animated.View>
    </View>
  );
}

export function GiftDelivery({ kind, line, style = 'original', me, partner, onDone }: {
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

  // glowing pulse for the Accept button
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: 900, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [glow]);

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
  const showHugNames = kind === 'hug' && step !== 'idle';
  const glowOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.95] });
  const glowScale = glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] });

  return (
    <View style={StyleSheet.absoluteFill}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} />

      {showHugNames && <HugNameBubbles me={me} partner={partner} />}

      {/* Bixi's line - a soft speech bubble over his head */}
      {step !== 'idle' && !!line && (
        <View style={[styles.bubbleWrap, { top: insets.top + 78 }]} pointerEvents="none">
          <View style={styles.bubble}><Text style={styles.bubbleTxt}>{line}</Text></View>
          <View style={styles.bubbleTail} />
        </View>
      )}

      {/* glowing Accept button, pinned above the home footer with clear space */}
      {showAccept && (
        <View style={[styles.acceptWrap, { bottom: insets.bottom + 132 }]} pointerEvents="box-none">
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
  bubbleWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bubble: {
    maxWidth: '78%', paddingHorizontal: 16, paddingVertical: 11, borderRadius: 18,
    backgroundColor: 'rgba(245,239,227,0.97)', borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)',
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 14, shadowOffset: { width: 0, height: 6 },
  },
  bubbleTxt: { fontFamily: fonts.sansSemibold, fontSize: 14.5, color: '#2a2016', textAlign: 'center', lineHeight: 20 },
  bubbleTail: {
    width: 14, height: 14, marginTop: -6, borderRadius: 3, transform: [{ rotate: '45deg' }],
    backgroundColor: 'rgba(245,239,227,0.97)',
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

const hugStyles = StyleSheet.create({
  bubble: {
    position: 'absolute', top: '32%', alignItems: 'center',
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14,
    backgroundColor: 'rgba(245,239,227,0.96)',
    shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
  },
  left: { left: '12%' },
  right: { right: '12%' },
  txt: { fontFamily: fonts.sansBold, fontSize: 13.5, color: '#2a2016', maxWidth: 120 },
  tail: {
    width: 11, height: 11, marginTop: -5, borderRadius: 2, transform: [{ rotate: '45deg' }],
    backgroundColor: 'rgba(245,239,227,0.96)',
  },
});
