/**
 * Full-screen gift delivery cinematic, shown on the recipient's Home when a gift
 * is waiting. Clips + idle match the pair's active skin.
 *   hug    → hug clip plays once → skin idle → onDone. A name bubble sits over each Bixi.
 *   flower (Baby / Little) → give clip plays, PAUSES ~3s before the end with a
 *            tap-to-accept; on tap it plays the final ~3s → skin idle → onDone.
 *   flower (Growing) → give clip loops with tap-to-accept → accepted clip → idle.
 * The gift text + tap sit in the UPPER area (over Bixi, under the header) so they
 * never hide behind the home footer and the tap can't land on it.
 */
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { BixiStyle } from '@/game/types';
import type { GiftKind } from '@/lib/api';
import { fonts } from '@/theme/typography';

const IDLE = require('../../assets/bixi/idle_happy.mp4');
const UP_IDLE = require('../../assets/bixi/up_idle.mp4');
const LIL_IDLE = require('../../assets/bixi/lil_idle.mp4');

type GiftSet = { flowerGive: number; flowerAccepted: number; hugGive: number; acceptMs: number; hugMs: number; flowerGiveMs?: number };
// per-skin gift clip sets + durations. flowerGiveMs (Baby/Little) = full give-clip
// length, used to pause 3s before the end.
const GIFTS: Record<'base' | 'little' | 'upgraded', GiftSet> = {
  base: {
    flowerGive: require('../../assets/bixi/flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/hug_give.mp4'),
    acceptMs: 5042 + 120, hugMs: 11625 + 120, flowerGiveMs: 5042,
  },
  little: {
    flowerGive: require('../../assets/bixi/lil_flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/lil_flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/lil_hug_give.mp4'),
    acceptMs: 958 + 120, hugMs: 10083 + 120, flowerGiveMs: 4083,
  },
  upgraded: {
    flowerGive: require('../../assets/bixi/up_flower_give.mp4'),
    flowerAccepted: require('../../assets/bixi/up_flower_accepted.mp4'),
    hugGive: require('../../assets/bixi/up_hug_give.mp4'),
    acceptMs: 5042 + 120, hugMs: 9208 + 120,
  },
};
const IDLE_HOLD_MS = 2600;
const TAIL_MS = 3000 + 150; // Baby/Little flower: the final ~3s that play after accept

type Step = 'give' | 'held' | 'accepted' | 'tail' | 'idle';

export function GiftDelivery({ kind, line, style = 'original', me, partner, onDone }: {
  kind: GiftKind; line: string; style?: BixiStyle; me?: string; partner?: string; onDone: () => void;
}) {
  const g = style === 'little' ? GIFTS.little : style === 'upgraded' ? GIFTS.upgraded : GIFTS.base;
  const idleSrc = style === 'little' ? LIL_IDLE : style === 'upgraded' ? UP_IDLE : IDLE;
  const flowerPause = kind === 'flower' && style !== 'upgraded'; // Baby/Little: pause-3s model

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

  useEffect(() => {
    if (!ready) return;
    if (step === 'held' || step === 'tail') return; // paused/resumed manually in accept()
    try { player.currentTime = 0; player.play(); } catch {}
    if (scheduled.current === step) return;
    scheduled.current = step;
    if (step === 'give' && kind === 'hug') {
      timer.current = setTimeout(() => setStep('idle'), g.hugMs);
    } else if (step === 'give' && flowerPause) {
      // play up to ~3s before the end, then hold for the tap
      timer.current = setTimeout(() => { try { flowerGive.pause(); } catch {} setStep('held'); }, Math.max(300, (g.flowerGiveMs ?? 5000) - 3000));
    } else if (step === 'accepted') {
      timer.current = setTimeout(() => setStep('idle'), g.acceptMs);
    } else if (step === 'idle') {
      timer.current = setTimeout(onDone, IDLE_HOLD_MS);
    }
    // give + flower + Growing (loop) → no timer, waits for the tap
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, step]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const accept = () => {
    if (kind !== 'flower') return;
    if (flowerPause) {
      if (step !== 'held') return;
      setStep('tail');
      try { flowerGive.play(); } catch {} // resume from the pause point → the final ~3s
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setStep('idle'), TAIL_MS);
    } else {
      if (step !== 'give') return;
      try { flowerGive.pause(); } catch {}
      setStep('accepted');
    }
  };

  const showTap = kind === 'flower' && (flowerPause ? step === 'held' : step === 'give');
  const showHugNames = kind === 'hug' && step !== 'idle' && !!me && !!partner;

  const inner = (
    <>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} />
      {showHugNames && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <View style={[styles.nameBubble, styles.nameLeft]}><Text style={styles.nameTxt}>{me}</Text></View>
          <View style={[styles.nameBubble, styles.nameRight]}><Text style={styles.nameTxt}>{partner}</Text></View>
        </View>
      )}
      {step !== 'idle' && (
        <View style={styles.overlay} pointerEvents="none">
          <View style={styles.linePill}><Text style={styles.line}>{line}</Text></View>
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
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 96, paddingHorizontal: 24 },
  linePill: { backgroundColor: 'rgba(20,12,6,0.62)', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, maxWidth: 320 },
  line: { fontFamily: fonts.sansSemibold, fontSize: 14, color: '#fff', textAlign: 'center', lineHeight: 19 },
  tapPill: { marginTop: 14, backgroundColor: 'rgba(255,255,255,0.94)', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 999 },
  tapText: { fontFamily: fonts.sansSemibold, fontSize: 15, color: '#241811' },
  nameBubble: { position: 'absolute', top: '30%', backgroundColor: 'rgba(20,12,6,0.7)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
  nameLeft: { left: '14%' },
  nameRight: { right: '14%' },
  nameTxt: { fontFamily: fonts.sansSemibold, fontSize: 13, color: '#fff' },
});
