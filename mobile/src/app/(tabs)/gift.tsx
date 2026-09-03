import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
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
const BOUQUET_COST = 20;
const priceFor = (kind: GiftKind) => (kind === 'bouquet' ? BOUQUET_COST : GIFT_COST);
// Bouquet skips the one-free-ever pathway that hug + flower share.
const isFreeEligible = (kind: GiftKind) => kind === 'hug' || kind === 'flower';

// Gift-count coverage for a coin amount. No skin/doodle mentions — the sheet
// is purely about gifting economics; users can go buy skins or the doodle
// unlock separately once coins are in the wallet.
function packCoverage(coins: number): string {
  return `${Math.floor(coins / GIFT_COST).toLocaleString()} gifts`;
}
// Monthly value line — reads instantly as "you get more for the same money"
// without any math on the user's part. "Double" when the tier is exactly 2×,
// otherwise the raw coin delta.
function subValue(coins: number, oneTimeCoins: number): string {
  if (coins === oneTimeCoins * 2) return 'Double the coins, same price';
  const extra = coins - oneTimeCoins;
  return `${extra.toLocaleString()} more coins, same price`;
}
const CREAM = '#f5efe3';
const BG = '#140e08';
const CARD_BG = '#1f1913'; // opaque equivalent of the old translucent card - blocks the hero behind it
const COIN = require('../../../assets/images/coin.png');
const IMG_FLOWER = require('../../../assets/images/gift_flower.png');
const IMG_HUG = require('../../../assets/images/gift_hug.png');
const IMG_BOUQUET = require('../../../assets/images/gift_bouquet.png');
const HERO = require('../../../assets/images/gift_hero.png');
// preview clips per skin - the preview shows what the partner will actually see
const HUG_GIVE: Record<BixiStyle, number> = {
  original:  require('../../../assets/bixi/hug_give.mp4'),
  little:    require('../../../assets/bixi/lil_hug_give.mp4'),
  upgraded:  require('../../../assets/bixi/up_hug_give.mp4'),
  // Preview shows the give clip only; the full delivery cinematic (GiftDelivery.tsx)
  // chains give → hugend (`glassesbixihugend.mp4`) for the actual send.
  glasses:   require('../../../assets/bixi/glasses/glassesbixihug.mp4'),
  radiant:   require('../../../assets/bixi/radiant/hug.mp4'),
  legendary: require('../../../assets/bixi/legendary/hug.mp4'),
};
const FLOWER_GIVE: Record<BixiStyle, number> = {
  original:  require('../../../assets/bixi/flower_give.mp4'),
  little:    require('../../../assets/bixi/lil_flower_give.mp4'),
  upgraded:  require('../../../assets/bixi/up_flower_give.mp4'),
  glasses:   require('../../../assets/bixi/glasses/glassesbixiflower.mp4'),
  radiant:   require('../../../assets/bixi/radiant/flowergive.mp4'),
  legendary: require('../../../assets/bixi/legendary/flowergive.mp4'),
};
const BOUQUET_GIVE: Record<BixiStyle, number> = {
  original:  require('../../../assets/bixi/bouquet_give.mp4'),
  little:    require('../../../assets/bixi/lil_bouquet_give.mp4'),
  upgraded:  require('../../../assets/bixi/up_bouquet_give.mp4'),
  glasses:   require('../../../assets/bixi/glasses/glassesbixibouquet.mp4'),
  radiant:   require('../../../assets/bixi/radiant/bouquetgive.mp4'),
  legendary: require('../../../assets/bixi/legendary/bouquetgive.mp4'),
};
// Bouquet has a separate accepted clip per skin; the preview chains give → accept
// → give → accept so viewers see the full delivery arc, not just the give half.
const BOUQUET_ACCEPTED: Record<BixiStyle, number> = {
  original:  require('../../../assets/bixi/bouquet_accepted.mp4'),
  little:    require('../../../assets/bixi/lil_bouquet_accepted.mp4'),
  upgraded:  require('../../../assets/bixi/up_bouquet_accepted.mp4'),
  glasses:   require('../../../assets/bixi/glasses/glassesbixibouquetaccept.mp4'),
  radiant:   require('../../../assets/bixi/radiant/bouquetaccept.mp4'),
  legendary: require('../../../assets/bixi/legendary/bouquetaccept.mp4'),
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
  bouquet: [
    '{bixi} gathered a whole bouquet for {partner} 💐',
    'a bouquet from {me}, waiting for {partner} the next time they visit {bixi}',
    '{bixi} is carrying the biggest bouquet over to {partner}',
    'a bouquet of flowers, hand-picked by {bixi} for {partner}',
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
  // full-screen overlay while StoreKit charges + webhook credits the wallet. Keeps
  // the buyer from panicking that nothing is happening (the old inline spinner on a
  // dimmed row read as "frozen"). Cleared to null on cancel/error/success.
  const [purchasingOverlay, setPurchasingOverlay] = useState<{ coins: number; isMembership: boolean } | null>(null);
  // success modal shown once coins land (or the poll window elapses).
  const [purchaseSuccess, setPurchaseSuccess] = useState<{ coins: number; total: number; isMembership: boolean; delayed: boolean } | null>(null);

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

  // External trigger: any page that hits an insufficient-coins wall bumps
  // `openBuyCoinsAt` in the store and navigates here; we auto-open the sheet.
  const openBuyCoinsAt = useBixi((st) => st.openBuyCoinsAt);
  const lastHandledBuyAt = useRef(0);
  useEffect(() => {
    if (openBuyCoinsAt > 0 && openBuyCoinsAt !== lastHandledBuyAt.current) {
      lastHandledBuyAt.current = openBuyCoinsAt;
      openBuy();
      useBixi.setState({ openBuyCoinsAt: 0 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openBuyCoinsAt]);

  // coins are credited server-side by the RevenueCat webhook - poll the wallet
  // until the balance actually moves. 14 tries × 1.5s = 21s covers all but the
  // worst webhook-lag tails; the caller shows a "coins will land shortly"
  // fallback if the poll times out (webhook still fires; next store hydration
  // catches it).
  const refreshWallet = async (prev: number): Promise<{ landed: boolean; total: number }> => {
    if (!s.pairId) return { landed: false, total: prev };
    let total = prev;
    for (let i = 0; i < 14; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const g = await giftState(s.pairId);
        useBixi.setState({ walletCoins: g.coins, freeGiftsUsed: g.free_used ?? [], pendingGifts: g.pending ?? [] });
        total = g.coins;
        if (g.coins > prev) return { landed: true, total: g.coins };
      } catch { /* keep polling */ }
    }
    return { landed: false, total };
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
    // Apple confirmed - flip to the warm "granting" overlay while the RC webhook
    // credits the shared wallet. The overlay guarantees the buyer never sees a
    // dim/frozen sheet.
    setPurchasingOverlay({ coins: pack.coins, isMembership: false });
    const { landed, total } = await refreshWallet(base);
    setPurchasingId(null);
    setPurchasingOverlay(null);
    setPurchaseSuccess({ coins: pack.coins, total, isMembership: false, delayed: !landed });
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
    setPurchasingOverlay({ coins: tier.coins, isMembership: true });
    const { landed, total } = await refreshWallet(base);
    setPurchasingId(null);
    setPurchasingOverlay(null);
    setPurchaseSuccess({ coins: tier.coins, total, isMembership: true, delayed: !landed });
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
  // Bouquet preview is NOT a simple loop: it chains give → accept → give →
  // accept so viewers see the full delivery arc. Loop is off; the effect
  // below listens for playToEnd and swaps the source.
  const bouquetPreview = useVideoPlayer(BOUQUET_GIVE[skin], (p) => { p.loop = false; p.muted = true; });
  const bouquetPhaseRef = useRef<'give' | 'accepted'>('give');
  const previewPlayer =
    preview === 'bouquet' ? bouquetPreview :
    preview === 'flower'  ? flowerPreview  :
    hugPreview;
  // keep the preview clips matched to the currently-worn skin
  useEffect(() => {
    void hugPreview.replaceAsync(HUG_GIVE[skin]).catch(() => {});
    void flowerPreview.replaceAsync(FLOWER_GIVE[skin]).catch(() => {});
    // Bouquet source is re-primed to the give clip whenever the skin flips so
    // the next preview starts at the give half. The chain effect below takes
    // it from there.
    void bouquetPreview.replaceAsync(BOUQUET_GIVE[skin]).then(() => {
      bouquetPhaseRef.current = 'give';
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skin]);
  useEffect(() => {
    if (!preview) { try { hugPreview.pause(); flowerPreview.pause(); bouquetPreview.pause(); } catch {} return; }
    const p =
      preview === 'bouquet' ? bouquetPreview :
      preview === 'flower'  ? flowerPreview  :
      hugPreview;
    // Bouquet always restarts from the give clip when the preview opens.
    if (preview === 'bouquet' && bouquetPhaseRef.current !== 'give') {
      void bouquetPreview.replaceAsync(BOUQUET_GIVE[skin]).then(() => {
        bouquetPhaseRef.current = 'give';
        try { bouquetPreview.currentTime = 0; bouquetPreview.play(); } catch {}
      }).catch(() => {});
      return;
    }
    try { p.currentTime = 0; p.play(); } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);
  // Chain the bouquet clips: on each playToEnd, swap the source to the other
  // half and play it. Only fires while the bouquet preview modal is open.
  useEffect(() => {
    if (preview !== 'bouquet') return;
    const sub = bouquetPreview.addListener('playToEnd', () => {
      const nextPhase: 'give' | 'accepted' = bouquetPhaseRef.current === 'give' ? 'accepted' : 'give';
      const nextClip = nextPhase === 'accepted' ? BOUQUET_ACCEPTED[skin] : BOUQUET_GIVE[skin];
      void bouquetPreview.replaceAsync(nextClip).then(() => {
        bouquetPhaseRef.current = nextPhase;
        try { bouquetPreview.currentTime = 0; bouquetPreview.play(); } catch {}
      }).catch(() => {});
    });
    return () => { try { sub.remove(); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, skin]);
  // refresh coins + the sent-pending lock whenever the tab opens
  useEffect(() => {
    if (!IS_ONLINE || !s.pairId) return;
    giftState(s.pairId).then((g) => useBixi.setState({ walletCoins: g.coins, freeGiftsUsed: g.free_used ?? [], pendingGifts: g.pending ?? [], giftSentPending: g.sent_pending ?? false, giftSentPendingKinds: g.sent_pending_kinds ?? [] })).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pairId]);

  const sentPendingKinds = s.giftSentPendingKinds as GiftKind[];
  const isKindPending = (k: GiftKind) => sentPendingKinds.includes(k);
  const GIFTS: GiftDef[] = [
    { kind: 'hug',     name: 'Virtual hug', img: IMG_HUG,    desc: 'A warm hug for your person.',    tint: '#e0866f', icon: 'heart' },
    { kind: 'flower',  name: 'Flower',      img: IMG_FLOWER, desc: 'A flower, just because.',        tint: '#e8a3c4', icon: 'flower' },
    { kind: 'bouquet', name: 'Bouquet',     img: IMG_BOUQUET, desc: 'A whole bouquet — the big one.', tint: '#c78bff', icon: 'flower' },
  ];
  const previewCaption =
    preview === 'bouquet' ? `A bouquet, hand-delivered by ${bixiName} 💐` :
    preview === 'flower'  ? `A flower, hand-delivered by ${bixiName} 🌸` :
                            `A hug from ${bixiName}`;

  const openSend = (g: GiftDef) => {
    if (busy) return;
    if (!paired) { Alert.alert('Invite your person', 'Invite your co-parent to unlock gifting.'); return; }
    if (isKindPending(g.kind)) return; // that specific kind is already out and unopened
    setConfirm(g);
  };

  const doSend = async (g: GiftDef) => {
    if (!s.pairId) return;
    setConfirm(null);
    setBusy(true);
    try {
      const r = await sendGift(s.pairId, g.kind);
      useBixi.setState({
        walletCoins: r.coins,
        freeGiftsUsed: [...new Set([...s.freeGiftsUsed, g.kind])],
        giftSentPending: true,
        // Optimistically mark this specific kind as out-and-unopened so the
        // Send button flips to "Waiting…" immediately without a round-trip.
        giftSentPendingKinds: [...new Set([...(s.giftSentPendingKinds ?? []), g.kind])],
      });
      setSent({ img: g.img, line: pick(SENT_LINES[g.kind]).replace(/\{bixi\}/g, bixiName).replace(/\{partner\}/g, partnerName).replace(/\{me\}/g, myName) });
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (msg.includes('insufficient_coins')) openBuy();
      else if (msg.includes('no_partner')) Alert.alert('No co-parent yet', 'Invite your person first to send a gift.');
      else Alert.alert('Couldn’t send', 'Please try again in a moment.');
    } finally { setBusy(false); }
  };

  const isFirstFree = s.freeGiftsUsed.length === 0;
  // Bouquet is always paid at 20 coins; hug + flower keep the free-first path.
  const CoinCost = ({ kind }: { kind?: GiftKind }) => {
    const eligible = kind ? isFreeEligible(kind) : true;
    const cost = kind ? priceFor(kind) : GIFT_COST;
    const showFree = eligible && isFirstFree;
    return (
      <View style={styles.sendRow}>
        {showFree ? (
          <Text style={styles.sendLabel}>Send · Free</Text>
        ) : (
          <>
            <Text style={styles.sendLabel}>Send</Text>
            <Image source={COIN} style={styles.coinMini} />
            <Text style={styles.sendLabel}>{cost}</Text>
          </>
        )}
      </View>
    );
  };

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

      {/* ── wide-row gift cards (match Accessories layout) — image left,
             content right with status pill + sub-line + name + blurb +
             [Preview]/[Send] action row. Scrolls if more than fit. */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
        {GIFTS.map((g) => {
          const outlineColor = unlocked ? g.tint + '66' : 'rgba(245,239,227,0.12)';
          const eligibleFree = isFreeEligible(g.kind) && isFirstFree;
          const subLine = eligibleFree
            ? 'First one · Free'
            : `${priceFor(g.kind)} coins`;
          const statusText = !unlocked ? 'Locked' : eligibleFree ? 'Free' : 'For sale';
          return (
            <Pressable
              key={g.kind}
              onPress={() => openSend(g)}
              disabled={busy || !unlocked || isKindPending(g.kind)}
              style={[styles.wideCard, { borderColor: outlineColor }]}
            >
              <View style={styles.wideThumb}>
                <Image source={g.img} style={styles.wideThumbImg} resizeMode="cover" />
                {!unlocked && <View style={styles.wideLockOverlay}><Text style={styles.wideLockEmoji}>🔒</Text></View>}
              </View>
              <View style={styles.wideContent}>
                <View style={styles.wideTopRow}>
                  <View style={[styles.wideStatusPill, { borderColor: g.tint }]}>
                    <Text style={[styles.wideStatusPillTxt, { color: g.tint }]}>{statusText}</Text>
                  </View>
                  <NeonStar size={18} />
                </View>
                <Text style={styles.wideSubLine}>{subLine}</Text>
                <Text style={styles.wideName} numberOfLines={1}>{g.name}</Text>
                <Text style={styles.wideBlurb} numberOfLines={2}>
                  {!unlocked ? 'Invite your person to unlock gifting' : g.desc}
                </Text>
                <View style={styles.wideActionRow}>
                  <Pressable
                    onPress={(e) => { e.stopPropagation?.(); setPreview(g.kind); }}
                    hitSlop={6}
                    style={[styles.widePreviewBtn, { borderColor: g.tint }]}
                  >
                    <Text style={[styles.widePreviewBtnTxt, { color: g.tint }]}>▶  Preview</Text>
                  </Pressable>
                  <View
                    style={[
                      styles.wideSendBtn,
                      unlocked && !isKindPending(g.kind) ? { backgroundColor: g.tint } : styles.wideSendOff,
                    ]}
                  >
                    {!unlocked
                      ? <Text style={styles.wideSendOffTxt}>Invite to unlock</Text>
                      : isKindPending(g.kind)
                        ? <Text style={styles.wideSendOffTxt}>Waiting…</Text>
                        : <CoinCost kind={g.kind} />}
                  </View>
                </View>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Preview */}
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <Pressable style={styles.backdrop} onPress={() => setPreview(null)}>
          <View style={styles.previewBox}>
            <VideoView player={previewPlayer} style={styles.previewVideo} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} />
            <Text style={styles.previewCap}>{previewCaption}</Text>
            <Text style={styles.previewHint}>
              {preview === 'bouquet'
                ? `The bouquet awaits ${partnerName} the moment they visit ${bixiName} again.`
                : preview === 'flower'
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
              <Pressable style={[styles.sheetBtn, styles.sheetBtnPrimary]} onPress={() => confirm && void doSend(confirm)}><CoinCost kind={confirm?.kind} /></Pressable>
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
            <ScrollView style={styles.buyScroll} contentContainerStyle={styles.buySheetContent} showsVerticalScrollIndicator={false}>
            {/* Compact header — small coin, tight title, one-line subtitle. */}
            <View style={styles.buyHeaderRow}>
              <View style={styles.buyCoinBadge}><Image source={COIN} style={{ width: 22, height: 22 }} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.buyHeaderTitle}>Get Bixi coins</Text>
                <Text style={styles.buyHeaderSub}>Shared with {partnerName}, either can spend</Text>
              </View>
            </View>

            {/* Monthly | One-time tabs */}
            <View style={styles.tabRow}>
              <Pressable style={[styles.tab, buyTab === 'monthly' && styles.tabOn]} onPress={() => setBuyTab('monthly')}>
                <Text style={[styles.tabTxt, buyTab === 'monthly' && styles.tabTxtOn]}>Monthly</Text>
                <View style={styles.tabBadge}><Text style={styles.tabBadgeTxt}>BEST DEAL</Text></View>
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
                <View style={styles.cardStack}>
                  {memberships.map((m, i) => {
                    const active = activeMembership === m.productId;
                    const best = i === memberships.length - 1;
                    const busy = purchasingId === m.productId;
                    return (
                      <Pressable
                        key={m.productId}
                        onPress={() => !active && !purchasingId && void doSubscribe(m)}
                        disabled={active || !!purchasingId}
                        style={[styles.subCardV2, best && styles.subCardV2Best, active && styles.subCardV2Active]}
                      >
                        {best && <View style={styles.bestRibbonV2}><Text style={styles.bestRibbonV2Txt}>BEST VALUE</Text></View>}
                        <View style={styles.subRow}>
                          <View style={{ flex: 1 }}>
                            <View style={styles.subCoinRow}>
                              <Image source={COIN} style={{ width: 20, height: 20 }} />
                              <Text style={styles.subCoinsV2}>{m.coins.toLocaleString()}</Text>
                              <Text style={styles.subMo}>/ mo</Text>
                            </View>
                            <Text style={styles.subValueLine}>{subValue(m.coins, m.oneTimeCoins)}</Text>
                          </View>
                          <View style={styles.subRightCol}>
                            <Text style={styles.subPriceV2}>{m.priceString}</Text>
                            <Text style={styles.subPriceMoV2}>/ month</Text>
                          </View>
                        </View>
                        <View style={[styles.subCta, active ? styles.subCtaActive : busy ? styles.subCtaBusy : null]}>
                          {active ? (
                            <Pressable onPress={manageSubscription}><Text style={styles.subCtaActiveTxt}>Active · Manage</Text></Pressable>
                          ) : busy ? (
                            <ActivityIndicator color="#241811" />
                          ) : (
                            <Text style={styles.subCtaTxt}>Subscribe</Text>
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )
            ) : (
              packs.length === 0 ? (
                <Text style={styles.buyEmpty}>Coin packs aren’t available right now. Please try again in a moment.</Text>
              ) : (
                <View style={styles.cardStack}>
                  {packs.map((p) => {
                    const busy = purchasingId === p.productId;
                    return (
                      <Pressable
                        key={p.productId}
                        onPress={() => !purchasingId && void doBuy(p)}
                        disabled={!!purchasingId}
                        style={[styles.packCardV2, busy && styles.packCardV2Busy]}
                      >
                        <View style={styles.packLeftV2}>
                          <View style={styles.subCoinRow}>
                            <Image source={COIN} style={{ width: 20, height: 20 }} />
                            <Text style={styles.packCoinsV2}>{p.coins.toLocaleString()}</Text>
                          </View>
                          <Text style={styles.packGiftsV2}>{packCoverage(p.coins)}</Text>
                        </View>
                        {busy
                          ? <ActivityIndicator color="#241811" />
                          : <View style={styles.packPriceV2}><Text style={styles.packPriceV2Txt}>{p.priceString || 'Buy'}</Text></View>}
                      </Pressable>
                    );
                  })}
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

      {/* Granting coins overlay — shown between Apple's "purchase complete"
          confirmation and the RC webhook actually crediting the wallet. Warm
          card, coin glow, friendly copy so the buyer doesn't panic. Not
          dismissable (still a live server operation). */}
      <Modal visible={!!purchasingOverlay} transparent animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
        <View style={styles.grantBackdrop}>
          <View style={styles.grantCard}>
            <View style={styles.grantCoinWrap}>
              <Image source={COIN} style={styles.grantCoin} />
            </View>
            <Text style={styles.grantTitle}>Adding your coins</Text>
            <Text style={styles.grantAmount}>+{(purchasingOverlay?.coins ?? 0).toLocaleString()} Bixi Coins</Text>
            <Text style={styles.grantHint}>Payment complete. Coins usually land in a few seconds.</Text>
            <ActivityIndicator color="#e8a3c4" style={{ marginTop: 18 }} />
          </View>
        </View>
      </Modal>

      {/* Purchase success — the "thank you, it worked" confirmation. Shown once
          coins land (or after the poll window, with softer copy). Tap the
          Continue button or the backdrop to dismiss. */}
      <Modal visible={!!purchaseSuccess} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setPurchaseSuccess(null)}>
        <Pressable style={styles.backdrop} onPress={() => setPurchaseSuccess(null)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.successCoinWrap}>
              <Image source={COIN} style={styles.successCoin} />
            </View>
            <Text style={styles.successTitle}>
              {purchaseSuccess?.delayed
                ? 'Payment complete'
                : `+${(purchaseSuccess?.coins ?? 0).toLocaleString()} coins added!`}
            </Text>
            <Text style={styles.sheetHint}>
              {purchaseSuccess?.delayed
                ? 'Your coins are on their way and will appear in a moment.'
                : `Wallet: ${(purchaseSuccess?.total ?? 0).toLocaleString()} coins${purchaseSuccess?.isMembership ? ' · renews monthly' : ''}`}
            </Text>
            <Pressable style={[styles.sheetBtn, styles.sheetBtnPrimary, { flex: 0, alignSelf: 'stretch', marginTop: 20 }]} onPress={() => setPurchaseSuccess(null)}>
              <Text style={styles.sheetBtnPrimaryText}>Continue</Text>
            </Pressable>
          </Pressable>
        </Pressable>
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

  // Wide gift cards — match the Accessories page layout (image left, content
  // right, tinted outline, stacked Preview + Send buttons).
  wideCard: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 18, marginTop: 14,
    borderWidth: 1.5, borderRadius: 22,
    backgroundColor: CARD_BG, padding: 10, gap: 14,
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  wideThumb: { width: 150, height: 172, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.25)', overflow: 'hidden' },
  wideThumbImg: { width: '100%', height: '100%' },
  wideBadge: {
    position: 'absolute', top: 9, left: 9, width: 29, height: 29, borderRadius: 15,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 },
  },
  wideLockOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(10,7,4,0.55)', alignItems: 'center', justifyContent: 'center' },
  wideLockEmoji: { fontSize: 26 },
  wideContent: { flex: 1, justifyContent: 'center' },
  wideTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wideStatusPill: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  wideStatusPillTxt: { fontFamily: fonts.fredokaSemibold, fontSize: 11.5, letterSpacing: 0.3 },
  wideSubLine: { fontFamily: fonts.fredoka, fontSize: 11.5, color: 'rgba(245,239,227,0.55)', marginTop: 4, letterSpacing: 0.3 },
  wideName: { fontFamily: fonts.fredokaSemibold, fontSize: 21, color: CREAM, marginTop: 6 },
  wideBlurb: { fontFamily: fonts.fredoka, fontSize: 12.5, color: 'rgba(245,239,227,0.6)', marginTop: 2, lineHeight: 17 },
  wideActionRow: { flexDirection: 'column', alignSelf: 'stretch', gap: 6, marginTop: 10 },
  widePreviewBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
    alignSelf: 'stretch',
    paddingHorizontal: 12, height: 32, borderRadius: 999,
    borderWidth: 1.5, backgroundColor: 'rgba(245,239,227,0.06)',
  },
  widePreviewBtnTxt: { fontFamily: fonts.fredokaSemibold, fontSize: 12, letterSpacing: 0.2 },
  wideSendBtn: {
    alignSelf: 'stretch', height: 40, borderRadius: 999,
    alignItems: 'center', justifyContent: 'center',
  },
  wideSendOff: { backgroundColor: 'rgba(245,239,227,0.10)' },
  wideSendOffTxt: { fontFamily: fonts.fredokaSemibold, fontSize: 13, color: 'rgba(245,239,227,0.65)' },

  // Legacy grid styles (kept for the buy-coins pack list rendering below).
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
  packRowBusy: { borderColor: 'rgba(232,163,196,0.5)', backgroundColor: 'rgba(232,163,196,0.08)' },

  // "Granting coins" overlay (post-payment, pre-webhook)
  grantBackdrop: { flex: 1, backgroundColor: 'rgba(10,7,4,0.9)', alignItems: 'center', justifyContent: 'center', padding: 30 },
  grantCard: { width: '100%', maxWidth: 320, backgroundColor: '#20160c', borderWidth: 1, borderColor: 'rgba(232,163,196,0.35)', borderRadius: 24, padding: 26, alignItems: 'center', shadowColor: '#e8a3c4', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 0 } },
  grantCoinWrap: { width: 88, height: 88, borderRadius: 44, backgroundColor: 'rgba(232,163,196,0.14)', alignItems: 'center', justifyContent: 'center', marginBottom: 16, shadowColor: '#f4b942', shadowOpacity: 0.55, shadowRadius: 16, shadowOffset: { width: 0, height: 0 } },
  grantCoin: { width: 62, height: 62, resizeMode: 'contain' },
  grantTitle: { fontFamily: fonts.serif, fontSize: 22, color: '#f5efe3', textAlign: 'center' },
  grantAmount: { fontFamily: fonts.sansBold, fontSize: 15, color: '#e8a3c4', textAlign: 'center', marginTop: 6, letterSpacing: 0.3 },
  grantHint: { fontFamily: fonts.sans, fontSize: 13, color: 'rgba(245,239,227,0.6)', textAlign: 'center', marginTop: 12, lineHeight: 19, paddingHorizontal: 6 },

  // Purchase success modal (post-webhook, or after poll window with softer copy)
  successCoinWrap: { width: 100, height: 100, borderRadius: 50, backgroundColor: 'rgba(244,185,66,0.16)', alignItems: 'center', justifyContent: 'center', marginBottom: 14, shadowColor: '#f4b942', shadowOpacity: 0.65, shadowRadius: 18, shadowOffset: { width: 0, height: 0 } },
  successCoin: { width: 72, height: 72, resizeMode: 'contain' },
  successTitle: { fontFamily: fonts.serif, fontSize: 22, color: '#f5efe3', textAlign: 'center' },
  packLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  packCoin: { width: 22, height: 22 },
  packCoins: { fontFamily: fonts.sansSemibold, fontSize: 17, color: '#f5efe3' },
  packGifts: { fontFamily: fonts.sans, fontSize: 12.5, color: 'rgba(245,239,227,0.5)' },
  packLeftCol: { flex: 1, marginRight: 12 },
  packCoverage: { fontFamily: fonts.fredoka, fontSize: 12, color: 'rgba(245,239,227,0.6)', marginTop: 2 },
  coverageLine: { fontFamily: fonts.fredoka, fontSize: 12.5, color: 'rgba(245,239,227,0.72)', marginTop: 6, letterSpacing: 0.2 },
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
  buySheet: { width: '100%', maxWidth: 360, maxHeight: '92%', backgroundColor: '#1a120a', borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)', borderRadius: 24, overflow: 'hidden' },
  buyScroll: { alignSelf: 'stretch', flexShrink: 1 },

  // Redesigned buy sheet — compact glass cards, dense enough to fit the whole
  // monthly ladder without a scroll on most screens. Copy lives with the
  // components at the top of the file.
  buyHeaderRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  buyCoinBadge: {
    width: 40, height: 40, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(244,185,66,0.14)',
    borderWidth: 1, borderColor: 'rgba(244,185,66,0.35)',
  },
  buyHeaderTitle: { fontFamily: fonts.serif, fontSize: 20, color: '#f5efe3', letterSpacing: -0.2 },
  buyHeaderSub: { fontFamily: fonts.sans, fontSize: 12, color: 'rgba(245,239,227,0.55)', marginTop: 2 },

  cardStack: { alignSelf: 'stretch', gap: 8, marginTop: 4 },

  // Monthly card — glass tint, 2 rows of content + a full-width CTA pill.
  subCardV2: {
    alignSelf: 'stretch',
    borderRadius: 16,
    backgroundColor: 'rgba(232,163,196,0.08)',
    borderWidth: 1, borderColor: 'rgba(232,163,196,0.28)',
    paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10,
  },
  subCardV2Best: {
    backgroundColor: 'rgba(232,163,196,0.16)',
    borderColor: '#e8a3c4',
    shadowColor: '#e8a3c4', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 0 },
  },
  subCardV2Active: { opacity: 0.75 },
  bestRibbonV2: {
    position: 'absolute', top: -8, right: 12,
    backgroundColor: '#e8a3c4',
    paddingHorizontal: 8, paddingVertical: 2,
    borderRadius: 999,
  },
  bestRibbonV2Txt: { fontFamily: fonts.sansBold, fontSize: 9, letterSpacing: 0.6, color: '#241811' },
  subRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  subCoinRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  subCoinsV2: { fontFamily: fonts.sansBold, fontSize: 20, color: '#f5efe3', letterSpacing: -0.4 },
  subMo: { fontFamily: fonts.sans, fontSize: 11.5, color: 'rgba(245,239,227,0.55)', marginLeft: -2 },
  subValueLine: {
    fontFamily: fonts.sansSemibold, fontSize: 12,
    color: '#8fcf9a', marginTop: 3, letterSpacing: 0.1,
  },
  subRightCol: { alignItems: 'flex-end' },
  subPriceV2: { fontFamily: fonts.sansBold, fontSize: 15, color: '#f5efe3' },
  subPriceMoV2: { fontFamily: fonts.sans, fontSize: 10.5, color: 'rgba(245,239,227,0.5)', marginTop: -1 },
  subCta: {
    alignSelf: 'stretch', height: 34, borderRadius: 999,
    backgroundColor: '#e8a3c4',
    alignItems: 'center', justifyContent: 'center',
    marginTop: 8,
  },
  subCtaBusy: { opacity: 0.6 },
  subCtaActive: {
    backgroundColor: 'transparent',
    borderWidth: 1, borderColor: 'rgba(232,163,196,0.6)',
  },
  subCtaTxt: { fontFamily: fonts.sansBold, fontSize: 13, color: '#241811', letterSpacing: 0.2 },
  subCtaActiveTxt: { fontFamily: fonts.sansSemibold, fontSize: 13, color: '#e8a3c4' },

  // One-time pack card — single row: coins + gifts on left, price pill on right.
  packCardV2: {
    alignSelf: 'stretch',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: 14,
    backgroundColor: 'rgba(245,239,227,0.05)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.12)',
    paddingHorizontal: 14, paddingVertical: 10,
    minHeight: 54, gap: 12,
  },
  packCardV2Busy: {
    backgroundColor: 'rgba(232,163,196,0.08)',
    borderColor: 'rgba(232,163,196,0.5)',
  },
  packLeftV2: { flex: 1 },
  packCoinsV2: { fontFamily: fonts.sansBold, fontSize: 17, color: '#f5efe3' },
  packGiftsV2: { fontFamily: fonts.sans, fontSize: 11.5, color: 'rgba(245,239,227,0.55)', marginTop: 2 },
  packPriceV2: {
    backgroundColor: '#e8a3c4',
    borderRadius: 999,
    paddingHorizontal: 14, paddingVertical: 7,
  },
  packPriceV2Txt: { fontFamily: fonts.sansBold, fontSize: 13, color: '#241811' },

  buySheetContent: { alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12 },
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
