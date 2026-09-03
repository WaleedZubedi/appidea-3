/**
 * Accessories — every skin is a wide-row card (like the 1.0.4 Growing Bixi row).
 * Freemium model:
 *   Free skins  (Baby, Little, Growing) unlock by streak, then equip.
 *   Paid skins  (Heart Glasses, Radiant, Legendary) always show price + coin
 *               icon and are buyable immediately (no "coming soon" gate).
 * Preview button is available for every skin that has a pet.mp4 clip, whether
 * or not the user owns it — tap to loop the pet animation in a modal.
 */
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { useVideoPlayer, VideoView } from 'expo-video';

import { useBixi } from '@/game/store';
import type { BixiStyle, SkinKey } from '@/game/types';
import { buySkin, equipSkin } from '@/lib/api';
import { IS_ONLINE } from '@/lib/config';
import { tapHaptic } from '@/lib/haptics';
import { fonts } from '@/theme/typography';

const IMG_BABY = require('../../../assets/growth/day0.png');
const IMG_LITTLE = require('../../../assets/growth/day2.png');
const IMG_GROWING = require('../../../assets/growth/day15.png');
const IMG_HEART = require('../../../assets/images/skin_card_glasses.png');
const IMG_RADIANT = require('../../../assets/growth/rareform.jpg');
const IMG_LEGENDARY = require('../../../assets/growth/secret.jpg'); // placeholder — swap when clips ship
const HERO = require('../../../assets/images/wardrobe_hero.png');
const COIN_IMG = require('../../../assets/images/coin.png');

// Preview clips — pet.mp4 per skin. Loops in the preview modal.
const PET_VIDEOS: Record<SkinKey, number | null> = {
  original:  require('../../../assets/bixi/pet.mp4'),
  little:    require('../../../assets/bixi/lil_pet.mp4'),
  upgraded:  require('../../../assets/bixi/up_pet.mp4'),
  glasses:   require('../../../assets/bixi/glasses/glassesbixipet.mp4'),
  radiant:   require('../../../assets/bixi/radiant/pet.mp4'),
  legendary: require('../../../assets/bixi/legendary/pet.mp4'),
};

const CREAM = '#f5efe3';
const BG = '#140e08';
const CARD_BG = '#1f1913';

type SkinDef = {
  key: SkinKey;
  name: string;
  blurb: string;
  img: number;
  req: number;         // streak day to unlock (free skins). 0 = free from day 1.
  price?: number;      // if set, buyable for coins (no streak requirement)
  tint: string;
  icon: 'leaf' | 'flower' | 'star' | 'heart';
  // Optional zoom applied to the card image inside its 150×172 thumb. Use it
  // when the character is small in a wide-shot scene (e.g. Heart Glasses' room
  // render) so the pet reads clearly at card size. Values > 1 zoom in.
  imgScale?: number;
};

// ── icons ──────────────────────────────────────────────────────────────────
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
function HeartBadge() {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24">
      <Path d="M12 21s-7-4.5-9.3-9.4C1 8 3.6 5 6.7 5c2 0 3.4 1 4.3 2.4C11.9 6 13.3 5 15.3 5c3.1 0 5.7 3 4 6.6C19 16.5 12 21 12 21Z" fill="#fff" />
    </Svg>
  );
}
const badgeIcon = (icon: SkinDef['icon']) =>
  icon === 'leaf' ? <LeafIcon /> :
  icon === 'flower' ? <FlowerIcon /> :
  icon === 'heart' ? <HeartBadge /> :
  <StarBadge />;

// Small play-triangle for the preview button
function PlayGlyph({ color = '#241811' }: { color?: string }) {
  return (
    <Svg width={11} height={11} viewBox="0 0 12 12">
      <Path d="M2.5 1.5L10 6L2.5 10.5Z" fill={color} />
    </Svg>
  );
}

/**
 * Keyed preview player. React remounts on `src` change → `useVideoPlayer`
 * spins up a fresh native player with the correct source from frame 0. Kills
 * the "previous clip's last frame stays on screen while replaceAsync races
 * play()" glitch that plagued the shared-player approach.
 */
function PreviewPlayer({ src, style }: { src: number; style: object }) {
  const p = useVideoPlayer(src, (player) => {
    player.loop = true;
    player.muted = true;
    // .play() inside the setup callback → the player is only newly created at
    // first mount, so this fires exactly once for this source, no races.
    try { player.play(); } catch {}
  });
  return (
    <VideoView
      player={p}
      style={style as never}
      contentFit="cover"
      nativeControls={false}
      allowsVideoFrameAnalysis={false}
    />
  );
}

export default function Accessories() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const s = useBixi();
  const requestOpenBuyCoins = useBixi((st) => st.requestOpenBuyCoins);
  const [busy, setBusy] = useState(false);
  const [lockMsg, setLockMsg] = useState<{ title: string; body: string } | null>(null);
  const [previewKey, setPreviewKey] = useState<SkinKey | null>(null);

  // Not enough coins to buy this skin → jump to the Gifts tab and pop the
  // Get-Bixi-Coins IAP sheet. Beats a generic "grab more from Gifts" alert.
  const routeToBuyCoins = () => {
    requestOpenBuyCoins();
    try { router.push('/(tabs)/gift'); } catch {}
  };

  const best = s.bestStreak ?? 0;
  const coins = s.walletCoins ?? 0;
  const owned = new Set<SkinKey>((s.ownedSkins ?? ['original']) as SkinKey[]);
  owned.add('original');
  const equipped: SkinKey = (s.equippedSkin ?? (s.bixiStyle as SkinKey) ?? 'original');
  const bixiName = s.bixiName || 'Bixi';
  const pairId = s.pairId;

  const SKINS: SkinDef[] = [
    { key: 'original',  name: `Baby ${bixiName}`,      img: IMG_BABY,      blurb: 'The one you hatched.',                 req: 0,                        tint: '#8aa85a', icon: 'leaf' },
    { key: 'little',    name: `Little ${bixiName}`,    img: IMG_LITTLE,    blurb: 'A little bigger, a little bolder.',    req: 2,                        tint: '#e0a94a', icon: 'leaf' },
    { key: 'upgraded',  name: `Growing ${bixiName}`,   img: IMG_GROWING,   blurb: 'All grown up, with a flower crown.',   req: 10,                       tint: '#cf7ba1', icon: 'flower' },
    { key: 'glasses',   name: `Heart Glasses`,         img: IMG_HEART,     blurb: 'Pink hearts for Growing Bixi.',        req: 0, price: 300,            tint: '#e8a3c4', icon: 'heart', imgScale: 1.65 },
    { key: 'radiant',   name: `Radiant ${bixiName}`,   img: IMG_RADIANT,   blurb: 'A rare, radiant form.',                req: 0, price: 1200,           tint: '#f0c94a', icon: 'star', imgScale: 1.24 },
    { key: 'legendary', name: `Legendary ${bixiName}`, img: IMG_LEGENDARY, blurb: 'The rarest form. One of a kind.',       req: 0, price: 2500,           tint: '#c78bff', icon: 'star' },
  ];

  const isOwned = (st: SkinDef) => owned.has(st.key);
  const isLocked = (st: SkinDef) => {
    if (isOwned(st)) return false;
    if (st.price != null) return false;      // paid skins are always buyable → never "locked"
    return best < st.req;                    // free streak-earned skins still gated
  };

  const doEquip = async (st: SkinDef) => {
    if (!pairId || st.key === equipped) return;
    tapHaptic();
    const prevEquipped = equipped;
    const prevStyle = s.bixiStyle;
    // Every SkinKey now has full BixiHero + GiftDelivery clips wired.
    const asStyle: BixiStyle = st.key as BixiStyle;
    useBixi.setState({ equippedSkin: st.key, bixiStyle: asStyle });
    if (!IS_ONLINE) return;
    setBusy(true);
    try {
      const r = await equipSkin(pairId, st.key);
      useBixi.setState({
        equippedSkin: (r.equipped_skin as SkinKey) ?? st.key,
        ownedSkins: (r.owned_skins as SkinKey[]) ?? Array.from(owned),
        walletCoins: r.coins ?? coins,
      });
    } catch {
      useBixi.setState({ equippedSkin: prevEquipped, bixiStyle: prevStyle });
      Alert.alert('Could not switch', 'Please try again.');
    } finally { setBusy(false); }
  };

  const doBuy = async (st: SkinDef) => {
    if (!pairId) return;
    // price == 0 → streak-claim path (no coin gate); price > 0 → coin gate as normal
    if (st.price == null) return;
    if (st.price > 0 && coins < st.price) { routeToBuyCoins(); return; }
    tapHaptic();
    setBusy(true);
    try {
      const r = await buySkin(pairId, st.key);
      if (r.ok) {
        useBixi.setState({
          ownedSkins: (r.owned_skins as SkinKey[]) ?? [...Array.from(owned), st.key],
          equippedSkin: (r.equipped_skin as SkinKey) ?? st.key,
          walletCoins: r.coins ?? coins,
        });
      } else if (r.error === 'not_enough_coins') {
        // server-side race: our local coin count was stale. Route to the buy
        // sheet so the user can top up rather than see a dead-end message.
        routeToBuyCoins();
      }
    } catch {
      Alert.alert('Could not buy', 'Please try again.');
    } finally { setBusy(false); }
  };

  const onCardPress = (st: SkinDef) => {
    if (busy) return;
    if (isOwned(st)) { void doEquip(st); return; }
    // Free streak-earned skin, streak met → claim via buy_skin (server charges 0 coins)
    if (st.price == null && st.req > 0 && best >= st.req) { void doBuy({ ...st, price: 0 }); return; }
    if (st.price != null) { void doBuy(st); return; }
    // Free streak skin, streak NOT met → gentle nudge
    setLockMsg({ title: 'Locked', body: `Reach a ${st.req}-day streak to unlock ${st.name}.` });
  };

  const renderWideCard = (st: SkinDef) => {
    const selected = st.key === equipped;
    const locked = isLocked(st);
    const canPreview = PET_VIDEOS[st.key] != null;
    const isFree = st.price == null;
    // Free streak skin whose streak requirement is met but not yet claimed —
    // functionally usable (onCardPress claims it for 0 coins), so it should
    // read as "Wear" not "Reach day N".
    const streakClaimable = isFree && st.req > 0 && best >= st.req && !isOwned(st);
    const readyToWear = isOwned(st) || streakClaimable;
    const showPrice = !selected && !isOwned(st) && !isFree;
    const wearLabel = selected ? 'Wearing ✓'
      : readyToWear ? 'Wear'
      : isFree ? `Reach day ${st.req}`
      : 'Buy';
    // Sub-line under the status pill:
    //   Baby (req 0, free)          → "Default"
    //   Free streak skin, locked    → "Unlocks at N day streak"
    //   Free streak skin, unlocked  → "N day streak"
    //   Paid skins                  → "N coins"
    const subLine = isFree
      ? (st.req === 0
          ? 'Default'
          : locked
            ? `Unlocks at ${st.req} day streak`
            : `${st.req} day streak`)
      : `${st.price} coins`;
    // Outline uses a warm tinted stroke (dimmed when not selected) so cards
    // read as their own personality even in the unselected state.
    const outlineColor = selected ? st.tint : st.tint + '66';
    return (
      <Pressable key={st.key} onPress={() => onCardPress(st)}
        style={[styles.wideCard, { borderColor: outlineColor }, selected && { backgroundColor: st.tint + '18' }]}>
        <View style={styles.wideThumb}>
          <Image
            source={st.img}
            style={[styles.thumbImg, st.imgScale ? { transform: [{ scale: st.imgScale }] } : null]}
            resizeMode="cover"
          />
          <View style={[styles.badge, { backgroundColor: st.tint }]}>{badgeIcon(st.icon)}</View>
        </View>
        <View style={styles.wideContent}>
          <View style={styles.wideTopRow}>
            <View style={[styles.statusPill, { borderColor: st.tint }]}>
              <Text style={[styles.statusPillTxt, { color: st.tint }]}>
                {readyToWear ? 'Unlocked' : isFree ? 'Locked' : 'For sale'}
              </Text>
            </View>
            <NeonStar size={18} />
          </View>
          <Text style={styles.subLine}>{subLine}</Text>
          <Text style={styles.wideName} numberOfLines={1}>{st.name}</Text>
          <Text style={styles.wideBlurb} numberOfLines={2}>
            {locked && isFree ? `Reach a ${st.req}-day streak to unlock` : st.blurb}
          </Text>
          <View style={styles.actionRow}>
            {canPreview ? (
              <Pressable
                onPress={(e) => { e.stopPropagation?.(); tapHaptic(); setPreviewKey(st.key); }}
                hitSlop={6}
                style={[styles.previewBtn, { borderColor: st.tint }]}
              >
                <PlayGlyph color={st.tint} />
                <Text style={[styles.previewBtnTxt, { color: st.tint }]}>Preview</Text>
              </Pressable>
            ) : null}
            <View style={[
              styles.wearBtn,
              styles.wearBtnFlex,
              (locked && isFree) ? styles.wearLocked : { backgroundColor: st.tint },
            ]}>
              {showPrice ? (
                <View style={styles.wearRow}>
                  <Text style={styles.wearTxt}>{wearLabel}</Text>
                  <Image source={COIN_IMG} style={styles.wearCoin} />
                  <Text style={styles.wearTxt}>{st.price}</Text>
                </View>
              ) : (
                <Text style={[styles.wearTxt, (locked && isFree) && styles.wearTxtLocked]}>{wearLabel}</Text>
              )}
            </View>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.wrap}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 110 }} showsVerticalScrollIndicator={false}>

        {/* hero + title */}
        <View style={[styles.heroBlock, { paddingTop: insets.top + 6 }]}>
          <View style={styles.heroLayer} pointerEvents="none">
            <ExpoImage source={HERO} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ top: '20%', left: '64%' }} />
            <LinearGradient colors={[BG, 'rgba(20,14,8,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 0.82, y: 0.5 }} style={StyleSheet.absoluteFill} />
            <LinearGradient colors={['transparent', BG]} start={{ x: 0.5, y: 0.42 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
            <LinearGradient colors={['rgba(20,14,8,0.5)', 'transparent']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.28 }} style={StyleSheet.absoluteFill} />
          </View>

          <View style={styles.header}>
            <View style={styles.headerText}>
              <View style={styles.titleRow}>
                <Text style={styles.title}>Accessories</Text>
                <Text style={styles.sparkle}>✦</Text>
              </View>
              <Text style={styles.subTitle}>Pick {bixiName}’s look</Text>
              <Text style={styles.tagline}>You and your co-parent both see the same one</Text>
            </View>
          </View>
        </View>

        {/* every skin as a wide-row card */}
        {SKINS.map(renderWideCard)}

      </ScrollView>

      {/* Preview modal — loops the tapped skin's pet.mp4. Center-crop, dark bg.
          The PreviewPlayer is keyed on the source so React fully remounts the
          native player when a different card is tapped; no source-swap race. */}
      <Modal visible={!!previewKey} transparent animationType="fade" onRequestClose={() => setPreviewKey(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setPreviewKey(null)}>
          <Pressable style={styles.previewBox} onPress={() => {}}>
            {previewKey && PET_VIDEOS[previewKey] ? (
              <PreviewPlayer
                key={String(PET_VIDEOS[previewKey])}
                src={PET_VIDEOS[previewKey] as number}
                style={styles.previewVideo}
              />
            ) : null}
            <Pressable onPress={() => setPreviewKey(null)} hitSlop={12} style={styles.previewClose}>
              <Text style={styles.previewCloseTxt}>✕</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* locked / not-enough-coins modal */}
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
  title: { fontFamily: fonts.fredoka, fontSize: 38, color: CREAM, letterSpacing: -0.5, lineHeight: 42 },
  sparkle: { fontFamily: fonts.fredoka, fontSize: 13, color: '#f4b942', marginTop: 5 },
  sub: { fontFamily: fonts.fredoka, fontSize: 13, color: 'rgba(245,239,227,0.62)', lineHeight: 18, marginTop: 7 },
  // Section-heading style beneath the big Accessories title.
  subTitle: { fontFamily: fonts.fredokaSemibold, fontSize: 16, color: CREAM, marginTop: 8, letterSpacing: -0.2 },
  // Small tagline beneath the sub-heading.
  tagline: { fontFamily: fonts.fredoka, fontSize: 12.5, color: 'rgba(245,239,227,0.55)', marginTop: 4, lineHeight: 17 },

  thumbImg: { width: '100%', height: '100%' },
  badge: { position: 'absolute', top: 9, left: 9, width: 29, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
  dayChip: { position: 'absolute', bottom: 9, left: 9, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(12,8,4,0.72)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.18)' },
  dayChipTxt: { fontFamily: fonts.fredokaSemibold, fontSize: 11.5, color: CREAM, letterSpacing: 0.2 },
  chipCoin: { width: 12, height: 12 },
  wearBtn: { marginTop: 9, height: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  wearLocked: { backgroundColor: 'rgba(245,239,227,0.10)' },
  wearRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  wearCoin: { width: 15, height: 15 },
  wearTxt: { fontFamily: fonts.fredokaSemibold, fontSize: 15, color: '#241811' },
  wearTxtLocked: { color: 'rgba(245,239,227,0.6)' },

  // The wide-row card that every skin uses now. Border is tinted per skin
  // (renderer sets `borderColor` inline) with a soft shadow to lift it.
  wideCard: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 18, marginTop: 14,
    borderWidth: 1.5, borderRadius: 22,
    backgroundColor: CARD_BG, padding: 10, gap: 14,
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  wideThumb: { width: 150, height: 172, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.25)', overflow: 'hidden' },
  wideContent: { flex: 1, justifyContent: 'center' },
  wideTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusPill: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  statusPillTxt: { fontFamily: fonts.fredokaSemibold, fontSize: 11.5, letterSpacing: 0.3 },
  // Small caption directly under the status pill: "Default", "N days streak", "N coins".
  subLine: { fontFamily: fonts.fredoka, fontSize: 11.5, color: 'rgba(245,239,227,0.55)', marginTop: 4, letterSpacing: 0.3 },
  wideName: { fontFamily: fonts.fredokaSemibold, fontSize: 21, color: CREAM, marginTop: 6 },
  wideBlurb: { fontFamily: fonts.fredoka, fontSize: 12.5, color: 'rgba(245,239,227,0.6)', marginTop: 2, lineHeight: 17 },

  // Bottom of the right column: preview stacked above a full-width Wear/Buy.
  actionRow: { flexDirection: 'column', alignSelf: 'stretch', gap: 6, marginTop: 10 },
  previewBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
    alignSelf: 'stretch',
    paddingHorizontal: 12, height: 32, borderRadius: 999,
    borderWidth: 1.5, backgroundColor: 'rgba(245,239,227,0.06)',
  },
  previewBtnTxt: { fontFamily: fonts.fredokaSemibold, fontSize: 12, letterSpacing: 0.2 },
  wearBtnFlex: { alignSelf: 'stretch', marginTop: 0 },
  previewBox: { alignItems: 'center', justifyContent: 'center' },
  previewVideo: { width: 320, height: 320, borderRadius: 28, backgroundColor: '#000', overflow: 'hidden' },
  previewClose: {
    marginTop: 22, width: 46, height: 46, borderRadius: 23,
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.28)',
    backgroundColor: 'rgba(245,239,227,0.10)',
    alignItems: 'center', justifyContent: 'center',
  },
  previewCloseTxt: { fontFamily: fonts.fredokaSemibold, fontSize: 20, color: CREAM, lineHeight: 22 },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(10,7,4,0.85)', alignItems: 'center', justifyContent: 'center', padding: 34 },
  modalSheet: { width: '100%', maxWidth: 320, backgroundColor: '#20160c', borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)', borderRadius: 22, padding: 24, alignItems: 'center' },
  modalIcon: { fontSize: 34, marginBottom: 10 },
  modalTitle: { fontFamily: fonts.fredokaSemibold, fontSize: 21, color: CREAM, textAlign: 'center' },
  modalBody: { fontFamily: fonts.fredoka, fontSize: 14, color: 'rgba(245,239,227,0.7)', textAlign: 'center', marginTop: 8, lineHeight: 20 },
  modalBtn: { alignSelf: 'stretch', height: 46, borderRadius: 999, marginTop: 20, backgroundColor: '#e8a3c4', alignItems: 'center', justifyContent: 'center' },
  modalBtnTxt: { fontFamily: fonts.fredokaSemibold, fontSize: 15, color: '#241811' },
});
