/**
 * In-app purchases (RevenueCat) - iOS consumable coin packs.
 *
 * Coins are credited SERVER-SIDE by the `rc-webhook` edge function (idempotent by
 * store transaction id). The client only kicks off the purchase and then re-reads
 * the wallet. RevenueCat's identity is set to the Supabase user id so the webhook
 * knows whose shared pair-wallet to credit.
 *
 * The native module ships in an EAS build; in Expo Go or a binary that predates it,
 * every call here no-ops gracefully (nothing throws, the store just stays empty).
 */
import { Platform } from 'react-native';
import Purchases, { PRODUCT_CATEGORY, type PurchasesStoreProduct } from 'react-native-purchases';

import { REVENUECAT_APPLE_KEY, REVENUECAT_GOOGLE_KEY } from './config';

/** product id → coins granted (mirror of the server-side coin_products catalog).
 * The 3000 mega-pack ships alongside the paid-skins launch (Radiant costs 1200,
 * so a single 3000-pack covers a skin + a stack of gifts). Product id is
 * pending Waleed's App Store Connect config; the row will render but purchase
 * will no-op until the product exists in the store. */
export const COIN_PACKS: Record<string, number> = {
  'world.bixi.coins.100':  100,   // $1.99
  'world.bixi.coins.300':  300,   // $4.99 — Heart Glasses in one tap
  'world.bixi.coins.700':  700,   // $9.99
  'world.bixi.coins.2500': 2500,  // $14.99 — Legendary Bixi in one tap (NEW, pending ASC approval)
  'world.bixi.coins.7000': 7000,  // $29.99 — whale tier, Legendary + Radiant + Glasses (NEW, pending ASC approval)
};
const COIN_IDS = Object.keys(COIN_PACKS);

/** the monthly coin memberships: auto-renewable subscriptions that drop coins every
 * month. Each tier gives MORE coins than the same-priced one-time pack. Coins are
 * credited server-side by the webhook on INITIAL_PURCHASE and each RENEWAL (same
 * coin_products catalog). `oneTimeCoins` is the same-price consumable pack - the UI
 * strikes its gift count through so the monthly value pops. */
export const MEMBERSHIP_TIERS: { productId: string; coins: number; oneTimeCoins: number }[] = [
  { productId: 'world.bixi.coins.monthly.200',  coins: 200,  oneTimeCoins: 100 },
  // Bumped 400→600 at $4.99 (was 1.33x uplift, now 2x). Same product ID: existing
  // subscribers keep paying $4.99 and auto-benefit at next renewal (server catalog
  // grants 600 now).
  { productId: 'world.bixi.coins.monthly.400b', coins: 600,  oneTimeCoins: 300 },
  // Bumped 1200→1500 at $9.99 (was 1.71x uplift, now 2.14x). Same pattern.
  { productId: 'world.bixi.coins.monthly.1200', coins: 1500, oneTimeCoins: 700 },
  // NEW whale tier at $14.99 — Legendary in month 1 + perks. Server catalog
  // seeded inactive until this product goes live in App Store Connect.
  { productId: 'world.bixi.coins.monthly.4000', coins: 4000, oneTimeCoins: 2500 },
];
const MEMBERSHIP_IDS = MEMBERSHIP_TIERS.map((t) => t.productId);
/** subscription product id → coins granted (mirror of server-side coin_products) */
export const MEMBERSHIP_COINS: Record<string, number> = Object.fromEntries(
  MEMBERSHIP_TIERS.map((t) => [t.productId, t.coins]),
);

let configured = false;

/** configure the SDK once. iOS uses the Apple key + StoreKit, Android uses the
 * Google key + Play Billing. Web / other platforms no-op. Safe to call anytime. */
export function configureIAP(): void {
  if (configured) return;
  const apiKey = Platform.OS === 'ios' ? REVENUECAT_APPLE_KEY
    : Platform.OS === 'android' ? REVENUECAT_GOOGLE_KEY
    : '';
  if (!apiKey) return;
  try {
    Purchases.configure({ apiKey });
    configured = true;
  } catch {
    /* native module missing (Expo Go / old binary) → IAP stays off */
  }
}

/** tie RevenueCat to the Supabase user so purchases credit the right wallet. */
export async function iapLogin(uid: string | null): Promise<void> {
  if (!configured || !uid) return;
  try { await Purchases.logIn(uid); } catch { /* ignore */ }
}

export async function iapLogout(): Promise<void> {
  if (!configured) return;
  try { await Purchases.logOut(); } catch { /* ignore */ }
}

/**
 * Confirm RevenueCat is logged in AS `uid` before a purchase. This is a money-safety
 * guard: if the launch-time iapLogin() silently failed (network blip / cold start),
 * RevenueCat would still be an anonymous id, the purchase webhook would fire with an
 * app_user_id that maps to no profile, and the buyer would be charged with no coins
 * delivered. So we (re)log-in and verify the identity actually stuck - if it doesn't,
 * the caller must NOT charge.
 */
export async function ensureIapIdentity(uid: string | null): Promise<boolean> {
  if (!configured || !uid) return false;
  try {
    await Purchases.logIn(uid);
    const current = await Purchases.getAppUserID();
    return current === uid;
  } catch {
    return false;
  }
}

export type CoinPack = {
  productId: string;
  coins: number;
  priceString: string;         // localized, e.g. "$1.99"
  product: PurchasesStoreProduct;
};

/** the purchasable coin packs, small → large. Empty array if IAP is unavailable. */
export async function getCoinPacks(): Promise<CoinPack[]> {
  if (!configured) return [];
  try {
    const products = await Purchases.getProducts(COIN_IDS, PRODUCT_CATEGORY.NON_SUBSCRIPTION);
    return products
      .map((p) => ({
        productId: p.identifier,
        coins: COIN_PACKS[p.identifier] ?? 0,
        // fall back to the numeric price if the localized string is missing
        priceString: p.priceString || (p.price != null ? `${p.currencyCode ?? ''} ${p.price}`.trim() : ''),
        product: p,
      }))
      .filter((p) => p.coins > 0)
      .sort((a, b) => a.coins - b.coins);
  } catch {
    return [];
  }
}

export type Membership = {
  productId: string;
  coins: number;
  oneTimeCoins: number;    // same-price one-time pack, for the struck-through comparison
  priceString: string;     // localized, e.g. "$9.99"
  product: PurchasesStoreProduct;
};

/** the monthly membership tiers, small → large. Empty if IAP/products unavailable. */
export async function getMemberships(): Promise<Membership[]> {
  if (!configured) return [];
  try {
    const products = await Purchases.getProducts(MEMBERSHIP_IDS, PRODUCT_CATEGORY.SUBSCRIPTION);
    const byId = new Map(products.map((p) => [p.identifier, p]));
    return MEMBERSHIP_TIERS
      .map((t) => {
        const p = byId.get(t.productId);
        if (!p) return null;
        return {
          productId: t.productId,
          coins: t.coins,
          oneTimeCoins: t.oneTimeCoins,
          priceString: p.priceString || (p.price != null ? `${p.currencyCode ?? ''} ${p.price}`.trim() : ''),
          product: p,
        } as Membership;
      })
      .filter((m): m is Membership => m !== null);
  } catch {
    return [];
  }
}

/** the active membership tier's product id, or null (drives Subscribe vs Manage). */
export async function getActiveMembership(): Promise<string | null> {
  if (!configured) return null;
  try {
    const info = await Purchases.getCustomerInfo();
    const active = info.activeSubscriptions ?? [];
    return MEMBERSHIP_IDS.find((id) => active.includes(id)) ?? null;
  } catch {
    return null;
  }
}

export type BuyResult = 'ok' | 'cancelled' | 'error';

/**
 * Run the StoreKit purchase. Coins arrive via the webhook shortly after 'ok'.
 * Aborts (without charging) if RevenueCat can't be confirmed as `uid` - otherwise a
 * purchase could be attributed to an anonymous id and the coins would be lost.
 */
export async function buyCoins(product: PurchasesStoreProduct, uid: string | null): Promise<BuyResult> {
  if (!configured) return 'error';
  if (!(await ensureIapIdentity(uid))) return 'error'; // don't charge if we can't attribute it
  try {
    await Purchases.purchaseStoreProduct(product);
    return 'ok';
  } catch (e) {
    if ((e as { userCancelled?: boolean })?.userCancelled) return 'cancelled';
    return 'error';
  }
}

/** Subscribe to the monthly coin membership. Same identity guard as buyCoins so a
 * renewal can't be misattributed. Coins land via the webhook (first + each month). */
export async function buyMembership(product: PurchasesStoreProduct, uid: string | null): Promise<BuyResult> {
  if (!configured) return 'error';
  if (!(await ensureIapIdentity(uid))) return 'error';
  try {
    await Purchases.purchaseStoreProduct(product);
    return 'ok';
  } catch (e) {
    if ((e as { userCancelled?: boolean })?.userCancelled) return 'cancelled';
    return 'error';
  }
}

/** Restore prior purchases (App Store requirement for subscriptions). */
export async function restorePurchases(): Promise<boolean> {
  if (!configured) return false;
  try {
    const info = await Purchases.restorePurchases();
    return (info.activeSubscriptions?.length ?? 0) > 0;
  } catch {
    return false;
  }
}
