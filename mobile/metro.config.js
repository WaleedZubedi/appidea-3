// Learn more: https://docs.expo.dev/guides/customizing-metro/
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// 3D model files aren't in Metro's default asset extensions — without this,
// require()-ing a .glb resolves to a JS module and Metro tries to parse the
// binary as source.
config.resolver.assetExts.push('glb', 'gltf', 'bin');

// zustand's ESM (.mjs) build uses `import.meta.env`, which SDK-54 Metro doesn't transform
// for its classic-script output (breaks web AND native). Disabling package `exports`
// resolution makes Metro use the CommonJS builds (no import.meta).
config.resolver.unstable_enablePackageExports = false;

// …but posthog-react-native imports `@posthog/core/surveys`, a package-`exports`
// subpath that Metro can't map while exports are disabled. Redirect that one
// specifier to its real built file so the default resolver handles it.
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@posthog/core/surveys') {
    moduleName = '@posthog/core/dist/surveys/index.js';
  }
  return (defaultResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
