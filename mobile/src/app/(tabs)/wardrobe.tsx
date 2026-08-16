import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { useBixi } from '@/game/store';
import type { BixiStyle } from '@/game/types';
import { setBixiStyle } from '@/lib/api';
import { IS_ONLINE } from '@/lib/config';
import { fonts } from '@/theme/typography';

const IMG_BABY = require('../../../assets/growth/day0.png');
const IMG_LITTLE = require('../../../assets/growth/day2.png');
const IMG_GROWING = require('../../../assets/growth/day15.png');
const IMG_RARE = require('../../../assets/growth/rareform.jpg');   // day-180 art, used for the Day-35 look
const IMG_YEAR = require('../../../assets/growth/year.jpg');       // day-365 art, used for the Day-90 look
const HERO = require('../../../assets/images/wardrobe_hero.png');

const CREAM = '#f5efe3';
const BG = '#140e08';
const CARD_BG = '#1f1913'; // opaque equivalent of the old translucent card - blocks the hero behind it

type StyleDef = { key: string; name: string; blurb: string; img: number; req: number; tint: string; icon: 'leaf' | 'flower' | 'star'; real?: boolean };

function NeonStar({ size = 20 }: { size?: number }) {
  return (
    <View style={{ shadowColor: '#f4b942', shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } }}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d="M12 2.6l2.7 5.9 6.4.7-4.8 4.3 1.3 6.3L12 20.7l-5.9 1.1 1.3-6.3-4.8-4.3 6.4-.7L12 2.6z"
          stroke="#f4b942" strokeWidth={1.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      </Svg>
    </View>
  );
}
function LeafIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24">
      <Path d="M12 21V10" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
      <Path d="M12 12C7 12 4 9 4 5c5 0 8 3 8 7Z" fill="#fff" />
      <Path d="M12 13c5 0 8-3 8-7-5 0-8 3-8 7Z" fill="#fff" />
    </Svg>
  );
}
function FlowerIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24">
      {[0, 72, 144, 216, 288].map((a) => {
        const r = (a * Math.PI) / 180;
        return <Circle key={a} cx={12 + Math.sin(r) * 5.4} cy={12 - Math.cos(r) * 5.4} r={3.4} fill="#fff" />;
      })}
      <Circle cx={12} cy={12} r={2.6} fill="#e8a3c4" />
    </Svg>
  );
}
function StarBadge() {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24">
      <Path d="M12 2.6l2.7 5.9 6.4.7-4.8 4.3 1.3 6.3L12 20.7l-5.9 1.1 1.3-6.3-4.8-4.3 6.4-.7L12 2.6z" fill="#fff" />
    </Svg>
  );
}
const badgeIcon = (icon: StyleDef['icon']) => (icon === 'leaf' ? <LeafIcon /> : icon === 'flower' ? <FlowerIcon /> : <StarBadge />);

export default function Wardrobe() {
  const insets = useSafeAreaInsets();
  const s = useBixi();
  const [busy, setBusy] = useState(false);
  const [lockMsg, setLockMsg] = useState<{ title: string; body: string } | null>(null);

  const best = s.bestStreak ?? 0;
  const current = s.bixiStyle ?? 'original';
  const bixiName = s.bixiName || 'Bixi';

  const STYLES: StyleDef[] = [
    { key: 'original', name: `Baby ${bixiName}`,    img: IMG_BABY,    blurb: 'The one you hatched.',             req: 0,  tint: '#8aa85a', icon: 'leaf' },
    { key: 'little',   name: `Little ${bixiName}`,  img: IMG_LITTLE,  blurb: 'A little bigger, a little bolder.', req: 2,  tint: '#e0a94a', icon: 'leaf' },
    { key: 'upgraded', name: `Growing ${bixiName}`, img: IMG_GROWING, blurb: 'All grown up, with a flower crown.', req: 15, tint: '#cf7ba1', icon: 'flower' },
    { key: 'radiant',  name: `Radiant ${bixiName}`, img: IMG_RARE,    blurb: 'A rare, radiant form.',            req: 35, tint: '#f0c94a', icon: 'star', real: false },
    { key: 'legend',   name: `Legendary ${bixiName}`, img: IMG_YEAR,  blurb: 'The look of true devotion.',       req: 90, tint: '#8fcf9a', icon: 'star', real: false },
  ];

  const selectStyle = async (st: StyleDef) => {
    if (busy || st.key === current) return;
    if (best < st.req) { setLockMsg({ title: 'Locked', body: `Reach a ${st.req}-day streak to unlock ${st.name}.` }); return; }
    if (st.real === false) { setLockMsg({ title: 'Coming soon 🌱', body: `${st.name} is on the way. Keep your streak going!` }); return; }
    const prev = current;
    useBixi.setState({ bixiStyle: st.key as BixiStyle });
    if (IS_ONLINE && s.pairId) {
      setBusy(true);
      try { await setBixiStyle(s.pairId, st.key); }
      catch { useBixi.setState({ bixiStyle: prev }); Alert.alert('Couldn’t switch', 'Please try again in a moment.'); }
      finally { setBusy(false); }
    }
  };

  const wearLabel = (st: StyleDef, selected: boolean, locked: boolean) =>
    selected ? 'Wearing ✓' : locked ? `Reach day ${st.req}` : st.real === false ? 'Coming soon' : 'Wear';

  const renderCard = (st: StyleDef) => {
    const selected = st.key === current;
    const locked = best < st.req;
    const muted = locked || st.real === false;
    return (
      <Pressable key={st.key} onPress={() => selectStyle(st)}
        style={[styles.card, { borderColor: selected ? st.tint : 'rgba(245,239,227,0.12)' }, selected && { backgroundColor: st.tint + '18' }]}>
        <View style={styles.thumb}>
          <Image source={st.img} style={styles.thumbImg} resizeMode="cover" />
          <View style={[styles.badge, { backgroundColor: st.tint }]}>{badgeIcon(st.icon)}</View>
          <View style={styles.starPos}><NeonStar /></View>
          <View style={styles.dayChip}><Text style={styles.dayChipTxt}>🔥 {st.req}</Text></View>
          {locked && <View style={styles.lockOverlay}><Text style={styles.lockEmoji}>🔒</Text></View>}
        </View>
        <Text style={styles.cardName} numberOfLines={1}>{st.name}</Text>
        <Text style={styles.cardBlurb} numberOfLines={2}>{locked ? `Reach a ${st.req}-day streak` : st.blurb}</Text>
        <View style={[styles.wearBtn, muted ? styles.wearLocked : { backgroundColor: st.tint }]}>
          <Text style={[styles.wearTxt, muted && styles.wearTxtLocked]}>{wearLabel(st, selected, locked)}</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.wrap}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 110 }} showsVerticalScrollIndicator={false}>

        {/* hero + title in one clipped block that scrolls away - the image is confined here and never bleeds behind the cards below */}
        <View style={[styles.heroBlock, { paddingTop: insets.top + 6 }]}>
          <View style={styles.heroLayer} pointerEvents="none">
            <ExpoImage source={HERO} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ top: '20%', left: '64%' }} />
            <LinearGradient colors={[BG, 'rgba(20,14,8,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 0.82, y: 0.5 }} style={StyleSheet.absoluteFill} />
            <LinearGradient colors={['transparent', BG]} start={{ x: 0.5, y: 0.42 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
            <LinearGradient colors={['rgba(20,14,8,0.5)', 'transparent']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.28 }} style={StyleSheet.absoluteFill} />
          </View>

          {/* ── header ── */}
          <View style={styles.header}>
            <View style={styles.headerText}>
              <View style={styles.titleRow}>
                <Text style={styles.title}>Wardrobe</Text>
                <Text style={styles.sparkle}>✦</Text>
              </View>
              <Text style={styles.sub}>Pick {bixiName}’s look – you and your co-parent both see the same stage.</Text>
              <Text style={styles.sub}>New looks unlock as your streak grows. 🌱</Text>
            </View>
          </View>
        </View>

        {/* ── section chip ── */}
        <View style={styles.sectionRow}>
          <View style={styles.sectionLeaf}><LeafIcon /></View>
          <View style={styles.sectionChip}><Text style={styles.sectionChipTxt}>BIXI’S LOOKS</Text></View>
          <View style={styles.sectionLeaf}><LeafIcon /></View>
        </View>

        {/* row: Baby + Little */}
        <View style={styles.grid}>{STYLES.slice(0, 2).map(renderCard)}</View>

        {/* wide: Growing */}
        {(() => {
          const st = STYLES[2];
          const selected = st.key === current;
          const locked = best < st.req;
          return (
            <Pressable key={st.key} onPress={() => selectStyle(st)}
              style={[styles.wideCard, { borderColor: selected ? st.tint : 'rgba(245,239,227,0.12)' }, selected && { backgroundColor: st.tint + '18' }]}>
              <View style={styles.wideThumb}>
                <Image source={st.img} style={styles.thumbImg} resizeMode="cover" />
                <View style={[styles.badge, { backgroundColor: st.tint }]}>{badgeIcon(st.icon)}</View>
                <View style={styles.dayChip}><Text style={styles.dayChipTxt}>🔥 {st.req}</Text></View>
                {locked && <View style={styles.lockOverlay}><Text style={styles.lockEmoji}>🔒</Text></View>}
              </View>
              <View style={styles.wideContent}>
                <View style={styles.wideTopRow}>
                  <View style={[styles.statusPill, { borderColor: st.tint }]}>
                    <Text style={[styles.statusPillTxt, { color: st.tint }]}>{locked ? `Day ${st.req}` : 'Unlocked'}</Text>
                  </View>
                  <NeonStar size={18} />
                </View>
                <Text style={styles.wideName} numberOfLines={1}>{st.name}</Text>
                <Text style={styles.wideBlurb} numberOfLines={2}>{locked ? `Reach a ${st.req}-day streak to unlock` : st.blurb}</Text>
                <View style={[styles.wearBtn, styles.wideWear, locked ? styles.wearLocked : { backgroundColor: st.tint }]}>
                  <Text style={[styles.wearTxt, locked && styles.wearTxtLocked]}>{wearLabel(st, selected, locked)}</Text>
                </View>
              </View>
            </Pressable>
          );
        })()}

        {/* row: Radiant (day 35) + Legendary (day 90) */}
        <View style={[styles.grid, { marginTop: 14 }]}>{STYLES.slice(3, 5).map(renderCard)}</View>

      </ScrollView>

      {/* custom locked / coming-soon modal (never the default OS alert) */}
      <Modal visible={!!lockMsg} transparent animationType="fade" onRequestClose={() => setLockMsg(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setLockMsg(null)}>
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <Text style={styles.modalIcon}>🔒</Text>
            <Text style={styles.modalTitle}>{lockMsg?.title}</Text>
            <Text style={styles.modalBody}>{lockMsg?.body}</Text>
            <Pressable style={styles.modalBtn} onPress={() => setLockMsg(null)}>
              <Text style={styles.modalBtnTxt}>Got it</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: BG },

  heroBlock: { overflow: 'hidden' },
  header: { minHeight: 168, paddingHorizontal: 22, justifyContent: 'center' },
  heroLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '74%' },
  headerText: { maxWidth: '60%' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  title: { fontFamily: fonts.serif, fontSize: 38, color: CREAM, letterSpacing: -0.5, lineHeight: 42 },
  sparkle: { fontFamily: fonts.sans, fontSize: 13, color: '#f4b942', marginTop: 5 },
  sub: { fontFamily: fonts.sans, fontSize: 13, color: 'rgba(245,239,227,0.62)', lineHeight: 18, marginTop: 7 },

  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4, marginBottom: 12 },
  sectionLeaf: { opacity: 0.5 },
  sectionChip: { paddingHorizontal: 16, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(245,239,227,0.16)', backgroundColor: 'rgba(245,239,227,0.04)' },
  sectionChipTxt: { fontFamily: fonts.sansBold, fontSize: 11.5, letterSpacing: 1.6, color: 'rgba(245,239,227,0.75)' },

  grid: { flexDirection: 'row', gap: 14, paddingHorizontal: 18 },
  card: { flex: 1, backgroundColor: CARD_BG, borderWidth: 1, borderRadius: 22, padding: 10 },
  thumb: { height: 150, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.25)', overflow: 'hidden' },
  thumbImg: { width: '100%', height: '100%' },
  badge: { position: 'absolute', top: 9, left: 9, width: 29, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
  starPos: { position: 'absolute', top: 9, right: 9 },
  dayChip: { position: 'absolute', bottom: 9, left: 9, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(12,8,4,0.72)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.18)' },
  dayChipTxt: { fontFamily: fonts.sansBold, fontSize: 11.5, color: CREAM, letterSpacing: 0.2 },
  lockOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(10,7,4,0.55)', alignItems: 'center', justifyContent: 'center' },
  lockEmoji: { fontSize: 26 },
  cardName: { fontFamily: fonts.serifSemibold, fontSize: 19, color: CREAM, textAlign: 'center', marginTop: 9 },
  cardBlurb: { fontFamily: fonts.sans, fontSize: 12, color: 'rgba(245,239,227,0.6)', textAlign: 'center', marginTop: 3, lineHeight: 16, minHeight: 32 },
  wearBtn: { marginTop: 9, height: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  wearLocked: { backgroundColor: 'rgba(245,239,227,0.10)' },
  wearTxt: { fontFamily: fonts.sansBold, fontSize: 15, color: '#241811' },
  wearTxtLocked: { color: 'rgba(245,239,227,0.6)' },

  wideCard: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 18, marginTop: 14, borderWidth: 1, borderRadius: 22, backgroundColor: CARD_BG, padding: 10, gap: 14 },
  wideThumb: { width: 150, height: 172, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.25)', overflow: 'hidden' },
  wideContent: { flex: 1, justifyContent: 'center' },
  wideTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusPill: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  statusPillTxt: { fontFamily: fonts.sansBold, fontSize: 11.5, letterSpacing: 0.3 },
  wideName: { fontFamily: fonts.serifSemibold, fontSize: 21, color: CREAM, marginTop: 7 },
  wideBlurb: { fontFamily: fonts.sans, fontSize: 12.5, color: 'rgba(245,239,227,0.6)', marginTop: 2, lineHeight: 17 },
  wideWear: { marginTop: 10, alignSelf: 'stretch' },

  // custom locked / coming-soon modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(10,7,4,0.85)', alignItems: 'center', justifyContent: 'center', padding: 34 },
  modalSheet: { width: '100%', maxWidth: 320, backgroundColor: '#20160c', borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)', borderRadius: 22, padding: 24, alignItems: 'center' },
  modalIcon: { fontSize: 34, marginBottom: 10 },
  modalTitle: { fontFamily: fonts.serifSemibold, fontSize: 21, color: CREAM, textAlign: 'center' },
  modalBody: { fontFamily: fonts.sans, fontSize: 14, color: 'rgba(245,239,227,0.7)', textAlign: 'center', marginTop: 8, lineHeight: 20 },
  modalBtn: { alignSelf: 'stretch', height: 46, borderRadius: 999, marginTop: 20, backgroundColor: '#e8a3c4', alignItems: 'center', justifyContent: 'center' },
  modalBtnTxt: { fontFamily: fonts.sansBold, fontSize: 15, color: '#241811' },
});
