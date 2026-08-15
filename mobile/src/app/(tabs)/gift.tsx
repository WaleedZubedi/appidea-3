import { useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useBixi } from '@/game/store';
import type { BixiStyle } from '@/game/types';
import { giftState, sendGift, type GiftKind } from '@/lib/api';
import { IS_ONLINE } from '@/lib/config';
import { buyCoins, getCoinPacks, type CoinPack } from '@/lib/iap';
import { useAuth } from '@/lib/session';
import { HugNameBubbles } from '@/ui/GiftDelivery';
import { fonts } from '@/theme/typography';

const UNLOCK_STREAK = 10;
const GIFT_COST = 5;
const COIN = require('../../../assets/images/coin.png');
const IMG_FLOWER = require('../../../assets/images/gift_flower.png');
const IMG_HUG = require('../../../assets/images/gift_hug.png');
// preview clips per skin - the preview shows what the partner will actually see
const HUG_GIVE: Record<BixiStyle, number> = {
  original: require('../../../assets/bixi/hug_give.mp4'),
  little: require('../../../assets/bixi/lil_hug_give.mp4'),
  upgraded: require('../../../assets/bixi/up_hug_give.mp4'),
};
const FLOWER_GIVE: Record<BixiStyle, number> = {
  original: require('../../../assets/bixi/flower_give.mp4'),
  little: require('../../../assets/bixi/lil_flower_give.mp4'),
  upgraded: require('../../../assets/bixi/up_flower_give.mp4'),
};

type GiftDef = { kind: GiftKind; name: string; img: number; desc: string };

const cap = (s?: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const pick = (arr: string[]) => arr[Math.floor(Math.random() * arr.length)];

const SENT_LINES: Record<GiftKind, string[]> = {
  flower: [
    '{bixi} is a little shy - but he’ll hand the flower to {partner} 🌸',
    '{bixi} picked a flower just for {partner}',
    'a flower for {partner}, carried over by {bixi}',
    '{bixi} is tip-toeing over to give {partner} a flower',
  ],
  hug: [
    '{me} & {partner}’s hug is waiting - it plays the moment {partner} opens the app 🤗',
    'a hug from {me}, waiting for {partner} to open the app',
    '{partner} has a hug from {me} waiting for them 🤗',
    '{me} sent {partner} a hug - it’ll wrap them up when they next open the app',
  ],
};

export default function Gift() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const s = useBixi();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<GiftKind | null>(null);
  const [confirm, setConfirm] = useState<GiftDef | null>(null);
  const [sent, setSent] = useState<{ img: number; line: string } | null>(null);
  // buy-coins sheet
  const [buyOpen, setBuyOpen] = useState(false);
  const [packs, setPacks] = useState<CoinPack[]>([]);
  const [loadingPacks, setLoadingPacks] = useState(false);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [buyNote, setBuyNote] = useState<string | null>(null);

  // load the coin packs from the store whenever the sheet opens
  useEffect(() => {
    if (!buyOpen) return;
    let alive = true;
    setLoadingPacks(true);
    getCoinPacks().then((p) => { if (alive) { setPacks(p); setLoadingPacks(false); } });
    return () => { alive = false; };
  }, [buyOpen]);

  const openBuy = () => { setBuyNote(null); setBuyOpen(true); };

  // coins are credited server-side by the RevenueCat webhook - poll the wallet a
  // few times after a purchase for the balance to land.
  const refreshWallet = async (prev: number): Promise<boolean> => {
    if (!s.pairId) return false;
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const g = await giftState(s.pairId);
        useBixi.setState({ walletCoins: g.coins, freeGiftsUsed: g.free_used ?? [], pendingGifts: g.pending ?? [] });
        if (g.coins > prev) return true;
      } catch { /* keep polling */ }
    }
    return false;
  };

  const doBuy = async (pack: CoinPack) => {
    if (buyingId) return;
    setBuyingId(pack.productId);
    setBuyNote(null);
    // capture the true pre-purchase balance (fresh, not a stale render value) so the
    // "coins landed" check can't false-negative on the shared wallet.
    let base = s.walletCoins;
    if (s.pairId) {
      try { const g0 = await giftState(s.pairId); base = g0.coins; useBixi.setState({ walletCoins: g0.coins }); } catch { /* keep render value */ }
    }
    const res = await buyCoins(pack.product, useAuth.getState().userId);
    if (res === 'cancelled') { setBuyingId(null); return; }
    if (res === 'error') { setBuyingId(null); setBuyNote('Something went wrong - you were not charged.'); return; }
    setBuyNote('Purchase complete - adding your coins…');
    const landed = await refreshWallet(base);
    setBuyingId(null);
    setBuyNote(landed ? `${pack.coins} coins added! 🎉` : 'Purchase complete - your coins will appear in a moment.');
  };

  const unlocked = (s.bestStreak ?? 0) >= UNLOCK_STREAK;
  const paired = s.keepers.length >= 2;
  const bixiName = s.bixiName || 'Bixi';
  const self = s.keepers.find((k) => k.isSelf);
  const partner = s.keepers.find((k) => !k.isSelf);
  const myName = cap(self?.name && self.name !== 'You' && self.name !== 'Your person' ? self.name : '') || 'you';
  const partnerName = cap(partner?.name && partner.name !== 'Your person' ? partner.name : '') || 'your person';

  const skin = (s.bixiStyle ?? 'original') as BixiStyle;
  const hugPreview = useVideoPlayer(HUG_GIVE[skin], (p) => { p.loop = true; p.muted = true; });
  const flowerPreview = useVideoPlayer(FLOWER_GIVE[skin], (p) => { p.loop = true; p.muted = true; });
  const previewPlayer = preview === 'flower' ? flowerPreview : hugPreview;
  // keep the preview clips matched to the currently-worn skin
  useEffect(() => {
    void hugPreview.replaceAsync(HUG_GIVE[skin]).catch(() => {});
    void flowerPreview.replaceAsync(FLOWER_GIVE[skin]).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skin]);
  useEffect(() => {
    if (!preview) { try { hugPreview.pause(); flowerPreview.pause(); } catch {} return; }
    const p = preview === 'flower' ? flowerPreview : hugPreview;
    try { p.currentTime = 0; p.play(); } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);
  // refresh coins + the sent-pending lock whenever the tab opens
  useEffect(() => {
    if (!IS_ONLINE || !s.pairId) return;
    giftState(s.pairId).then((g) => useBixi.setState({ walletCoins: g.coins, freeGiftsUsed: g.free_used ?? [], pendingGifts: g.pending ?? [], giftSentPending: g.sent_pending ?? false })).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pairId]);

  const sentPending = s.giftSentPending;
  const GIFTS: GiftDef[] = [
    { kind: 'hug', name: 'Virtual hug', img: IMG_HUG, desc: 'A warm hug for your person.' },
    { kind: 'flower', name: 'Flower', img: IMG_FLOWER, desc: 'A flower, just because.' },
  ];
  const previewCaption = preview === 'flower'
    ? `A flower, hand-delivered by ${bixiName} 🌸`
    : `A hug from ${bixiName}`;

  const openSend = (g: GiftDef) => {
    if (busy) return;
    if (!unlocked) { Alert.alert('Locked', `Reach a ${UNLOCK_STREAK}-day streak to send gifts.`); return; }
    if (!paired) { Alert.alert('No co-parent yet', 'Invite your person first to send them a gift.'); return; }
    // no send-lock: extra gifts are allowed and play one after another for the
    // recipient. We just show a gentle "waiting for {name}" note below.
    setConfirm(g);
  };

  const doSend = async (g: GiftDef) => {
    if (!s.pairId) return;
    setConfirm(null);
    setBusy(true);
    try {
      const r = await sendGift(s.pairId, g.kind);
      useBixi.setState({ walletCoins: r.coins, freeGiftsUsed: [...new Set([...s.freeGiftsUsed, g.kind])], giftSentPending: true });
      setSent({ img: g.img, line: pick(SENT_LINES[g.kind]).replace(/\{bixi\}/g, bixiName).replace(/\{partner\}/g, partnerName).replace(/\{me\}/g, myName) });
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (msg.includes('insufficient_coins')) openBuy();
      else if (msg.includes('no_partner')) Alert.alert('No co-parent yet', 'Invite your person first to send a gift.');
      else Alert.alert('Couldn’t send', 'Please try again in a moment.');
    } finally { setBusy(false); }
  };

  const CoinCost = () => (
    <View style={styles.sendRow}>
      <Text style={styles.sendLabel}>Send</Text>
      <Image source={COIN} style={styles.coinMini} />
      <Text style={styles.sendLabel}>{GIFT_COST}</Text>
    </View>
  );

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 10 }]}>
      <View style={styles.head}>
        <Text style={styles.title}>Gifts</Text>
        <Pressable style={styles.coinWrap} onPress={openBuy} hitSlop={8}>
          <Image source={COIN} style={styles.coinIcon} />
          <Text style={styles.coins}>{s.walletCoins}</Text>
          <View style={styles.coinPlus}><Text style={styles.coinPlusTxt}>+</Text></View>
        </Pressable>
      </View>
      <Text style={styles.sub}>Surprise {partnerName} - {bixiName} hand-delivers it when they open the app. 🌸</Text>
      {sentPending && (
        <Text style={styles.waitingNote}>Waiting for {partnerName} to open your last gift - you can still send more.</Text>
      )}

      <View style={styles.grid}>
        {GIFTS.map((g) => (
          <View key={g.kind} style={[styles.card, !unlocked && styles.cardLocked]}>
            <View style={styles.thumb}>
              <Image source={g.img} style={styles.thumbImg} resizeMode="cover" />
              {!unlocked && <View style={styles.lockOverlay}><Text style={styles.lockEmoji}>🔒</Text></View>}
            </View>
            <Text style={styles.cardName}>{g.name}</Text>
            <Text style={styles.cardBlurb}>{!unlocked ? `Unlocks at a ${UNLOCK_STREAK}-day streak` : g.desc}</Text>
            <Pressable onPress={() => setPreview(g.kind)} style={styles.previewLink}>
              <Text style={styles.previewLinkText}>Preview</Text>
            </Pressable>
            <Pressable onPress={() => openSend(g)} disabled={busy || !unlocked} style={[styles.pill, unlocked ? styles.pillSend : styles.pillOff]}>
              {!unlocked ? <Text style={styles.pillText}>Locked</Text> : <CoinCost />}
            </Pressable>
          </View>
        ))}
      </View>

      {/* Preview */}
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <Pressable style={styles.backdrop} onPress={() => setPreview(null)}>
          <View style={styles.previewBox}>
            <View style={styles.previewVideoWrap}>
              <VideoView player={previewPlayer} style={styles.previewVideo} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} />
              {preview === 'hug' && <HugNameBubbles me={myName === 'you' ? 'You' : myName} partner={partnerName} />}
            </View>
            <Text style={styles.previewCap}>{previewCaption}</Text>
            <Text style={styles.previewHint}>This is what your partner sees when they open the app.</Text>
            <Pressable onPress={() => setPreview(null)} hitSlop={12} style={styles.roundBtn}><Text style={styles.closeX}>✕</Text></Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Confirm */}
      <Modal visible={!!confirm} transparent animationType="fade" onRequestClose={() => setConfirm(null)}>
        <Pressable style={styles.backdrop} onPress={() => setConfirm(null)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            {confirm && <Image source={confirm.img} style={styles.sheetThumb} resizeMode="cover" />}
            <Text style={styles.sheetTitle}>Send a {confirm?.name.toLowerCase()}?</Text>
            <Text style={styles.sheetBody}>{bixiName} will deliver it to {partnerName} the moment they open the app.</Text>
            <View style={styles.sheetRow}>
              <Pressable style={[styles.sheetBtn, styles.sheetBtnGhost]} onPress={() => setConfirm(null)}><Text style={styles.sheetBtnGhostText}>Cancel</Text></Pressable>
              <Pressable style={[styles.sheetBtn, styles.sheetBtnPrimary]} onPress={() => confirm && void doSend(confirm)}><CoinCost /></Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Sent */}
      <Modal visible={!!sent} transparent animationType="fade" onRequestClose={() => setSent(null)}>
        <Pressable style={styles.backdrop} onPress={() => setSent(null)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            {sent && <Image source={sent.img} style={styles.sheetThumb} resizeMode="cover" />}
            <Text style={styles.sentLine}>{sent?.line}</Text>
            <Text style={styles.sheetHint}>{partnerName} will see it the next time they open {bixiName}. 🌱</Text>
            <Pressable style={[styles.sheetBtn, styles.sheetBtnPrimary, { flex: 0, alignSelf: 'stretch', marginTop: 20 }]} onPress={() => setSent(null)}>
              <Text style={styles.sheetBtnPrimaryText}>Done</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Buy coins */}
      <Modal visible={buyOpen} transparent animationType="fade" onRequestClose={() => setBuyOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setBuyOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Image source={COIN} style={styles.buyCoinIcon} />
            <Text style={styles.sheetTitle}>Get Bixi coins</Text>
            <Text style={styles.sheetBody}>Coins are shared with {partnerName} - either of you can spend them. Each gift costs {GIFT_COST}.</Text>

            {loadingPacks ? (
              <ActivityIndicator color="#e8a3c4" style={{ marginVertical: 26 }} />
            ) : packs.length === 0 ? (
              <Text style={styles.buyEmpty}>Coin packs aren’t available right now. Please try again in a moment.</Text>
            ) : (
              <View style={styles.packList}>
                {packs.map((p) => (
                  <Pressable key={p.productId} onPress={() => void doBuy(p)} disabled={!!buyingId}
                    style={[styles.packRow, buyingId === p.productId && styles.packRowBusy]}>
                    <View style={styles.packLeft}>
                      <Image source={COIN} style={styles.packCoin} />
                      <Text style={styles.packCoins}>{p.coins}</Text>
                      <Text style={styles.packGifts}>· {Math.floor(p.coins / GIFT_COST)} gifts</Text>
                    </View>
                    {buyingId === p.productId
                      ? <ActivityIndicator color="#241811" />
                      : <View style={styles.packPrice}><Text style={styles.packPriceTxt}>{p.priceString}</Text></View>}
                  </Pressable>
                ))}
              </View>
            )}

            {buyNote && <Text style={styles.buyNote}>{buyNote}</Text>}

            <Pressable style={[styles.sheetBtn, styles.sheetBtnGhost, { alignSelf: 'stretch', marginTop: 16 }]} onPress={() => setBuyOpen(false)}>
              <Text style={styles.sheetBtnGhostText}>{buyNote?.includes('added') ? 'Done' : 'Close'}</Text>
            </Pressable>
            <Text style={styles.buyLegal}>Charged to your Apple ID. Coins are non-refundable and have no cash value.</Text>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#140e08', paddingHorizontal: 20 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginLeft: -6 },
  title: { fontFamily: fonts.serif, fontSize: 26, color: '#f5efe3', flex: 1 },
  coinWrap: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingHorizontal: 4 },
  coinIcon: { width: 24, height: 24 },
  coins: { fontFamily: fonts.sansSemibold, fontSize: 16, color: '#f5efe3' },
  coinPlus: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#e8a3c4', alignItems: 'center', justifyContent: 'center', marginLeft: 1 },
  coinPlusTxt: { fontFamily: fonts.sansSemibold, fontSize: 13, color: '#241811', lineHeight: 15 },
  buyCoinIcon: { width: 54, height: 54, marginBottom: 10 },
  packList: { alignSelf: 'stretch', gap: 10, marginTop: 18 },
  packRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(245,239,227,0.06)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.12)', borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, minHeight: 52 },
  packRowBusy: { opacity: 0.7 },
  packLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  packCoin: { width: 22, height: 22 },
  packCoins: { fontFamily: fonts.sansSemibold, fontSize: 17, color: '#f5efe3' },
  packGifts: { fontFamily: fonts.sans, fontSize: 12.5, color: 'rgba(245,239,227,0.5)' },
  packPrice: { backgroundColor: '#e8a3c4', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  packPriceTxt: { fontFamily: fonts.sansSemibold, fontSize: 14, color: '#241811' },
  buyEmpty: { fontFamily: fonts.sans, fontSize: 13.5, color: 'rgba(245,239,227,0.6)', textAlign: 'center', marginVertical: 22, lineHeight: 20 },
  buyNote: { fontFamily: fonts.sansSemibold, fontSize: 13, color: '#e8a3c4', textAlign: 'center', marginTop: 14 },
  buyLegal: { fontFamily: fonts.sans, fontSize: 10.5, color: 'rgba(245,239,227,0.4)', textAlign: 'center', marginTop: 12, lineHeight: 15 },
  sub: { fontFamily: fonts.sans, fontSize: 14, color: 'rgba(245,239,227,0.6)', marginTop: 10, lineHeight: 20 },
  waitingNote: { fontFamily: fonts.sansSemibold, fontSize: 12.5, color: '#e8a3c4', marginTop: 8, lineHeight: 18 },
  grid: { flexDirection: 'row', gap: 12, marginTop: 24 },
  card: { flex: 1, backgroundColor: 'rgba(245,239,227,0.05)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.12)', borderRadius: 18, padding: 14, alignItems: 'center' },
  cardLocked: { opacity: 0.75 },
  thumb: { width: '100%', height: 130, borderRadius: 14, backgroundColor: 'rgba(245,239,227,0.06)', overflow: 'hidden', marginBottom: 10 },
  thumbImg: { width: '100%', height: '100%' },
  lockOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(10,7,4,0.5)', alignItems: 'center', justifyContent: 'center' },
  lockEmoji: { fontSize: 26 },
  cardName: { fontFamily: fonts.sansSemibold, fontSize: 15, color: '#f5efe3', textAlign: 'center' },
  cardBlurb: { fontFamily: fonts.sans, fontSize: 11.5, color: 'rgba(245,239,227,0.55)', textAlign: 'center', marginTop: 4, lineHeight: 16, minHeight: 32 },
  previewLink: { marginTop: 10, alignSelf: 'stretch', alignItems: 'center', paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(232,163,196,0.5)' },
  previewLinkText: { fontFamily: fonts.sansSemibold, fontSize: 12.5, color: '#e8a3c4' },
  pill: { marginTop: 10, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, alignSelf: 'stretch', alignItems: 'center' },
  pillSend: { backgroundColor: '#e8a3c4' },
  pillOff: { backgroundColor: 'rgba(245,239,227,0.10)' },
  pillText: { fontFamily: fonts.sansSemibold, fontSize: 12.5, color: 'rgba(245,239,227,0.7)' },
  sendRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sendLabel: { fontFamily: fonts.sansSemibold, fontSize: 12.5, color: '#241811' },
  coinMini: { width: 16, height: 16 },
  backdrop: { flex: 1, backgroundColor: 'rgba(10,7,4,0.85)', alignItems: 'center', justifyContent: 'center', padding: 30 },
  sheet: { width: '100%', maxWidth: 340, backgroundColor: '#20160c', borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)', borderRadius: 22, padding: 22, alignItems: 'center' },
  sheetThumb: { width: 96, height: 96, borderRadius: 20, marginBottom: 14, backgroundColor: 'rgba(245,239,227,0.06)' },
  sheetTitle: { fontFamily: fonts.serif, fontSize: 20, color: '#f5efe3', textAlign: 'center' },
  sheetBody: { fontFamily: fonts.sans, fontSize: 14, color: 'rgba(245,239,227,0.65)', textAlign: 'center', marginTop: 8, lineHeight: 20 },
  sheetRow: { flexDirection: 'row', gap: 12, marginTop: 20, alignSelf: 'stretch' },
  sheetBtn: { flex: 1, paddingVertical: 12, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  sheetBtnGhost: { borderWidth: 1, borderColor: 'rgba(245,239,227,0.25)' },
  sheetBtnGhostText: { fontFamily: fonts.sansSemibold, fontSize: 14, color: '#f5efe3' },
  sheetBtnPrimary: { backgroundColor: '#e8a3c4' },
  sheetBtnPrimaryText: { fontFamily: fonts.sansSemibold, fontSize: 14, color: '#241811' },
  sentLine: { fontFamily: fonts.serif, fontSize: 19, color: '#f5efe3', textAlign: 'center', lineHeight: 26 },
  sheetHint: { fontFamily: fonts.sans, fontSize: 13, color: 'rgba(245,239,227,0.55)', textAlign: 'center', marginTop: 10, lineHeight: 19 },
  roundBtn: { marginTop: 18, width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(245,239,227,0.25)', backgroundColor: 'rgba(245,239,227,0.10)', alignItems: 'center', justifyContent: 'center' },
  closeX: { fontFamily: fonts.sansSemibold, fontSize: 18, color: '#f5efe3', lineHeight: 20 },
  previewBox: { width: '100%', alignItems: 'center' },
  previewVideoWrap: { width: 240, height: 240, borderRadius: 24, backgroundColor: '#000', overflow: 'hidden' },
  previewVideo: { width: '100%', height: '100%' },
  previewCap: { fontFamily: fonts.serif, fontSize: 17, color: '#f5efe3', textAlign: 'center', marginTop: 18 },
  previewHint: { fontFamily: fonts.sans, fontSize: 12, color: 'rgba(245,239,227,0.5)', marginTop: 8, textAlign: 'center' },
});
