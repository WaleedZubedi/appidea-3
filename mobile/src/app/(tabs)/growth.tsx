import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { fonts } from '@/theme';
import { modeOf } from '@/game/engine';
import { useBixi } from '@/game/store';

const BG = '#181009';
const CREAM = '#f5efe3';
const DIM = 'rgba(245,239,227,0.55)';
const FAINT = 'rgba(245,239,227,0.38)';
const LINE = 'rgba(245,239,227,0.12)';
const CARD = '#231b14'; // opaque equivalent of the old translucent card - blocks the hero behind it
const ACCENT = '#f0895f';
const GREEN = '#8fcf9a';
const RAIL_OFF = 'rgba(245,239,227,0.14)';
const HERO = require('../../../assets/images/growth_hero.png');

type Milestone = { streak: number; title: string; desc: string; tint: string; img?: number; pairedOnly?: boolean; imgTop?: boolean; look?: boolean };
const MILESTONES: Milestone[] = [
  { streak: 0, title: 'The day you hatched', tint: '#9ccf8f', img: require('../../../assets/growth/day0.png'), look: true,
    desc: '{name} cracked out of his egg, tiny, curious, and all yours. This is where it began.' },
  { streak: 2, title: 'A little bigger', tint: '#7fc0a0', img: require('../../../assets/growth/day2.png'), look: true,
    desc: '{name} grows out of his baby self into Little {name}, a fresh look you can wear in the Wardrobe.' },
  { streak: 15, title: 'A flower crown', tint: '#e8a3c4', img: require('../../../assets/growth/day15.png'), imgTop: true, look: true,
    desc: '{name} blossoms, earning a flower crown and a whole new look you can wear in the Wardrobe.' },
  { streak: 30, title: 'A shy little dance', tint: '#e090b5', img: require('../../../assets/growth/dance.jpg'),
    desc: '{name} shows you a secret dance move he is far too shy to do for anyone else.' },
  { streak: 60, title: 'A song of his own', tint: '#63a9d6', img: require('../../../assets/growth/song.jpg'),
    desc: 'He hums a little tune he made up, just for the two of you.' },
  { streak: 90, title: 'A secret no one knows', tint: '#c9a2e0', img: require('../../../assets/growth/secret.jpg'),
    desc: '{name} leans in and whispers a secret only you two will ever hear.' },
  { streak: 120, title: 'A handmade gift', tint: '#f0895f', img: require('../../../assets/growth/gift.jpg'),
    desc: 'He leaves you a tiny pressed-flower keepsake he made himself.' },
  { streak: 150, title: 'A companion arrives', tint: '#5cc0b4', pairedOnly: true, img: require('../../../assets/growth/companion.jpg'),
    desc: '{name} feels safe enough to invite a little companion into your world.' },
  { streak: 180, title: 'Half a year of you', tint: '#f0c94a', img: require('../../../assets/growth/rareform.jpg'),
    desc: 'Six months together. {name} blooms into a rare form only devotion unlocks.' },
  { streak: 365, title: 'A year, together', tint: '#8fcf9a', img: require('../../../assets/growth/year.jpg'),
    desc: 'One whole year. {name} presses this season into a keepsake you will always have.' },
];

/** fire inside a progress ring - the streak-card icon. */
function FireRing({ prog, size = 48 }: { prog: number; size?: number }) {
  const STROKE = 4;
  const R = (size - STROKE) / 2;
  const C = 2 * Math.PI * R;
  const c = size / 2;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={c} cy={c} r={R} stroke="rgba(240,137,95,0.22)" strokeWidth={STROKE} fill="none" />
        <Circle cx={c} cy={c} r={R} stroke={ACCENT} strokeWidth={STROKE} fill="none"
          strokeDasharray={C} strokeDashoffset={C * (1 - Math.max(0, Math.min(1, prog)))} strokeLinecap="round" transform={`rotate(-90 ${c} ${c})`} />
      </Svg>
      <Text style={{ fontSize: 20 }}>🔥</Text>
    </View>
  );
}

export default function Growth() {
  const s = useBixi();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const paired = modeOf(s.keepers) === 'paired';
  const name = s.bixiName;
  const best = s.bestStreak;
  const streak = s.streak;

  const items = MILESTONES.map((m) => ({ ...m, reached: best >= m.streak && (!m.pairedOnly || paired) }));
  const nextIdx = items.findIndex((x) => !x.reached);
  const next = nextIdx >= 0 ? items[nextIdx] : null;
  const prevStreak = nextIdx > 0 ? items[nextIdx - 1].streak : 0;
  const prog = next ? Math.max(0, Math.min(1, (streak - prevStreak) / (next.streak - prevStreak))) : 1;

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 110 }} showsVerticalScrollIndicator={false}>

        {/* hero + title in one clipped block that scrolls away - the image is confined here and never bleeds behind the cards below */}
        <View style={[styles.heroBlock, { paddingTop: insets.top + 6 }]}>
          <View style={styles.heroLayer} pointerEvents="none">
            <Image source={HERO} style={StyleSheet.absoluteFill} contentFit="cover" />
            <LinearGradient colors={[BG, 'rgba(24,16,9,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 0.82, y: 0.5 }} style={StyleSheet.absoluteFill} />
            <LinearGradient colors={['transparent', BG]} start={{ x: 0.5, y: 0.5 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
            <LinearGradient colors={['rgba(24,16,9,0.5)', 'transparent']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.28 }} style={StyleSheet.absoluteFill} />
          </View>

          {/* ── header ── */}
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.eyebrow}>🌱 THE LONG GAME</Text>
              <Text style={styles.title}>Growth</Text>
              <Text style={styles.lede}>The longer you stay, the more {name} opens up. Every milestone streak unlocks a new moment together. ✦</Text>
            </View>
          </View>
        </View>

        {/* ── streak progress card ── */}
        <View style={styles.progressCard}>
          <FireRing prog={prog} />
          <View style={styles.progressMid}>
            <View style={styles.progressTopRow}>
              <Text style={styles.progressStreak}>{streak}-day streak</Text>
              {next ? <Text style={styles.progressCount}>{streak} / {next.streak}</Text> : null}
            </View>
            <View style={styles.barTrack}><View style={[styles.barFill, { width: `${prog * 100}%` }]} /></View>
            <Text style={styles.progressNext} numberOfLines={1}>
              {next
                ? `Next: ${next.title} at a ${next.streak}-day streak!`
                : `Every moment unlocked. ${name} adores you.`}
            </Text>
          </View>
        </View>

        {/* ── the timeline ── */}
        <View style={styles.timeline}>
          {items.map((m, i) => (
            <TimelineItem
              key={m.streak}
              m={m}
              name={name}
              streak={streak}
              isNext={i === nextIdx}
              paired={paired}
              isFirst={i === 0}
              isLast={i === items.length - 1}
              topOn={m.reached}
              bottomOn={i < items.length - 1 && items[i + 1].reached}
              onPress={m.reached && m.look ? () => router.push('/wardrobe') : undefined}
            />
          ))}
        </View>

        {/* ── keep-your-streak footer ── */}
        <View style={styles.footerCard}>
          <View style={styles.potCircle}><Text style={{ fontSize: 18 }}>🪴</Text></View>
          <View style={styles.flex1}>
            <Text style={styles.footerTitle}>Keep your streak alive!</Text>
            <Text style={styles.footerSub}>The more consistent you are, the more memories you unlock.</Text>
          </View>
          <View style={styles.fireChip}>
            <Text style={styles.fireSpark}>✦</Text>
            <Text style={styles.fire}>🔥</Text>
            <View><Text style={styles.streakNum}>{streak}</Text><Text style={styles.streakLbl}>day streak</Text></View>
          </View>
        </View>

      </ScrollView>
    </View>
  );
}

function TimelineItem({
  m, name, streak, isNext, paired, isFirst, isLast, topOn, bottomOn, onPress,
}: {
  m: Milestone & { reached: boolean }; name: string; streak: number; isNext: boolean; paired: boolean;
  isFirst: boolean; isLast: boolean; topOn: boolean; bottomOn: boolean; onPress?: () => void;
}) {
  const locked = !m.reached;
  const needsPartner = !!m.pairedOnly && !paired;
  const nodeColor = m.reached ? GREEN : isNext ? ACCENT : RAIL_OFF;
  const unlockProg = m.streak > 0 ? Math.max(0, Math.min(1, streak / m.streak)) : 1;
  return (
    <View style={styles.row}>
      {/* left rail */}
      <View style={styles.rail}>
        <View style={[styles.railSeg, { height: 30, opacity: isFirst ? 0 : 1 }, topOn && styles.railOn]} />
        <View style={[styles.node, { backgroundColor: m.reached ? nodeColor : BG, borderColor: nodeColor },
          isNext && styles.nodeGlow, m.reached && styles.nodeGlowGreen]} />
        <View style={[styles.railSeg, { flex: 1, opacity: isLast ? 0 : 1 }, bottomOn && styles.railOn]} />
      </View>

      {/* horizontal card */}
      <Pressable disabled={!onPress} onPress={onPress}
        style={({ pressed }) => [styles.card, isNext && styles.cardNext, m.reached && m.look && styles.cardReached, pressed && onPress ? { opacity: 0.85 } : null]}>
        <View style={styles.cardThumb}>
          {m.img ? (
            <Image source={m.img} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={m.imgTop ? 'top' : 'center'} transition={200} />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: m.tint + '22' }]} />
          )}
          {locked && <View style={[StyleSheet.absoluteFill, styles.slotScrim]} />}
          {locked && <View style={styles.lockCircle}><Text style={styles.lockEmoji}>🔒</Text></View>}
          <Text style={styles.thumbStar}>⭐</Text>
        </View>

        <View style={styles.cardContent}>
          <View style={styles.metaRow}>
            <View style={[styles.dayChip, { borderColor: m.tint + '66' }]}>
              <Text style={[styles.dayChipTxt, { color: m.tint }]}>🌱 DAY {m.streak}</Text>
            </View>
            {m.reached
              ? <View style={styles.unlockedPill}><Text style={styles.unlockedTxt}>✓ Unlocked</Text></View>
              : isNext ? <Text style={styles.nextTag}>next up</Text> : null}
          </View>
          <Text style={[styles.cardTitle, locked && { color: 'rgba(245,239,227,0.82)' }]}>{m.title}</Text>
          <Text style={[styles.cardDesc, locked && { color: FAINT }]} numberOfLines={2}>{m.desc.replace(/\{name\}/g, name)}</Text>

          {m.reached && m.look ? (
            <Text style={styles.wearLink}>Tap to wear in Wardrobe ›</Text>
          ) : locked ? (
            <View style={styles.unlockRow}>
              <View style={styles.unlockTrack}><View style={[styles.unlockFill, { width: `${unlockProg * 100}%` }]} /></View>
              <Text style={styles.unlockTxt}>{needsPartner ? 'Needs a co-parent' : `${streak} / ${m.streak} days to unlock`}</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  flex1: { flex: 1 },

  // header + hero
  heroBlock: { overflow: 'hidden' },
  header: { minHeight: 168, paddingHorizontal: 22, justifyContent: 'center' },
  heroLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '74%' },
  headerText: { maxWidth: '62%' },
  eyebrow: { fontFamily: fonts.sansBold, fontSize: 11.5, letterSpacing: 1.4, color: ACCENT },
  title: { fontFamily: fonts.serifSemibold, fontSize: 36, color: CREAM, marginTop: 4, letterSpacing: -0.4, lineHeight: 40 },
  lede: { fontFamily: fonts.sans, fontSize: 13.5, color: DIM, marginTop: 6, lineHeight: 20 },

  // streak card
  progressCard: { flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 18, marginTop: 8, padding: 15, borderRadius: 18, backgroundColor: CARD, borderWidth: 1, borderColor: LINE },
  progressMid: { flex: 1 },
  progressTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressStreak: { fontFamily: fonts.sansBold, fontSize: 16, color: CREAM },
  progressCount: { fontFamily: fonts.mono, fontSize: 12.5, color: DIM },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: 'rgba(245,239,227,0.12)', overflow: 'hidden', marginTop: 9 },
  barFill: { height: 8, borderRadius: 4, backgroundColor: GREEN },
  progressNext: { fontFamily: fonts.sans, fontSize: 12, color: DIM, marginTop: 8 },

  // timeline
  timeline: { marginTop: 18, paddingLeft: 18, paddingRight: 18 },
  row: { flexDirection: 'row', alignItems: 'stretch' },
  rail: { width: 26, alignItems: 'center' },
  railSeg: { width: 2, backgroundColor: RAIL_OFF },
  railOn: { backgroundColor: 'rgba(143,207,154,0.5)' },
  node: { width: 15, height: 15, borderRadius: 8, borderWidth: 2 },
  nodeGlow: { shadowColor: ACCENT, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  nodeGlowGreen: { shadowColor: GREEN, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },

  card: { flex: 1, flexDirection: 'row', marginLeft: 10, marginBottom: 14, borderRadius: 20, backgroundColor: CARD, borderWidth: 1, borderColor: LINE, overflow: 'hidden', minHeight: 134 },
  cardNext: { borderColor: 'rgba(240,137,95,0.5)' },
  cardReached: { borderColor: 'rgba(143,207,154,0.4)' },
  cardThumb: { width: 118, backgroundColor: 'rgba(0,0,0,0.25)' },
  slotScrim: { backgroundColor: 'rgba(10,8,4,0.5)' },
  lockCircle: { position: 'absolute', top: '50%', left: '50%', width: 40, height: 40, borderRadius: 20, marginLeft: -20, marginTop: -20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(12,8,4,0.5)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.3)' },
  lockEmoji: { fontSize: 18 },
  thumbStar: { position: 'absolute', top: 8, right: 8, fontSize: 13, opacity: 0.9 },

  cardContent: { flex: 1, padding: 13, justifyContent: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  dayChip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  dayChipTxt: { fontFamily: fonts.sansBold, fontSize: 10.5, letterSpacing: 0.4 },
  unlockedPill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(143,207,154,0.16)', borderWidth: 1, borderColor: 'rgba(143,207,154,0.4)' },
  unlockedTxt: { fontFamily: fonts.sansBold, fontSize: 10.5, color: GREEN },
  nextTag: { fontFamily: fonts.sansBold, fontSize: 10.5, color: ACCENT },
  cardTitle: { fontFamily: fonts.serifSemibold, fontSize: 18, color: CREAM, letterSpacing: -0.2 },
  cardDesc: { fontFamily: fonts.sans, fontSize: 12.5, color: DIM, lineHeight: 17, marginTop: 3 },
  wearLink: { fontFamily: fonts.sansSemibold, fontSize: 12.5, color: GREEN, marginTop: 8 },
  unlockRow: { marginTop: 9 },
  unlockTrack: { height: 5, borderRadius: 3, backgroundColor: 'rgba(245,239,227,0.12)', overflow: 'hidden' },
  unlockFill: { height: 5, borderRadius: 3, backgroundColor: ACCENT },
  unlockTxt: { fontFamily: fonts.sansSemibold, fontSize: 11, color: ACCENT, marginTop: 5 },

  // footer
  footerCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 18, marginTop: 4, padding: 14, borderRadius: 18, backgroundColor: CARD, borderWidth: 1, borderColor: LINE },
  potCircle: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(143,207,154,0.14)', borderWidth: 1, borderColor: 'rgba(143,207,154,0.4)' },
  footerTitle: { fontFamily: fonts.sansBold, fontSize: 14.5, color: CREAM },
  footerSub: { fontFamily: fonts.sans, fontSize: 12, color: DIM, marginTop: 2, lineHeight: 16 },
  fireChip: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  fireSpark: { fontSize: 10, color: ACCENT },
  fire: { fontSize: 18 },
  streakNum: { fontFamily: fonts.sansBold, fontSize: 18, color: ACCENT, lineHeight: 20 },
  streakLbl: { fontFamily: fonts.sans, fontSize: 9.5, color: DIM },
});
