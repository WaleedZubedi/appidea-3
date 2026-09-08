import { Asset } from 'expo-asset';
import { Canvas } from '@react-three/fiber/native';
import { useAnimations } from '@react-three/drei/native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GLTFLoader } from 'three-stdlib';
import { LoopOnce, type AnimationClip, type Group, type Object3D } from 'three';

import { fonts } from '@/theme/typography';

const IDLE_MODEL = require('../../../assets/models/bixi-idle.glb');

type ActionDef = { key: string; label: string; model: number };

const ACTION_DEFS: ActionDef[] = [
  { key: 'stretch', label: 'Stretch', model: require('../../../assets/models/bixi-stretch.glb') },
  { key: 'long', label: 'Long', model: require('../../../assets/models/bixi-long.glb') },
];

function loadClip(uri: string): Promise<AnimationClip> {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load(uri, (gltf) => resolve(gltf.animations[0]), undefined, reject);
  });
}

function loadScene(uri: string): Promise<{ scene: Object3D; clip: AnimationClip }> {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load(uri, (gltf) => resolve({ scene: gltf.scene, clip: gltf.animations[0] }), undefined, reject);
  });
}

type LoadedBixi = { scene: Object3D; clips: AnimationClip[] };

// Module-level cache: once loaded this session, revisiting the tab is instant
// instead of re-fetching + re-parsing three ~3MB glbs every time.
let cachedResult: LoadedBixi | null = null;
let cachedPromise: Promise<LoadedBixi> | null = null;

function loadAll(onStep: () => void): Promise<LoadedBixi> {
  if (!cachedPromise) {
    cachedPromise = (async () => {
      const idleAsset = await Asset.fromModule(IDLE_MODEL).downloadAsync();
      const idle = await loadScene(idleAsset.localUri!);
      idle.clip.name = 'idle';
      onStep();

      const actionClips: AnimationClip[] = [];
      for (const def of ACTION_DEFS) {
        const asset = await Asset.fromModule(def.model).downloadAsync();
        const clip = await loadClip(asset.localUri!);
        clip.name = def.key;
        actionClips.push(clip);
        onStep();
      }

      cachedResult = { scene: idle.scene, clips: [idle.clip, ...actionClips] };
      return cachedResult;
    })();
  }
  return cachedPromise;
}

type Trigger = { key: string; n: number } | null;

/** One persistent model (idle's mesh + skeleton). Action clips are retargeted
 * onto this skeleton (setAnimation, not a model swap) — every source glb
 * shares the same 446-joint rig. Buttons never disable: tapping a new action
 * mid-playback cross-fades from whatever is currently active, not just idle. */
function BixiModel({
  scene,
  clips,
  trigger,
}: {
  scene: Object3D;
  clips: AnimationClip[];
  trigger: Trigger;
}) {
  const group = useRef<Group>(null);
  const { actions, mixer } = useAnimations(clips, group);
  const currentKey = useRef('idle');

  useEffect(() => {
    actions.idle?.reset().play();
  }, [actions]);

  useEffect(() => {
    if (!trigger) return;
    const toAction = actions[trigger.key];
    if (!toAction) return;
    const fromAction = actions[currentKey.current];

    toAction.reset();
    toAction.setLoop(LoopOnce, 1);
    toAction.clampWhenFinished = true;
    toAction.fadeIn(0.2).play();
    if (fromAction && fromAction !== toAction) fromAction.fadeOut(0.2);
    currentKey.current = trigger.key;

    const handleFinished = () => {
      actions.idle?.reset().fadeIn(0.2).play();
      if (currentKey.current !== 'idle') toAction.fadeOut(0.2);
      currentKey.current = 'idle';
    };
    mixer.addEventListener('finished', handleFinished);
    return () => mixer.removeEventListener('finished', handleFinished);
  }, [trigger, actions, mixer]);

  return <primitive ref={group} object={scene} />;
}

export default function ThreeDScreen() {
  const [loaded, setLoaded] = useState<LoadedBixi | null>(cachedResult);
  const [loadedCount, setLoadedCount] = useState(cachedResult ? ACTION_DEFS.length + 1 : 0);
  const [trigger, setTrigger] = useState<Trigger>(null);
  const totalSteps = 1 + ACTION_DEFS.length;

  useEffect(() => {
    if (loaded) return;
    let cancelled = false;
    loadAll(() => { if (!cancelled) setLoadedCount((n) => n + 1); }).then((result) => {
      if (!cancelled) setLoaded(result);
    });
    return () => { cancelled = true; };
  }, [loaded]);

  const progress = loadedCount / totalSteps;

  return (
    <View style={styles.wrap}>
      {loaded ? (
        <Canvas
          camera={{ position: [0, 1, 3], fov: 50 }}
          gl={{ antialias: false, powerPreference: 'high-performance' }}
        >
          <ambientLight intensity={1} />
          <directionalLight position={[2, 3, 2]} intensity={1.5} />
          <BixiModel scene={loaded.scene} clips={loaded.clips} trigger={trigger} />
        </Canvas>
      ) : (
        <View style={styles.loadingWrap}>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
          <Text style={styles.loadingText}>Waking up Bixi… {Math.round(progress * 100)}%</Text>
        </View>
      )}

      <View style={styles.buttonRow}>
        {ACTION_DEFS.map((def) => (
          <Pressable
            key={def.key}
            style={styles.button}
            disabled={!loaded}
            onPress={() => setTrigger((t) => ({ key: def.key, n: (t?.n ?? 0) + 1 }))}
          >
            <Text style={styles.buttonText}>{def.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#140e08' },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 48 },
  progressTrack: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(245,239,227,0.15)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 3, backgroundColor: '#8f7ae0' },
  loadingText: { fontFamily: fonts.sansSemibold, fontSize: 14, color: 'rgba(245,239,227,0.7)' },
  buttonRow: {
    position: 'absolute',
    bottom: 120,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  button: {
    backgroundColor: '#8f7ae0',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 999,
  },
  buttonText: { fontFamily: fonts.sansSemibold, fontSize: 15, color: '#fff' },
});
