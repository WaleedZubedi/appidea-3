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

import { REVENUECAT_APPLE_KEY } from './config';

/** product id → coins granted (mirror of the server-side coin_products catalog) */
export const COIN_PACKS: Record<string, number> = {
  'world.bixi.coins.100': 100,
  'world.bixi.coins.300': 300,
  'world.bixi.coins.700': 700,
};
const COIN_IDS = Object.keys(COIN_PACKS);

/** the monthly coin membership: an auto-renewable subscription that drops coins
 * every month. Coins are credited server-side by the webhook on INITIAL_PURCHASE
 * and each RENEWAL (same coin_products catalog). */
export const MEMBERSHIP_ID = 'world.bixi.coins.monthly';
export const MEMBERSHIP_COINS = 700;

let configured = false;

/** configure the SDK once (iOS only, native module required). Safe to call anytime. */
export function configureIAP(): void {
  if (configured || Platform.OS !== 'ios' || !REVENUECAT_APPLE_KEY) return;
  try {
    Purchases.configure({ apiKey: REVENUECAT_APPLE_KEY });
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
  priceString: string;   // localized, e.g. "$9.99"
  product: PurchasesStoreProduct;
};

/** the monthly coin membership product (or null if IAP/product unavailable). */
export async function getMembership(): Promise<Membership | null> {
  if (!configured) return null;
  try {
    const products = await Purchases.getProducts([MEMBERSHIP_ID], PRODUCT_CATEGORY.SUBSCRIPTION);
    const p = products.find((x) => x.identifier === MEMBERSHIP_ID);
    if (!p) return null;
    return {
      productId: p.identifier,
      coins: MEMBERSHIP_COINS,
      priceString: p.priceString || (p.price != null ? `${p.currencyCode ?? ''} ${p.price}`.trim() : ''),
      product: p,
    };
  } catch {
    return null;
  }
}

/** is the current user an active member? (used to show Subscribe vs Manage). */
export async function isSubscribed(): Promise<boolean> {
  if (!configured) return false;
  try {
    const info = await Purchases.getCustomerInfo();
    return info.activeSubscriptions?.includes(MEMBERSHIP_ID) ?? false;
  } catch {
    return false;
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
