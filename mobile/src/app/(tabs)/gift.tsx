import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { useBixi } from '@/game/store';
import type { BixiStyle } from '@/game/types';
import { giftState, sendGift, type GiftKind } from '@/lib/api';
import { IS_ONLINE, PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { buyCoins, buyMembership, getActiveMembership, getCoinPacks, getMemberships, restorePurchases, type CoinPack, type Membership } from '@/lib/iap';
import { useAuth } from '@/lib/session';
import { fonts } from '@/theme/typography';

const GIFT_COST = 5;
const CREAM = '#f5efe3';
const BG = '#140e08';
const CARD_BG = '#1f1913'; // opaque equivalent of the old translucent card - blocks the hero behind it
const COIN = require('../../../assets/images/coin.png');
const IMG_FLOWER = require('../../../assets/images/gift_flower.png');
const IMG_HUG = require('../../../assets/images/gift_hug.png');
const HERO = require('../../../assets/images/gift_hero.png');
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

type GiftDef = { kind: GiftKind; name: string; img: number; desc: string; tint: string; icon: 'heart' | 'flower' };

const cap = (s?: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const pick = (arr: string[]) => arr[Math.floor(Math.random() * arr.length)];

const SENT_LINES: Record<GiftKind, string[]> = {
  flower: [
    '{bixi} is a little shy, but he’ll hand the flower to {partner} 🌸',
    '{bixi} picked a flower just for {partner}',
    'a flower for {partner}, carried over by {bixi}',
    '{bixi} is tip-toeing over to give {partner} a flower',
  ],
  hug: [
    '{me}’s hug awaits {partner} the moment they visit {bixi} again 🤗',
    'a hug from {me}, waiting to wrap {partner} up next time they visit {bixi}',
    '{partner} has a hug from {me} waiting for them 🤗',
    '{bixi} is holding {me}’s hug for {partner}, ready the moment they come back',
  ],
};

/** glowing neon-outline star (matches the Wardrobe + scene decor). */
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
function HeartIcon() {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24">
      <Path d="M12 20.3l-1.4-1.3C5.4 14.2 2 11.2 2 7.5 2 4.4 4.4 2 7.5 2c1.7 0 3.4.8 4.5 2.1C13.1 2.8 14.8 2 16.5 2 19.6 2 22 4.4 22 7.5c0 3.7-3.4 6.7-8.6 11.5L12 20.3z" fill="#fff" />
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
      <Circle cx={12} cy={12} r={2.6} fill="#e0866f" />
    </Svg>
  );
}

export default function Gift() {
  const insets = useSafeAreaInsets();
  const s = useBixi();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<GiftKind | null>(null);
  const [confirm, setConfirm] = useState<GiftDef | null>(null);
  const [sent, setSent] = useState<{ img: number; line: string } | null>(null);
  // buy-coins sheet (two tabs: monthly memberships vs one-time packs)
  const [buyOpen, setBuyOpen] = useState(false);
  const [buyTab, setBuyTab] = useState<'monthly' | 'onetime'>('monthly');
  const [packs, setPacks] = useState<CoinPack[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [loadingStore, setLoadingStore] = useState(false);
  const [purchasingId, setPurchasingId] = useState<string | null>(null); // pack OR sub product id
  const [activeMembership, setActiveMembership] = useState<string | null>(null);
  const [buyNote, setBuyNote] = useState<string | null>(null);

  // load memberships + packs + active status whenever the sheet opens
  useEffect(() => {
    if (!buyOpen) return;
    let alive = true;
    setLoadingStore(true);
    Promise.all([getMemberships(), getCoinPacks(), getActiveMembership()]).then(([m, p, a]) => {
      if (!alive) return;
      setMemberships(m); setPacks(p); setActiveMembership(a); setLoadingStore(false);
    });
    return () => { alive = false; };
  }, [buyOpen]);

  // coins/membership only make sense once gifting is unlocked (paired) - solo users
  // can't buy; they get the invite prompt instead.
  const openBuy = () => {
    if (s.keepers.length < 2) { Alert.alert('Invite your person', 'Invite your co-parent to unlock gifting.'); return; }
    setBuyNote(null); setBuyTab('monthly'); setBuyOpen(true);
  };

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

  // capture the true pre-purchase balance (fresh, not a stale render value) so the
  // "coins landed" check can't false-negative on the shared wallet.
  const freshBalance = async (): Promise<number> => {
    if (!s.pairId) return s.walletCoins;
    try { const g0 = await giftState(s.pairId); useBixi.setState({ walletCoins: g0.coins }); return g0.coins; } catch { return s.walletCoins; }
  };

  const doBuy = async (pack: CoinPack) => {
    if (purchasingId) return;
    setPurchasingId(pack.productId);
    setBuyNote(null);
    const base = await freshBalance();
    const res = await buyCoins(pack.product, useAuth.getState().userId);
    if (res === 'cancelled') { setPurchasingId(null); return; }
    if (res === 'error') { setPurchasingId(null); setBuyNote('Something went wrong. You were not charged.'); return; }
    setBuyNote('Purchase complete. Adding your coins…');
    const landed = await refreshWallet(base);
    setPurchasingId(null);
    setBuyNote(landed ? `${pack.coins} coins added! 🎉` : 'Purchase complete. Your coins will appear in a moment.');
  };

  const doSubscribe = async (tier: Membership) => {
    if (purchasingId) return;
    setPurchasingId(tier.productId);
    setBuyNote(null);
    const base = await freshBalance();
    const res = await buyMembership(tier.product, useAuth.getState().userId);
    if (res === 'cancelled') { setPurchasingId(null); return; }
    if (res === 'error') { setPurchasingId(null); setBuyNote('Something went wrong. You were not charged.'); return; }
    setActiveMembership(tier.productId);
    setBuyNote('Membership active. Adding your coins…');
    const landed = await refreshWallet(base);
    setPurchasingId(null);
    setBuyNote(landed ? `${tier.coins} coins added! Renews monthly.` : 'Membership active. Your coins will appear in a moment.');
  };

  const doRestore = async () => {
    setBuyNote('Restoring…');
    const ok = await restorePurchases();
    setActiveMembership(await getActiveMembership());
    setBuyNote(ok ? 'Purchases restored.' : 'No active membership to restore.');
  };

  const manageSubscription = () => {
    Linking.openURL('itms-apps://apps.apple.com/account/subscriptions').catch(() => {});
  };

  const paired = s.keepers.length >= 2;
  const unlocked = paired; // gifting unlocks on PAIRING only - no streak needed (day-0 paired users can gift)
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
    { kind: 'hug', name: 'Virtual hug', img: IMG_HUG, desc: 'A warm hug for your person.', tint: '#e0866f', icon: 'heart' },
    { kind: 'flower', name: 'Flower', img: IMG_FLOWER, desc: 'A flower, just because.', tint: '#e8a3c4', icon: 'flower' },
  ];
  const previewCaption = preview === 'flower'
    ? `A flower, hand-delivered by ${bixiName} 🌸`
    : `A hug from ${bixiName}`;

  const openSend = (g: GiftDef) => {
    if (busy) return;
    if (!paired) { Alert.alert('Invite your person', 'Invite your co-parent to unlock gifting.'); return; }
    if (sentPending) return; // locked until the co-parent opens the last gift (button shows "Waiting…")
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

  const isFirstFree = s.freeGiftsUsed.length === 0;
  const CoinCost = () => (
    <View style={styles.sendRow}>
      {isFirstFree ? (
        <Text style={styles.sendLabel}>Send · Free</Text>
      ) : (
        <>
          <Text style={styles.sendLabel}>Send</Text>
          <Image source={COIN} style={styles.coinMini} />
          <Text style={styles.sendLabel}>{GIFT_COST}</Text>
        </>
      )}
    </View>
  );

  return (
    <View style={[styles.wrap, { paddingBottom: insets.bottom + 92 }]}>

      {/* hero + title in one clipped block - the image is confined here and never bleeds behind the cards below */}
      <View style={[styles.heroBlock, { paddingTop: insets.top + 6 }]}>
        <View style={styles.heroLayer} pointerEvents="none">
          <ExpoImage source={HERO} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ top: '18%', left: '54%' }} />
          <LinearGradient colors={[BG, 'rgba(20,14,8,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 0.82, y: 0.5 }} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={['transparent', BG]} start={{ x: 0.5, y: 0.42 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={['rgba(20,14,8,0.5)', 'transparent']} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.28 }} style={StyleSheet.absoluteFill} />
        </View>

        {/* ── header ── */}
        <View style={styles.header}>
          <View style={styles.headerText}>
            <View style={styles.titleRow}>
              <Text style={styles.pageTitle}>Gifts</Text>
              <Text style={styles.sparkle}>✦</Text>
            </View>
            <Text style={styles.sub}>
              {paired
                ? `Send ${partnerName} a little something. ${bixiName} hand-delivers it when they open the app.`
                : 'Invite your co-parent to unlock gifting. Hugs and flowers are just for the two of you.'}
            </Text>
          </View>
        </View>
      </View>

      {/* ── section chip ── */}
      <View style={styles.sectionRow}>
        <View style={styles.sectionLeaf}><FlowerIcon /></View>
        <View style={styles.sectionChip}><Text style={styles.sectionChipTxt}>SEND A GIFT</Text></View>
        <View style={styles.sectionLeaf}><FlowerIcon /></View>
      </View>

      {/* ── coins banner (top, right under the title) ── */}
      <Pressable style={styles.coinsBanner} onPress={openBuy}>
        <View style={styles.coinCircle}><Image source={COIN} style={{ width: 20, height: 20 }} /></View>
        <Text style={styles.footerText}>
          {paired ? `Coins are shared with ${partnerName}. Either of you can spend them.` : 'Invite your co-parent to unlock gifting and coins.'}
        </Text>
        <View style={styles.coinsChip}>
          <Image source={COIN} style={{ width: 16, height: 16 }} />
          <Text style={styles.coinsChipNum}>{s.walletCoins}</Text>
          <View style={styles.coinPlus}><Text style={styles.coinPlusTxt}>+</Text></View>
        </View>
      </Pressable>

      {sentPending && (
        <Text style={styles.waitingNote}>Waiting for {partnerName} to open your gift. One at a time 🌸</Text>
      )}

      {/* ── two gift cards (flex to fill, no scroll) ── */}
      <View style={styles.grid}>
        {GIFTS.map((g) => (
          <View key={g.kind} style={styles.card}>
            <View style={styles.thumb}>
              <Image source={g.img} style={styles.thumbImg} resizeMode="cover" />
              <View style={[styles.badge, { backgroundColor: g.tint }]}>{g.icon === 'heart' ? <HeartIcon /> : <FlowerIcon />}</View>
              <View style={styles.starPos}><NeonStar /></View>
              {!unlocked && <View style={styles.lockOverlay}><Text style={styles.lockEmoji}>🔒</Text></View>}
            </View>
            <Text style={styles.cardName} numberOfLines={1}>{g.name}</Text>
            <Text style={styles.cardBlurb} numberOfLines={2}>{!unlocked ? 'Invite your person to unlock gifting' : g.desc}</Text>
            <Pressable onPress={() => openSend(g)} disabled={busy || sentPending}
              style={[styles.sendBtn, unlocked && !sentPending ? { backgroundColor: g.tint } : styles.sendOff]}>
              {!unlocked ? <Text style={styles.sendOffTxt}>Invite to unlock</Text>
                : sentPending ? <Text style={styles.sendOffTxt}>Waiting…</Text>
                : <CoinCost />}
            </Pressable>
            <Pressable onPress={() => setPreview(g.kind)} hitSlop={6} style={styles.previewLink}>
              <Text style={styles.previewLinkTxt}>Preview</Text>
            </Pressable>
          </View>
        ))}
      </View>

      {/* Preview */}
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <Pressable style={styles.backdrop} onPress={() => setPreview(null)}>
          <View style={styles.previewBox}>
            <VideoView player={previewPlayer} style={styles.previewVideo} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} />
            <Text style={styles.previewCap}>{previewCaption}</Text>
            <Text style={styles.previewHint}>
              {preview === 'flower'
                ? `The flower awaits ${partnerName} the moment they visit ${bixiName} again.`
                : `The hug awaits ${partnerName} the moment they visit ${bixiName} again.`}
            </Text>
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
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setBuyOpen(false)} />
          <View style={styles.buySheet}>
            <ScrollView style={styles.buyScroll} contentContainerStyle={styles.buySheetContent} showsVerticalScrollIndicator indicatorStyle="white">
            <Image source={COIN} style={styles.buyCoinIcon} />
            <Text style={styles.sheetTitle}>Get Bixi coins</Text>
            <Text style={styles.sheetBody}>Coins are shared with {partnerName}. Either of you can spend them.</Text>

            {/* Monthly | One-time tabs */}
            <View style={styles.tabRow}>
              <Pressable style={[styles.tab, buyTab === 'monthly' && styles.tabOn]} onPress={() => setBuyTab('monthly')}>
                <Text style={[styles.tabTxt, buyTab === 'monthly' && styles.tabTxtOn]}>Monthly</Text>
                <View style={styles.tabBadge}><Text style={styles.tabBadgeTxt}>MORE COINS</Text></View>
              </Pressable>
              <Pressable style={[styles.tab, buyTab === 'onetime' && styles.tabOn]} onPress={() => setBuyTab('onetime')}>
                <Text style={[styles.tabTxt, buyTab === 'onetime' && styles.tabTxtOn]}>One-time</Text>
              </Pressable>
            </View>

            {loadingStore ? (
              <ActivityIndicator color="#e8a3c4" style={{ marginVertical: 26 }} />
            ) : buyTab === 'monthly' ? (
              memberships.length === 0 ? (
                <Text style={styles.buyEmpty}>Memberships aren’t available right now. Please try again in a moment.</Text>
              ) : (
                <View style={styles.packList}>
                  {memberships.map((m, i) => {
                    const gifts = Math.floor(m.coins / GIFT_COST);
                    const oneTimeGifts = Math.floor(m.oneTimeCoins / GIFT_COST);
                    const active = activeMembership === m.productId;
                    const best = i === memberships.length - 1;
                    return (
                      <View key={m.productId} style={[styles.subCard, best && styles.subCardBest]}>
                        {best && <View style={styles.bestRibbon}><Text style={styles.bestRibbonTxt}>BEST VALUE</Text></View>}
                        <View style={styles.subTop}>
                          <View style={styles.subLeft}>
                            <Image source={COIN} style={styles.packCoin} />
                            <Text style={styles.subCoins}>{m.coins}</Text>
                            <Text style={styles.subPerMo}>coins / mo</Text>
                          </View>
                          <Text style={styles.subPrice}>{m.priceString}<Text style={styles.subPriceMo}>/mo</Text></Text>
                        </View>
                        <View style={styles.giftCompare}>
                          <Text style={styles.giftStrike}>{oneTimeGifts} gifts</Text>
                          <Text style={styles.giftArrow}>→</Text>
                          <Text style={styles.giftBig}>🎁 {gifts} gifts</Text>
                        </View>
                        {active ? (
                          <Pressable style={styles.memberBtnActive} onPress={manageSubscription}>
                            <Text style={styles.memberBtnActiveTxt}>Active · Manage</Text>
                          </Pressable>
                        ) : (
                          <Pressable style={styles.memberBtn} disabled={!!purchasingId} onPress={() => void doSubscribe(m)}>
                            {purchasingId === m.productId ? <ActivityIndicator color="#241811" /> : <Text style={styles.memberBtnTxt}>Subscribe · {m.priceString}/mo</Text>}
                          </Pressable>
                        )}
                      </View>
                    );
                  })}
                  <Text style={styles.tabHint}>Same price as a one-time pack, but more coins every month.</Text>
                </View>
              )
            ) : (
              packs.length === 0 ? (
                <Text style={styles.buyEmpty}>Coin packs aren’t available right now. Please try again in a moment.</Text>
              ) : (
                <View style={styles.packList}>
                  {packs.map((p) => (
                    <Pressable key={p.productId} onPress={() => void doBuy(p)} disabled={!!purchasingId}
                      style={[styles.packRow, purchasingId === p.productId && styles.packRowBusy]}>
                      <View style={styles.packLeft}>
                        <Image source={COIN} style={styles.packCoin} />
                        <Text style={styles.packCoins}>{p.coins}</Text>
                        <Text style={styles.packGifts}>· {Math.floor(p.coins / GIFT_COST)} gifts</Text>
                      </View>
                      {purchasingId === p.productId
                        ? <ActivityIndicator color="#241811" />
                        : <View style={styles.packPrice}><Text style={styles.packPriceTxt}>{p.priceString || 'Buy'}</Text></View>}
                    </Pressable>
                  ))}
                  <Text style={styles.tabHint}>Pay once. Coins never expire.</Text>
                </View>
              )
            )}

            </ScrollView>

            {/* pinned legal footer - auto-renew disclosure + Terms/Privacy always visible (App Store 3.1.2) */}
            <View style={styles.buyFooter}>
            <LinearGradient colors={['rgba(32,22,12,0)', '#20160c']} pointerEvents="none" style={styles.footerFade} />
            {buyNote && <Text style={styles.buyNote}>{buyNote}</Text>}

            <Pressable style={[styles.sheetBtn, styles.sheetBtnGhost, { flex: 0, alignSelf: 'stretch', marginTop: 0 }]} onPress={() => setBuyOpen(false)}>
              <Text style={styles.sheetBtnGhostText}>{buyNote?.includes('added') || buyNote?.includes('restored') ? 'Done' : 'Close'}</Text>
            </Pressable>
            <Pressable onPress={() => void doRestore()} hitSlop={8} style={{ marginTop: 12 }}>
              <Text style={styles.restoreLink}>Restore purchases</Text>
            </Pressable>
            <Text style={styles.buyLegal}>
              {buyTab === 'monthly'
                ? 'Monthly memberships auto-renew until cancelled in Settings. Charged to your Apple ID. Coins are non-refundable and have no cash value.'
                : 'Charged to your Apple ID. Coins are non-refundable and have no cash value.'}
            </Text>
            <View style={styles.legalLinks}>
              <Text style={styles.legalLink} onPress={() => void Linking.openURL(TERMS_URL)}>Terms of Use</Text>
              <Text style={styles.legalDot}>·</Text>
              <Text style={styles.legalLink} onPress={() => void Linking.openURL(PRIVACY_URL)}>Privacy Policy</Text>
            </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: BG },

  // header + hero
  heroBlock: { overflow: 'hidden' },
  header: { minHeight: 168, paddingHorizontal: 22, justifyContent: 'center' },
  heroLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '74%' },
  headerText: { maxWidth: '64%' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  pageTitle: { fontFamily: fonts.serif, fontSize: 38, color: CREAM, letterSpacing: -0.5, lineHeight: 42 },
  sparkle: { fontFamily: fonts.sans, fontSize: 13, color: '#f4b942', marginTop: 5 },
  sub: { fontFamily: fonts.sans, fontSize: 13, color: 'rgba(245,239,227,0.62)', lineHeight: 18, marginTop: 8 },

  // section chip
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4, marginBottom: 8 },
  sectionLeaf: { opacity: 0.5 },
  sectionChip: { paddingHorizontal: 16, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(245,239,227,0.16)', backgroundColor: 'rgba(245,239,227,0.04)' },
  sectionChipTxt: { fontFamily: fonts.sansBold, fontSize: 11.5, letterSpacing: 1.6, color: 'rgba(245,239,227,0.75)' },
  waitingNote: { fontFamily: fonts.sansSemibold, fontSize: 12, color: '#e8a3c4', textAlign: 'center', marginBottom: 8, paddingHorizontal: 22 },

  // 2 gift cards - flex to fill remaining height so the page never scrolls
  grid: { flex: 1, flexDirection: 'row', gap: 12, paddingHorizontal: 18 },
  card: { flex: 1, backgroundColor: CARD_BG, borderWidth: 1, borderColor: 'rgba(245,239,227,0.12)', borderRadius: 22, padding: 10 },
  thumb: { flex: 1, minHeight: 96, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.25)', overflow: 'hidden' },
  thumbImg: { width: '100%', height: '100%' },
  badge: { position: 'absolute', top: 9, left: 9, width: 29, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
  starPos: { position: 'absolute', top: 9, right: 9 },
  lockOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(10,7,4,0.55)', alignItems: 'center', justifyContent: 'center' },
  lockEmoji: { fontSize: 26 },
  cardName: { fontFamily: fonts.serifSemibold, fontSize: 19, color: CREAM, textAlign: 'center', marginTop: 9 },
  cardBlurb: { fontFamily: fonts.sans, fontSize: 12, color: 'rgba(245,239,227,0.6)', textAlign: 'center', marginTop: 3, lineHeight: 16, minHeight: 32 },
  sendBtn: { marginTop: 8, height: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  sendOff: { backgroundColor: 'rgba(245,239,227,0.10)' },
  sendOffTxt: { fontFamily: fonts.sansBold, fontSize: 13, color: 'rgba(245,239,227,0.65)' },
  sendRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sendLabel: { fontFamily: fonts.sansBold, fontSize: 15, color: '#241811' },
  coinMini: { width: 17, height: 17 },
  previewLink: { alignSelf: 'center', paddingVertical: 7 },
  previewLinkTxt: { fontFamily: fonts.sansSemibold, fontSize: 12.5, color: 'rgba(245,239,227,0.6)', textDecorationLine: 'underline' },

  // coins banner (top)
  coinsBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 18, marginTop: 2, marginBottom: 12, padding: 12, borderRadius: 18,
    backgroundColor: CARD_BG, borderWidth: 1, borderColor: 'rgba(245,239,227,0.12)' },
  coinCircle: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(240,201,74,0.16)', borderWidth: 1, borderColor: 'rgba(240,201,74,0.5)' },
  footerText: { flex: 1, fontFamily: fonts.sans, fontSize: 12, color: 'rgba(245,239,227,0.7)', lineHeight: 16 },
  coinsChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 14, backgroundColor: 'rgba(232,163,196,0.14)', borderWidth: 1, borderColor: 'rgba(232,163,196,0.4)' },
  coinsChipNum: { fontFamily: fonts.sansBold, fontSize: 15, color: CREAM },
  coinPlus: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#e8a3c4', alignItems: 'center', justifyContent: 'center', marginLeft: 1 },
  coinPlusTxt: { fontFamily: fonts.sansSemibold, fontSize: 13, color: '#241811', lineHeight: 15 },

  // ── modals (unchanged) ──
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
  memberCard: { alignSelf: 'stretch', marginTop: 18, padding: 16, borderRadius: 18, backgroundColor: 'rgba(232,163,196,0.12)', borderWidth: 1, borderColor: 'rgba(232,163,196,0.5)' },
  memberTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  memberTitle: { fontFamily: fonts.serifSemibold, fontSize: 18, color: '#f5efe3' },
  memberPrice: { fontFamily: fonts.sansBold, fontSize: 15, color: '#e8a3c4' },
  memberSub: { fontFamily: fonts.sans, fontSize: 12.5, color: 'rgba(245,239,227,0.7)', marginTop: 5, lineHeight: 18 },
  memberBtn: { marginTop: 12, height: 44, borderRadius: 999, backgroundColor: '#e8a3c4', alignItems: 'center', justifyContent: 'center' },
  memberBtnTxt: { fontFamily: fonts.sansBold, fontSize: 14.5, color: '#241811' },
  memberBtnActive: { marginTop: 12, height: 44, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(232,163,196,0.6)', alignItems: 'center', justifyContent: 'center' },
  memberBtnActiveTxt: { fontFamily: fonts.sansSemibold, fontSize: 14, color: '#e8a3c4' },

  // Monthly | One-time tabs
  tabRow: { flexDirection: 'row', alignSelf: 'stretch', gap: 8, marginTop: 18, marginBottom: 6 },
  tab: { flex: 1, height: 44, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  tabOn: { backgroundColor: 'rgba(232,163,196,0.16)', borderColor: '#e8a3c4' },
  tabTxt: { fontFamily: fonts.sansBold, fontSize: 14, color: 'rgba(245,239,227,0.6)' },
  tabTxtOn: { color: '#f5efe3' },
  tabBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: '#e8a3c4' },
  tabBadgeTxt: { fontFamily: fonts.sansBold, fontSize: 8.5, letterSpacing: 0.4, color: '#241811' },
  tabHint: { fontFamily: fonts.sans, fontSize: 11.5, color: 'rgba(245,239,227,0.5)', textAlign: 'center', marginTop: 4 },

  // monthly tier card
  subCard: { alignSelf: 'stretch', padding: 14, borderRadius: 18, backgroundColor: 'rgba(232,163,196,0.10)', borderWidth: 1, borderColor: 'rgba(232,163,196,0.35)' },
  subCardBest: { borderColor: '#e8a3c4', backgroundColor: 'rgba(232,163,196,0.16)' },
  bestRibbon: { position: 'absolute', top: -9, right: 14, backgroundColor: '#e8a3c4', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  bestRibbonTxt: { fontFamily: fonts.sansBold, fontSize: 9.5, letterSpacing: 0.5, color: '#241811' },
  subTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  subLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subCoins: { fontFamily: fonts.sansBold, fontSize: 20, color: '#f5efe3' },
  subPerMo: { fontFamily: fonts.sans, fontSize: 12.5, color: 'rgba(245,239,227,0.55)' },
  subPrice: { fontFamily: fonts.sansBold, fontSize: 16, color: '#e8a3c4' },
  subPriceMo: { fontFamily: fonts.sans, fontSize: 11.5, color: 'rgba(232,163,196,0.7)' },
  giftCompare: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  giftStrike: { fontFamily: fonts.sansSemibold, fontSize: 13, color: 'rgba(245,239,227,0.45)', textDecorationLine: 'line-through' },
  giftArrow: { fontFamily: fonts.sans, fontSize: 13, color: 'rgba(245,239,227,0.5)' },
  giftBig: { fontFamily: fonts.sansBold, fontSize: 15, color: '#8fcf9a' },
  topUpLabel: { alignSelf: 'flex-start', fontFamily: fonts.sansSemibold, fontSize: 12, color: 'rgba(245,239,227,0.5)', letterSpacing: 0.5, textTransform: 'uppercase', marginTop: 20, marginBottom: 2 },
  restoreLink: { fontFamily: fonts.sansSemibold, fontSize: 13, color: 'rgba(245,239,227,0.7)', textAlign: 'center' },
  legalLinks: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 8 },
  legalLink: { fontFamily: fonts.sansSemibold, fontSize: 11, color: 'rgba(245,239,227,0.6)', textDecorationLine: 'underline' },
  legalDot: { fontFamily: fonts.sans, fontSize: 11, color: 'rgba(245,239,227,0.4)' },
  backdrop: { flex: 1, backgroundColor: 'rgba(10,7,4,0.85)', alignItems: 'center', justifyContent: 'center', padding: 30 },
  sheet: { width: '100%', maxWidth: 340, backgroundColor: '#20160c', borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)', borderRadius: 22, padding: 22, alignItems: 'center' },
  // buy sheet: capped height + scrolls so 3 tiers never run off-screen
  buySheet: { width: '100%', maxWidth: 340, maxHeight: '88%', backgroundColor: '#20160c', borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)', borderRadius: 22, overflow: 'hidden' },
  buyScroll: { alignSelf: 'stretch', flexShrink: 1 },
  buySheetContent: { alignItems: 'center', paddingHorizontal: 22, paddingTop: 22, paddingBottom: 14 },
  buyFooter: { alignSelf: 'stretch', alignItems: 'center', paddingHorizontal: 22, paddingTop: 14, paddingBottom: 18, borderTopWidth: 1, borderTopColor: 'rgba(245,239,227,0.1)' },
  footerFade: { position: 'absolute', top: -22, left: 0, right: 0, height: 22 },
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
  previewVideo: { width: 240, height: 240, borderRadius: 24, backgroundColor: '#000', overflow: 'hidden' },
  previewCap: { fontFamily: fonts.serif, fontSize: 17, color: '#f5efe3', textAlign: 'center', marginTop: 18 },
  previewHint: { fontFamily: fonts.sans, fontSize: 12, color: 'rgba(245,239,227,0.5)', marginTop: 8, textAlign: 'center' },
});
