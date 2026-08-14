import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useBixi } from '@/game/store';
import type { BixiStyle } from '@/game/types';
import { setBixiStyle } from '@/lib/api';
import { IS_ONLINE } from '@/lib/config';
import { fonts } from '@/theme/typography';

const UNLOCK_STREAK = 15;
const IMG_CLASSIC = require('../../../assets/images/look_classic.png');
const IMG_GLOWUP = require('../../../assets/images/look_glowup.png');

type StyleDef = { key: BixiStyle; name: string; blurb: string; img: number; locked: boolean };

export default function Wardrobe() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const s = useBixi();
  const [busy, setBusy] = useState(false);

  const unlocked = (s.bestStreak ?? 0) >= UNLOCK_STREAK;
  const current = s.bixiStyle ?? 'original';
  const bixiName = s.bixiName || 'Bixi';

  const STYLES: StyleDef[] = [
    { key: 'original', name: 'Classic Bixi', img: IMG_CLASSIC, blurb: 'The one you hatched.', locked: false },
    { key: 'upgraded', name: 'Glow-Up Bixi', img: IMG_GLOWUP, blurb: 'A whole new look for Bixi.', locked: !unlocked },
  ];

  const selectStyle = async (st: StyleDef) => {
    if (busy || st.key === current) return;
    if (st.locked) { Alert.alert('Locked', `Keep a ${UNLOCK_STREAK}-day streak going to unlock this look.`); return; }
    const prev = current;
    useBixi.setState({ bixiStyle: st.key });
    if (IS_ONLINE && s.pairId) {
      setBusy(true);
      try { await setBixiStyle(s.pairId, st.key); }
      catch { useBixi.setState({ bixiStyle: prev }); Alert.alert('Couldn’t switch', 'Please try again in a moment.'); }
      finally { setBusy(false); }
    }
  };

  return (
    <View style={styles.wrap}>
      {/* sticky header */}
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <Text style={styles.title}>Wardrobe</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: insets.bottom + 150 }}>
        <Text style={styles.sub}>Dress up {bixiName} — whatever look you pick, your person sees it too. New looks unlock as you two keep showing up. 🌱</Text>
        <Text style={styles.section}>Looks</Text>
        <View style={styles.grid}>
          {STYLES.map((st) => {
            const selected = st.key === current;
            return (
              <Pressable key={st.key} onPress={() => selectStyle(st)} style={[styles.card, selected && styles.cardSelected, st.locked && styles.cardLocked]}>
                <View style={styles.thumb}>
                  <Image source={st.img} style={styles.thumbImg} resizeMode="cover" />
                  {st.locked && <View style={styles.lockOverlay}><Text style={styles.lockEmoji}>🔒</Text></View>}
                </View>
                <Text style={styles.cardName}>{st.name}</Text>
                <Text style={styles.cardBlurb}>{st.locked ? `Reach a ${UNLOCK_STREAK}-day streak (you’re at ${s.bestStreak ?? 0})` : st.blurb}</Text>
                <View style={[styles.pill, selected ? styles.pillOn : styles.pillOff]}>
                  <Text style={[styles.pillText, selected && styles.pillTextOn]}>{selected ? 'Wearing' : st.locked ? 'Locked' : 'Wear'}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#140e08' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#140e08', paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(245,239,227,0.08)' },
  backBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginLeft: -6 },
  title: { fontFamily: fonts.serif, fontSize: 28, color: '#f5efe3' },
  sub: { fontFamily: fonts.sans, fontSize: 14, color: 'rgba(245,239,227,0.6)', marginTop: 12, lineHeight: 20 },
  section: { fontFamily: fonts.sansSemibold, fontSize: 13, color: 'rgba(245,239,227,0.5)', letterSpacing: 1, textTransform: 'uppercase', marginTop: 24, marginBottom: 12 },
  grid: { flexDirection: 'row', gap: 12 },
  card: { flex: 1, backgroundColor: 'rgba(245,239,227,0.05)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.12)', borderRadius: 18, padding: 14, alignItems: 'center' },
  cardSelected: { borderColor: '#e8a3c4', backgroundColor: 'rgba(232,163,196,0.10)' },
  cardLocked: { opacity: 0.75 },
  thumb: { width: '100%', height: 150, borderRadius: 14, backgroundColor: 'rgba(245,239,227,0.06)', overflow: 'hidden', marginBottom: 10 },
  thumbImg: { width: '100%', height: '100%' },
  lockOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(10,7,4,0.5)', alignItems: 'center', justifyContent: 'center' },
  lockEmoji: { fontSize: 28 },
  cardName: { fontFamily: fonts.sansSemibold, fontSize: 15, color: '#f5efe3', textAlign: 'center' },
  cardBlurb: { fontFamily: fonts.sans, fontSize: 11.5, color: 'rgba(245,239,227,0.55)', textAlign: 'center', marginTop: 4, lineHeight: 16 },
  pill: { marginTop: 12, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, alignSelf: 'stretch', alignItems: 'center' },
  pillOn: { backgroundColor: '#e8a3c4' },
  pillOff: { backgroundColor: 'rgba(245,239,227,0.10)' },
  pillText: { fontFamily: fonts.sansSemibold, fontSize: 12.5, color: 'rgba(245,239,227,0.7)' },
  pillTextOn: { color: '#241811' },
});
