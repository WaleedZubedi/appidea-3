import { View, type ViewStyle, type StyleProp } from 'react-native';
import type { PropsWithChildren } from 'react';

// Fallback for expo-blur when the native ExpoBlurView isn't registered in the
// current binary. Renders a plain tinted View with the same interface so
// callsites don't need to change. Ships as a hotfix; can be swapped back to
// `import { BlurView } from 'expo-blur'` once the binary is rebuilt with a
// matching expo-blur.
type BlurProps = PropsWithChildren<{
  intensity?: number;
  tint?: 'light' | 'dark' | 'default' | 'systemChromeMaterial' | 'systemChromeMaterialDark' | string;
  style?: StyleProp<ViewStyle>;
  experimentalBlurMethod?: string;
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
}>;

export function BlurView({ tint, style, children, pointerEvents }: BlurProps) {
  const bg = tint === 'light'
    ? 'rgba(245,239,227,0.55)'
    : tint === 'default'
      ? 'rgba(20,14,8,0.55)'
      : 'rgba(20,14,8,0.72)'; // dark + system-material-dark → same dark fallback
  return (
    <View style={[style, { backgroundColor: bg }]} pointerEvents={pointerEvents}>
      {children}
    </View>
  );
}
