import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { BlurView } from '@/ui/BlurShim';
import { MotiView } from 'moti';
import { Cube, Gift, House, Sparkle, User } from 'phosphor-react-native';
import { useEffect, useState, type ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tapHaptic } from '@/lib/haptics';
import { useBixi } from '@/game/store';
import { fonts } from '@/theme/typography';

const HINT_INTERVAL = 48 * 60 * 60 * 1000;
const capName = (v?: string) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : '');

const HIDE_BAR = new Set(['journal']);

/** Phosphor icon per route. Duotone weight gives the pill a soft, drawn feel
 * without being stark like line icons. Focused state uses `fill` for pop. */
type PhosphorProps = { color: string; size?: number; weight?: 'regular' | 'duotone' | 'fill' };
const ICONS: Record<string, ComponentType<PhosphorProps>> = {
  index: House,
  gift: Gift,
  accessories: Sparkle,
  'three-d': Cube,
  you: User,
};

/** Each tab lights up in its own brand colour — carried from the old bar. */
const ROUTE_COLOR: Record<string, string> = {
  index: '#f0895f',
  gift: '#e0a94a',
  accessories: '#f0c94a',  // warm amber for the bling tab
  'three-d': '#8f7ae0',
  you: '#63a9d6',
};

/** Visible tab order — freemium pivot dropped the Growth tab and slotted
 * Accessories into its position. (journal is reached from the home book icon). */
const VISIBLE = ['index', 'accessories', 'three-d', 'gift', 'you'] as const;

function GlassTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const s = useBixi();
  const [hint, setHint] = useState(false);
  const [barW, setBarW] = useState(0);

  useEffect(() => {
    const paired = s.keepers.length >= 2;
    if (paired && Date.now() - (s.giftHintAt || 0) > HINT_INTERVAL) {
      setHint(true);
      const t = setTimeout(() => { setHint(false); useBixi.getState().markGiftHintShown(); }, 8000);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeName = state.routes[state.index]?.name;
  if (HIDE_BAR.has(activeName)) return null;

  // filter to visible routes + preserve order; index within VISIBLE drives the pill
  const items = VISIBLE
    .map((name) => state.routes.find((r) => r.name === name))
    .filter((r): r is (typeof state.routes)[number] => !!r);
  const activeIdx = Math.max(0, items.findIndex((r) => r.key === state.routes[state.index]?.key));

  const onDarkPage = activeName === 'index';
  const partner = s.keepers.find((k) => !k.isSelf);
  const partnerName = capName(partner?.name && partner.name !== 'Your person' ? partner.name : '') || 'your person';
  const dismissHint = () => { setHint(false); useBixi.getState().markGiftHintShown(); };

  const activeColor = ROUTE_COLOR[activeName] ?? '#f0895f';

  return (
    <View style={[styles.wrap, { bottom: insets.bottom + 14 }]} pointerEvents="box-none">
      {hint && (
        <View style={styles.hintWrap} pointerEvents="box-none">
          <Pressable onPress={dismissHint} style={styles.hintBubble}>
            <Text style={styles.hintText}>Surprise {partnerName} with a little gift</Text>
          </Pressable>
          <View style={styles.hintArrow} />
        </View>
      )}

      {/* real iOS glass — BlurView fills the pill, subtle tinted overlay + hairline border on top */}
      <View style={styles.barShell} onLayout={(e) => setBarW(e.nativeEvent.layout.width)}>
        <BlurView
          intensity={onDarkPage ? 60 : 40}
          tint={onDarkPage ? 'dark' : 'systemChromeMaterialDark'}
          style={StyleSheet.absoluteFill}
          experimentalBlurMethod="dimezisBlurView"
        />
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.tintOverlay,
            { backgroundColor: onDarkPage ? 'rgba(20,14,8,0.35)' : 'rgba(20,14,8,0.55)' },
          ]}
          pointerEvents="none"
        />

        {/* sliding indicator — a small glowing dot at the BOTTOM of the bar
            that tracks the active tab. Replaces the fat tinted pill with
            something quieter and more premium. The moti spring is what the
            user said felt good; we kept it on the dot. */}
        {barW > 0 && (() => {
          const rowPad = 6;
          const inner = Math.max(0, barW - rowPad * 2);
          const slot = inner / items.length;
          const dotW = 22;
          const originLeft = rowPad + slot / 2 - dotW / 2;
          return (
            <MotiView
              pointerEvents="none"
              animate={{ translateX: activeIdx * slot }}
              transition={{ type: 'spring', damping: 18, stiffness: 220, mass: 0.8 }}
              style={[
                styles.indicator,
                {
                  left: originLeft,
                  width: dotW,
                  backgroundColor: activeColor,
                  shadowColor: activeColor,
                },
              ]}
            />
          );
        })()}

        <View style={styles.itemsRow}>
          {items.map((route) => {
            const focused = route.key === state.routes[state.index]?.key;
            const Icon = ICONS[route.name];
            if (!Icon) return null;
            const tint = ROUTE_COLOR[route.name] ?? '#ffffff';
            const inactive = 'rgba(245,239,227,0.55)';

            const onPress = () => {
              tapHaptic();
              if (route.name === 'gift') dismissHint();
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
            };

            return (
              <Pressable key={route.key} onPress={onPress} hitSlop={6} style={styles.item}>
                <MotiView
                  animate={{ translateY: focused ? -3 : 0, scale: focused ? 1.06 : 1 }}
                  transition={{ type: 'spring', damping: 16, stiffness: 280 }}
                  style={styles.iconWrap}
                >
                  <Icon
                    color={focused ? tint : inactive}
                    size={focused ? 26 : 22}
                    weight={focused ? 'fill' : 'regular'}
                  />
                </MotiView>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: '#140e08' } }}
      tabBar={(props) => <GlassTabBar {...props} />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="accessories" />
      <Tabs.Screen name="three-d" />
      <Tabs.Screen name="gift" />
      <Tabs.Screen name="you" />
      <Tabs.Screen name="journal" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 20, right: 20, alignItems: 'stretch' },
  barShell: {
    height: 62,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(245,239,227,0.14)',
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 26,
    shadowOffset: { width: 0, height: 14 },
  },
  tintOverlay: { borderRadius: 999 },
  itemsRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', height: '100%' },
  iconWrap: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
  },
  indicator: {
    position: 'absolute',
    bottom: 8,
    height: 3,
    borderRadius: 2,
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  hintWrap: { position: 'absolute', left: 0, right: 0, bottom: 76, alignItems: 'center' },
  hintBubble: {
    backgroundColor: '#e8a3c4',
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14, maxWidth: 280,
    shadowColor: '#000', shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35,
  },
  hintText: { fontFamily: fonts.sansSemibold, fontSize: 13, color: '#241811', textAlign: 'center' },
  hintArrow: {
    width: 0, height: 0, borderLeftWidth: 7, borderRightWidth: 7, borderTopWidth: 8, borderStyle: 'solid',
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: '#e8a3c4', marginTop: -0.5,
  },
});
