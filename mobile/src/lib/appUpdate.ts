/**
 * "Please update" check. Fetches the current min/latest version from Supabase
 * on app launch, compares against the binary's version (Constants.expoConfig.version),
 * and returns the modal state.
 *
 * Only fires for NATIVE binary updates - OTA updates (expo-updates) don't change
 * the binary version, so users on the latest binary + a stale JS bundle never see
 * this. Bump `latest_version` in the `app_config` table on release day to nudge
 * users. Bump `min_version` for a hard forced-update (security, breaking change).
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase } from './supabase';

export type UpdateMode = 'none' | 'soft' | 'hard';

export interface UpdatePromptState {
  mode: UpdateMode;
  latestVersion: string;
  currentVersion: string;
  message: string | null;
}

/** Compare two semver-ish strings. Returns -1, 0, 1. */
function cmpVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const av = pa[i] ?? 0;
    const bv = pb[i] ?? 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}

export async function checkForUpdate(): Promise<UpdatePromptState> {
  const current = (Constants.expoConfig?.version ?? '0.0.0') as string;
  if (!supabase) return { mode: 'none', latestVersion: current, currentVersion: current, message: null };
  try {
    // Look for platform-specific row first, fall back to the 'all' row.
    const { data, error } = await supabase
      .from('app_config')
      .select('platform,min_version,latest_version,message')
      .in('platform', [Platform.OS, 'all']);
    if (error || !data?.length) return { mode: 'none', latestVersion: current, currentVersion: current, message: null };
    const cfg = data.find((r) => r.platform === Platform.OS) ?? data.find((r) => r.platform === 'all');
    if (!cfg) return { mode: 'none', latestVersion: current, currentVersion: current, message: null };
    if (cmpVersions(current, cfg.min_version) < 0) {
      return { mode: 'hard', latestVersion: cfg.latest_version, currentVersion: current, message: cfg.message };
    }
    if (cmpVersions(current, cfg.latest_version) < 0) {
      return { mode: 'soft', latestVersion: cfg.latest_version, currentVersion: current, message: cfg.message };
    }
    return { mode: 'none', latestVersion: cfg.latest_version, currentVersion: current, message: null };
  } catch {
    return { mode: 'none', latestVersion: current, currentVersion: current, message: null };
  }
}

/** App Store / Play Store link. https URLs auto-open the native store app on
 * iOS/Android without needing LSApplicationQueriesSchemes in Info.plist — so
 * this is safe to change without a new native binary. Bixi App Store ID: 6795158782. */
export function storeUrl(): string {
  if (Platform.OS === 'ios') return 'https://apps.apple.com/app/id6795158782';
  return 'https://play.google.com/store/apps/details?id=world.bixi.app';
}
