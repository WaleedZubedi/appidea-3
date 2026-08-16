import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Circle } from 'react-native-svg';

import { useBixi } from '@/game/store';
import { fonts } from '@/theme/typography';

const HINT_INTERVAL = 48 * 60 * 60 * 1000; // re-show the gift hint every 48h
const MILESTONE_STREAKS = [15, 30, 60, 90, 120, 150, 180, 365]; // growth-tab milestones
const capName = (v?: string) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : '');

const ACTIVE = '#ffffff';
const INACTIVE = 'rgba(255,255,255,0.5)';

function Home({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1Z" stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}
function Sprout({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path d="M12 21V10" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Path d="M12 12C6.5 12 3 8.5 3 4c5.5 0 9 3.5 9 8Z" stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="round" />
      <Path d="M12 13c5 0 8-3 8-7-5 0-8 3-8 7Z" stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="round" />
    </Svg>
  );
}
function Book({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path d="M5 5a2 2 0 0 1 2-2h11v16H7a2 2 0 0 0-2 2Z" stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="round" />
      <Path d="M5 19a2 2 0 0 1 2-2h11" stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" />
    </Svg>
  );
}
function Shirt({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path
        d="M9 4 L3.5 7 L6 10.6 L8 9.6 V19.4 a0.6 0.6 0 0 0 0.6 0.6 H15.4 a0.6 0.6 0 0 0 0.6 -0.6 V9.6 L18 10.6 L20.5 7 L15 4"
        stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="round" strokeLinecap="round"
      />
      <Path d="M9 4 C9.4 6 10.5 7 12 7 C13.5 7 14.6 6 15 4" stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
function Person({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Circle cx={12} cy={8} r={4} stroke={color} strokeWidth={1.8} fill="none" />
      <Path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" />
    </Svg>
  );
}
function Gift({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path d="M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="round" />
      <Path d="M3 6h18v3H3Z" stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="round" />
      <Path d="M12 6v14" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Path d="M12 6C11 3.8 7.7 3.8 8 5.9 8.2 7 10.4 6 12 6Zm0 0c1-2.2 4.3-2.2 4 -0.1C15.8 7 13.6 6 12 6Z" stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="round" />
    </Svg>
  );
}

// routes that render on their own full-screen page → the floating tab bar hides
// (they show a back arrow instead). journal is off the tab bar (reached from the
// home book icon); wardrobe + gift are normal tabs and keep the bar.
const HIDE_BAR = new Set(['journal']);

const ICONS: Record<string, (p: { color: string }) => React.ReactElement> = {
  index: Home,
  wardrobe: Shirt,
  gift: Gift,
  growth: Sprout,
  you: Person,
};

// each tab lights up in its own brand colour when active
const ROUTE_COLOR: Record<string, string> = {
  index: '#e6733f',    // warm coral
  wardrobe: '#e8a3c4', // soft pink
  gift: '#e0a52a',     // amber
  growth: '#6fc07a',   // leaf green
  you: '#5db1e0',      // sky blue
};

function GlassTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const s = useBixi();
  const [hint, setHint] = useState(false);
  // on app open, nudge toward gifting - but only when it's actually usable, and
  // no more than once every 48h.
  useEffect(() => {
    const paired = s.keepers.length >= 2;
    // gifting unlocks on pairing (no streak) - nudge paired users toward it
    if (paired && Date.now() - (s.giftHintAt || 0) > HINT_INTERVAL) {
      setHint(true);
      const t = setTimeout(() => { setHint(false); useBixi.getState().markGiftHintShown(); }, 8000);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeName = state.routes[state.index]?.name;
  if (HIDE_BAR.has(activeName)) return null; // full-screen sub-page → no tab bar
  // Home (index) sits on a dark image → light glass; other tabs are light pages → dark glass
  const onDarkPage = activeName === 'index';
  const activeColor = onDarkPage ? ACTIVE : '#ffffff';
  const inactiveColor = onDarkPage ? INACTIVE : 'rgba(255,255,255,0.55)';
  const partner = s.keepers.find((k) => !k.isSelf);
  const partnerName = capName(partner?.name && partner.name !== 'Your person' ? partner.name : '') || 'your person';
  const dismissHint = () => { setHint(false); useBixi.getState().markGiftHintShown(); };
  // a growth milestone was reached but not yet viewed → glow the growth icon
  const newMilestone = MILESTONE_STREAKS.some((m) => (s.bestStreak ?? 0) >= m && (s.growthSeenStreak ?? 0) < m);

  return (
    <View style={[styles.wrap, { bottom: insets.bottom + 14 }]} pointerEvents="box-none">
      {hint && (
        <View style={styles.hintWrap} pointerEvents="box-none">
          <Pressable onPress={dismissHint} style={styles.hintBubble}>
            <Text style={styles.hintText}>🎁  Surprise {partnerName} with a little gift</Text>
          </Pressable>
          <View style={styles.hintArrow} />
        </View>
      )}
      <View style={[styles.bar, onDarkPage ? styles.barLight : styles.barDark]}>
        {state.routes.map((route, i) => {
          const focused = state.index === i;
          const Icon = ICONS[route.name];
          if (!Icon) return null;
          const tint = ROUTE_COLOR[route.name] ?? activeColor;
          const onPress = () => {
            if (route.name === 'gift') dismissHint();
            if (route.name === 'growth') useBixi.getState().markGrowthSeen();
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
          };
          const glow = route.name === 'growth' && newMilestone;
          return (
            <Pressable key={route.key} onPress={onPress} hitSlop={6} style={styles.item}>
              <View style={[styles.iconWrap, focused && (onDarkPage ? styles.iconWrapActive : styles.iconWrapActiveDark), glow && styles.iconWrapGlow]}>
                <Icon color={glow ? '#6fc07a' : focused ? tint : inactiveColor} />
                {glow && <View style={styles.glowDot} />}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <GlassTabBar {...props} />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="wardrobe" />
      <Tabs.Screen name="gift" />
      <Tabs.Screen name="growth" />
      <Tabs.Screen name="you" />
      <Tabs.Screen name="journal" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 20, right: 20, alignItems: 'stretch' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    shadowColor: '#000',
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
  },
  barLight: {
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderColor: 'rgba(255,255,255,0.22)',
    shadowOpacity: 0.35,
  },
  barDark: {
    backgroundColor: 'rgba(20,14,8,0.82)',
    borderColor: 'rgba(255,255,255,0.10)',
    shadowOpacity: 0.5,
  },
  hintWrap: { position: 'absolute', left: 0, right: 0, bottom: 68, alignItems: 'center' },
  hintBubble: { backgroundColor: '#e8a3c4', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14, maxWidth: 280, shadowColor: '#000', shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35 },
  hintText: { fontFamily: fonts.sansSemibold, fontSize: 13, color: '#241811', textAlign: 'center' },
  hintArrow: { width: 0, height: 0, borderLeftWidth: 7, borderRightWidth: 7, borderTopWidth: 8, borderStyle: 'solid', borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: '#e8a3c4', marginTop: -0.5 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  iconWrap: {
    width: 50,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapActive: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  iconWrapActiveDark: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.20)',
  },
  iconWrapGlow: {
    backgroundColor: 'rgba(111,192,122,0.18)',
    shadowColor: '#6fc07a',
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
  },
  glowDot: {
    position: 'absolute',
    top: 6,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#6fc07a',
  },
});
