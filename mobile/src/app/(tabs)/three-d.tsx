import { Asset } from 'expo-asset';
import { Canvas } from '@react-three/fiber/native';
import { useAnimations } from '@react-three/drei/native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GLTFLoader } from 'three-stdlib';
import { LoopOnce, type AnimationClip, type Group, type Object3D } from 'three';

import { fonts } from '@/theme/typography';

// Tab bar sits at `insets.bottom + 14` and is 62 tall (see (tabs)/_layout.tsx) —
// clear its top edge plus a margin before stacking our own button rows.
const TAB_BAR_CLEARANCE = 14 + 62 + 16;

const MODEL = require('../../../assets/models/bixi-all.glb');
const CROWN_MODEL = require('../../../assets/models/crown.glb');
const GLASSES_MODEL = require('../../../assets/models/glasses.glb');

const ACTION_LABELS: { key: string; label: string }[] = [
  { key: 'stretch', label: 'Stretch' },
  { key: 'long', label: 'Long' },
];

// The file's embedded clip names (BIXI_Idle / BIXI_Stretch / BIXI_Long)
// get normalized to these short keys so the rest of the component doesn't
// care about the exporter's exact naming.
function clipKey(name: string): string | null {
  const n = name.toLowerCase();
  if (n.includes('idle')) return 'idle';
  if (n.includes('stretch')) return 'stretch';
  if (n.includes('long')) return 'long';
  return null;
}

type LoadedBixi = { scene: Object3D; clips: AnimationClip[]; crown: Object3D; glasses: Object3D };

function loadModule(module: number): Promise<Object3D> {
  return new Promise((resolve, reject) => {
    Asset.fromModule(module).downloadAsync().then((asset) => {
      new GLTFLoader().load(asset.localUri!, (gltf) => resolve(gltf.scene), undefined, reject);
    }, reject);
  });
}

// Module-level cache: once loaded this session, revisiting the tab is instant
// instead of re-fetching + re-parsing the glb every time.
let cachedResult: LoadedBixi | null = null;
let cachedPromise: Promise<LoadedBixi> | null = null;

function loadAll(onProgress: (fraction: number) => void): Promise<LoadedBixi> {
  if (!cachedPromise) {
    cachedPromise = (async () => {
      const asset = await Asset.fromModule(MODEL).downloadAsync();
      const main = await new Promise<{ scene: Object3D; clips: AnimationClip[] }>((resolve, reject) => {
        new GLTFLoader().load(
          asset.localUri!,
          (gltf) => {
            const clips = gltf.animations.map((clip) => {
              const key = clipKey(clip.name);
              if (key) clip.name = key;
              return clip;
            });
            resolve({ scene: gltf.scene, clips });
          },
          (evt) => { if (evt.total) onProgress(evt.loaded / evt.total); },
          reject,
        );
      });
      const [crown, glasses] = await Promise.all([
        loadModule(CROWN_MODEL),
        loadModule(GLASSES_MODEL),
      ]);
      cachedResult = { scene: main.scene, clips: main.clips, crown, glasses };
      return cachedResult;
    })();
  }
  return cachedPromise;
}

type Trigger = { key: string; n: number } | null;

/** One model, one skeleton, three clips (idle + two one-shot actions) sharing
 * a single AnimationMixer. Buttons never disable: tapping a new action
 * mid-playback cross-fades from whatever is currently active, not just idle.
 * Accessories parent onto the character's HeadAccessory/FaceAccessory nodes
 * so they inherit the skeleton's transform (head bob, animations, etc). */
function BixiModel({
  scene,
  clips,
  trigger,
  crown,
  glasses,
  crownOn,
  glassesOn,
}: {
  scene: Object3D;
  clips: AnimationClip[];
  trigger: Trigger;
  crown: Object3D;
  glasses: Object3D;
  crownOn: boolean;
  glassesOn: boolean;
}) {
  const group = useRef<Group>(null);
  const { actions, mixer } = useAnimations(clips, group);
  const currentKey = useRef('idle');

  useEffect(() => {
    actions.idle?.reset().play();
  }, [actions]);

  useEffect(() => {
    const headAnchor = scene.getObjectByName('HeadAccessory');
    if (!headAnchor) {
      console.warn('[3D] "HeadAccessory" node not found on character — crown not attached');
      return;
    }
    if (crownOn) headAnchor.add(crown);
    else headAnchor.remove(crown);
  }, [scene, crown, crownOn]);

  useEffect(() => {
    const faceAnchor = scene.getObjectByName('FaceAccessory');
    if (!faceAnchor) {
      console.warn('[3D] "FaceAccessory" node not found on character — glasses not attached');
      return;
    }
    if (glassesOn) faceAnchor.add(glasses);
    else faceAnchor.remove(glasses);
  }, [scene, glasses, glassesOn]);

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
  const insets = useSafeAreaInsets();
  const [loaded, setLoaded] = useState<LoadedBixi | null>(cachedResult);
  const [progress, setProgress] = useState(cachedResult ? 1 : 0);
  const [trigger, setTrigger] = useState<Trigger>(null);
  const [crownOn, setCrownOn] = useState(true);
  const [glassesOn, setGlassesOn] = useState(true);
  const toggleRowBottom = insets.bottom + TAB_BAR_CLEARANCE;
  const buttonRowBottom = toggleRowBottom + 56;

  useEffect(() => {
    if (loaded) return;
    let cancelled = false;
    loadAll((fraction) => { if (!cancelled) setProgress(fraction); }).then((result) => {
      if (!cancelled) { setLoaded(result); setProgress(1); }
    });
    return () => { cancelled = true; };
  }, [loaded]);

  return (
    <View style={styles.wrap}>
      {loaded ? (
        <Canvas
          camera={{ position: [0, 1, 3], fov: 50 }}
          gl={{ antialias: false, powerPreference: 'high-performance' }}
        >
          <ambientLight intensity={1} />
          <directionalLight position={[2, 3, 2]} intensity={1.5} />
          <BixiModel
            scene={loaded.scene}
            clips={loaded.clips}
            trigger={trigger}
            crown={loaded.crown}
            glasses={loaded.glasses}
            crownOn={crownOn}
            glassesOn={glassesOn}
          />
        </Canvas>
      ) : (
        <View style={styles.loadingWrap}>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
          <Text style={styles.loadingText}>Waking up Bixi… {Math.round(progress * 100)}%</Text>
        </View>
      )}

      <View style={[styles.buttonRow, { bottom: buttonRowBottom }]}>
        {ACTION_LABELS.map((def) => (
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

      <View style={[styles.toggleRow, { bottom: toggleRowBottom }]}>
        <Pressable
          style={[styles.toggle, crownOn && styles.toggleOn]}
          disabled={!loaded}
          onPress={() => setCrownOn((v) => !v)}
        >
          <Text style={styles.toggleText}>Crown</Text>
        </Pressable>
        <Pressable
          style={[styles.toggle, glassesOn && styles.toggleOn]}
          disabled={!loaded}
          onPress={() => setGlassesOn((v) => !v)}
        >
          <Text style={styles.toggleText}>Glasses</Text>
        </Pressable>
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
  toggleRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  toggle: {
    backgroundColor: 'rgba(245,239,227,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245,239,227,0.25)',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 999,
  },
  toggleOn: { backgroundColor: '#8f7ae0', borderColor: '#8f7ae0' },
  toggleText: { fontFamily: fonts.sansSemibold, fontSize: 13, color: '#fff' },
});
