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
