/**
 * HomeDoodleOverlay — full-screen SVG doodle layer above the home page.
 *   read-only (mode=false): pointerEvents="none". Paths + stickers render
 *     under touches so Bixi/care controls stay tappable beneath.
 *   drawing   (mode=true) : pointerEvents="auto". Pan draws strokes, pan on
 *     a sticker drags it, pinch resizes the selected sticker.
 *
 * Stroke engine: `perfect-freehand` — velocity-tapered outline polygons
 * rendered as filled Paths. Marker only (crayon removed).
 *
 * Stickers: 63 hand-drawn doodles in `assets/doodles/`, browsed via a
 * scrollable glass sheet. Tap a sticker to drop it at screen centre; drag to
 * position, pinch to resize, tap the ✕ chip to delete.
 */
import { getStroke } from 'perfect-freehand';
import { Image as ExpoImage } from 'expo-image';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { BlurView } from '@/ui/BlurShim';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { G, Path as SvgPath, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts } from '@/theme';
import { useBixi, type HomeDoodleSticker, type HomeDoodleStroke } from '@/game/store';
import { tapHaptic } from '@/lib/haptics';

const CREAM = '#f5efe3';
const DIM = 'rgba(245,239,227,0.7)';
const ACCENT = '#f0895f';

// ── Doodle sticker registry ───────────────────────────────────────────────
// Two categories: "Couples" (illustrated scenes) and "Words" (speech bubbles
// with short messages). Each entry names + points at a PNG. The picker
// shows tabs to switch between the two.
type StickerDef = { id: string; name: string; src: number };
const COUPLE_STICKERS: StickerDef[] = [
  { id: 'c01', name: 'Cozy hug',          src: require('../../assets/doodles/couples/01.png') },
  { id: 'c02', name: 'Cheek kiss',        src: require('../../assets/doodles/couples/02.png') },
  { id: 'c03', name: 'Holding heart',     src: require('../../assets/doodles/couples/03.png') },
  { id: 'c04', name: 'Together',          src: require('../../assets/doodles/couples/04.png') },
  { id: 'c05', name: 'Little kiss',       src: require('../../assets/doodles/couples/05.png') },
  { id: 'c06', name: 'Under the umbrella',src: require('../../assets/doodles/couples/06.png') },
  { id: 'c07', name: 'Coffee together',   src: require('../../assets/doodles/couples/07.png') },
  { id: 'c08', name: 'Cuddling',          src: require('../../assets/doodles/couples/08.png') },
  { id: 'c09', name: 'Giving flowers',    src: require('../../assets/doodles/couples/09.png') },
  { id: 'c10', name: 'Sweet kiss',        src: require('../../assets/doodles/couples/10.png') },
  { id: 'c11', name: 'Movie night',       src: require('../../assets/doodles/couples/11.png') },
  { id: 'c12', name: 'Sunset together',   src: require('../../assets/doodles/couples/12.png') },
  { id: 'c13', name: 'Bear hoodies',      src: require('../../assets/doodles/couples/13.png') },
  { id: 'c14', name: 'Warm hug',          src: require('../../assets/doodles/couples/14.png') },
  { id: 'c15', name: 'Christmas tree',    src: require('../../assets/doodles/couples/15.png') },
  { id: 'c16', name: 'Fairy lights',      src: require('../../assets/doodles/couples/16.png') },
  { id: 'c17', name: 'Stargazing',        src: require('../../assets/doodles/couples/17.png') },
  { id: 'c18', name: 'Heart balloons',    src: require('../../assets/doodles/couples/18.png') },
  { id: 'c19', name: 'With our puppy',    src: require('../../assets/doodles/couples/19.png') },
  { id: 'c20', name: 'Heart hands',       src: require('../../assets/doodles/couples/20.png') },
];
const WORD_STICKERS: StickerDef[] = [
  { id: 'w01', name: 'I love you',                src: require('../../assets/doodles/words/01.png') },
  { id: 'w02', name: 'You mean the world to me',  src: require('../../assets/doodles/words/02.png') },
  { id: 'w03', name: 'Take care',                 src: require('../../assets/doodles/words/03.png') },
  { id: 'w04', name: "You're my favorite",        src: require('../../assets/doodles/words/04.png') },
  { id: 'w05', name: 'You shine',                 src: require('../../assets/doodles/words/05.png') },
  { id: 'w06', name: 'Always with you',           src: require('../../assets/doodles/words/06.png') },
  { id: 'w07', name: 'Good morning',              src: require('../../assets/doodles/words/07.png') },
  { id: 'w08', name: 'Sweet dreams',              src: require('../../assets/doodles/words/08.png') },
  { id: 'w09', name: 'Forever & always',          src: require('../../assets/doodles/words/09.png') },
  { id: 'w10', name: 'Thinking of you',           src: require('../../assets/doodles/words/10.png') },
  { id: 'w11', name: 'Proud of you',              src: require('../../assets/doodles/words/11.png') },
  { id: 'w12', name: 'Miss you',                  src: require('../../assets/doodles/words/12.png') },
  { id: 'w13', name: 'You got this',              src: require('../../assets/doodles/words/13.png') },
  { id: 'w14', name: 'Be happy',                  src: require('../../assets/doodles/words/14.png') },
  { id: 'w15', name: 'My heart is yours',         src: require('../../assets/doodles/words/15.png') },
  { id: 'w16', name: 'Stay positive',             src: require('../../assets/doodles/words/16.png') },
  { id: 'w17', name: 'Have a nice day',           src: require('../../assets/doodles/words/17.png') },
  { id: 'w18', name: 'Thank you',                 src: require('../../assets/doodles/words/18.png') },
  { id: 'w19', name: 'You make me smile',         src: require('../../assets/doodles/words/19.png') },
  { id: 'w20', name: "I'm here for you",          src: require('../../assets/doodles/words/20.png') },
  { id: 'w21', name: 'Love you more',             src: require('../../assets/doodles/words/21.png') },
  { id: 'w22', name: 'Believe in yourself',       src: require('../../assets/doodles/words/22.png') },
  { id: 'w23', name: 'Hugs & kisses',             src: require('../../assets/doodles/words/23.png') },
  { id: 'w24', name: 'Enjoy the little things',   src: require('../../assets/doodles/words/24.png') },
  { id: 'w25', name: "You're amazing",            src: require('../../assets/doodles/words/25.png') },
  { id: 'w26', name: "Let's be happy together",   src: require('../../assets/doodles/words/26.png') },
  { id: 'w27', name: "Can't stop loving you",     src: require('../../assets/doodles/words/27.png') },
  { id: 'w28', name: 'Everything will be okay',   src: require('../../assets/doodles/words/28.png') },
  { id: 'w29', name: "You're so special",         src: require('../../assets/doodles/words/29.png') },
  { id: 'w30', name: 'See you soon',              src: require('../../assets/doodles/words/30.png') },
];
// Union list for id → def lookup at render time (placed stickers reference by id).
const DOODLE_STICKERS: StickerDef[] = [...COUPLE_STICKERS, ...WORD_STICKERS];
const STICKER_BY_ID: Record<string, StickerDef> = Object.fromEntries(DOODLE_STICKERS.map((s) => [s.id, s]));

// Natural render size for a placed sticker at scale=1 (points, not pixels).
const STICKER_BASE = 100;

const BRUSH_COLORS = [
  { key: 'pink',   hex: '#e8a3c4' },
  { key: 'red',    hex: '#ff5c5c' },
  { key: 'orange', hex: '#f0895f' },
  { key: 'yellow', hex: '#f4d35e' },
  { key: 'green',  hex: '#7cff6b' },
  { key: 'blue',   hex: '#5cb8ff' },
  { key: 'purple', hex: '#b48cff' },
  { key: 'white',  hex: '#f0e5c8' },
] as const;
const BRUSH_WIDTHS = [
  { key: 'thin',   w: 6  },
  { key: 'thick',  w: 12 },
] as const;

const STROKE_OPTS: Parameters<typeof getStroke>[1] = {
  size: 8,
  thinning: 0.5,
  smoothing: 0.55,
  streamline: 0.55,
  easing: (t) => t,
  last: true,
};

function pointsToPath(pts: number[][]): string {
  if (!pts.length) return '';
  const d = pts.reduce<(string | number)[]>(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      return acc;
    },
    ['M', pts[0][0], pts[0][1], 'Q'],
  );
  d.push('Z');
  return d.join(' ');
}
function buildPath(pts: { x: number; y: number }[], size: number): string {
  if (pts.length === 0) return '';
  const outline = getStroke(pts.map((p) => [p.x, p.y]), { ...STROKE_OPTS, size }) as number[][];
  return pointsToPath(outline);
}

/** Legacy stroked-line renderer for old paths (`filled` unset) that were
 *  written before perfect-freehand landed. */
function renderStoredStroke(p: HomeDoodleStroke, keyPrefix: string) {
  if (!p.filled) {
    return (
      <SvgPath
        key={keyPrefix}
        d={p.d} stroke={p.color}
        strokeWidth={p.width}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    );
  }
  return <SvgPath key={keyPrefix} d={p.d} fill={p.color} />;
}

function renderLiveStroke(pts: { x: number; y: number }[], color: string, size: number, keyPrefix: string) {
  const d = buildPath(pts, size);
  if (!d) return null;
  return <SvgPath key={keyPrefix} d={d} fill={color} />;
}

function hitSticker(s: HomeDoodleSticker, px: number, py: number): boolean {
  const half = (STICKER_BASE * s.scale) / 2 + 8;
  return Math.abs(px - s.x) <= half && Math.abs(py - s.y) <= half;
}

interface Props {
  mode: boolean;
  onExit: () => void;
}

export function HomeDoodleOverlay({ mode, onExit }: Props) {
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const homeDoodle = useBixi((s) => s.homeDoodle);
  const setHomeDoodle = useBixi((s) => s.setHomeDoodle);

  const [color, setColor] = useState<string>(BRUSH_COLORS[0].hex);
  const [widthIdx, setWidthIdx] = useState<number>(0);
  const size = BRUSH_WIDTHS[widthIdx].w;

  const [active, setActive] = useState<{ pts: { x: number; y: number }[]; color: string; size: number } | null>(null);
  const activeRef = useRef<{ pts: { x: number; y: number }[]; color: string; size: number } | null>(null);

  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);
  // Ref-mirror so the pan gesture can read the latest selection without listing
  // selectedStickerId as a useMemo dep. Depending on it made the pan gesture
  // object recreate on select → GestureDetector swap mid-touch → the in-flight
  // gesture (that just SET the selection) was cancelled → no drag on first tap.
  const selectedStickerIdRef = useRef<string | null>(null);
  const selectStickerId = useCallback((id: string | null) => {
    selectedStickerIdRef.current = id;
    setSelectedStickerId(id);
  }, []);
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<'couples' | 'words'>('couples');
  const tabList = pickerTab === 'couples' ? COUPLE_STICKERS : WORD_STICKERS;
  const [dragXform, setDragXform] = useState<{ id: string; x?: number; y?: number; scale?: number } | null>(null);

  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  // Latch that flips true the moment pinch onBegin fires and false once the
  // pinch fully settles. Pan reads this to skip drag updates and, crucially,
  // to skip the dragXform wipe in pan.onEnd — that wipe (running while pinch
  // was still live) was the source of the "snap back" glitch.
  const pinchActiveRef = useRef<boolean>(false);
  const pinchStartRef = useRef<{ id: string; startScale: number; baseX: number; baseY: number } | null>(null);
  const dragXformRef = useRef<{ id: string; x?: number; y?: number; scale?: number } | null>(null);
  // Direct state update: on Android the RAF+runOnJS+GestureHandler combo
  // dropped frames or coalesced updates so the sticker never actually moved
  // visually even though gesture events fired. Direct setState works reliably
  // cross-platform for this rate of updates (60fps max via gesture cadence).
  const rafRef = useRef<number | null>(null);
  const scheduleDragRender = useCallback((next: { id: string; x?: number; y?: number; scale?: number }) => {
    dragXformRef.current = next;
    setDragXform(next);
  }, []);

  const clampX = useCallback((x: number) => Math.max(0, Math.min(W, x)), [W]);
  const clampY = useCallback((y: number) => Math.max(0, Math.min(H, y)), [H]);

  const stickers = useMemo(() => homeDoodle?.stickers ?? [], [homeDoodle]);
  const paths = useMemo(() => homeDoodle?.paths ?? [], [homeDoodle]);

  const updateSticker = useCallback((id: string, patch: Partial<HomeDoodleSticker>) => {
    const cur = useBixi.getState().homeDoodle;
    const next = (cur?.stickers ?? []).map((s) => s.id === id ? { ...s, ...patch } : s);
    setHomeDoodle({ paths: cur?.paths ?? [], stickers: next });
  }, [setHomeDoodle]);

  const removeSticker = useCallback((id: string) => {
    const cur = useBixi.getState().homeDoodle;
    const next = (cur?.stickers ?? []).filter((s) => s.id !== id);
    setHomeDoodle({ paths: cur?.paths ?? [], stickers: next });
    selectStickerId(null);
  }, [setHomeDoodle]);

  const addSticker = useCallback((stickerId: string) => {
    tapHaptic();
    const cur = useBixi.getState().homeDoodle;
    const uid = `s${Date.now().toString(36)}${Math.floor((cur?.stickers?.length ?? 0) + 1)}`;
    const s: HomeDoodleSticker = { id: uid, stickerId, x: W / 2, y: H / 2, scale: 1 };
    setHomeDoodle({ paths: cur?.paths ?? [], stickers: [...(cur?.stickers ?? []), s] });
    selectStickerId(uid);
    setStickerPickerOpen(false);
  }, [W, H, setHomeDoodle]);

  // Undo the most recent drawn stroke. Scoped to strokes only (stickers are
  // added deliberately from the picker; deleting one is a separate action).
  const undoLastStroke = useCallback(() => {
    tapHaptic();
    const cur = useBixi.getState().homeDoodle;
    const paths = cur?.paths ?? [];
    if (paths.length === 0) return;
    setHomeDoodle({ paths: paths.slice(0, -1), stickers: cur?.stickers ?? [] });
  }, [setHomeDoodle]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(0)
        .maxPointers(1)
        .runOnJS(true)
        .onBegin((e) => {
          if (!mode) return;
          // Pinch is running — don't start a drag/stroke, the second finger is
          // about to arrive (or is arriving now). Prevents the pan.onEnd wipe
          // that was snapping the sticker back to its pre-pinch scale.
          if (pinchActiveRef.current) return;

          // 1) Continue dragging the selected sticker if the touch is on it.
          // Read from ref (not state) so this gesture object doesn't depend on
          // selectedStickerId — see selectedStickerIdRef declaration for why.
          const currentSelId = selectedStickerIdRef.current;
          const sel = currentSelId ? useBixi.getState().homeDoodle?.stickers?.find((s) => s.id === currentSelId) : null;
          if (sel && hitSticker(sel, e.x, e.y)) {
            dragRef.current = { id: sel.id, dx: e.x - sel.x, dy: e.y - sel.y };
            return;
          }
          // 2) Select any sticker under the finger (top-most wins).
          const list = useBixi.getState().homeDoodle?.stickers ?? [];
          for (let i = list.length - 1; i >= 0; i--) {
            if (hitSticker(list[i], e.x, e.y)) {
              selectStickerId(list[i].id);
              dragRef.current = { id: list[i].id, dx: e.x - list[i].x, dy: e.y - list[i].y };
              return;
            }
          }
          // 3) Empty canvas → deselect + start a stroke.
          selectStickerId(null);
          const stroke = { pts: [{ x: clampX(e.x), y: clampY(e.y) }], color, size };
          activeRef.current = stroke;
          setActive(stroke);
        })
        .onUpdate((e) => {
          // Pinch active → don't touch drag state (would fight the pinch and
          // reintroduce the snap-back).
          if (pinchActiveRef.current) return;

          const drag = dragRef.current;
          if (drag) {
            const nx = clampX(e.x - drag.dx);
            const ny = clampY(e.y - drag.dy);
            scheduleDragRender({ id: drag.id, x: nx, y: ny, scale: dragXformRef.current?.scale });
            return;
          }
          const cur = activeRef.current;
          if (!cur) return;
          cur.pts.push({ x: clampX(e.x), y: clampY(e.y) });
          setActive({ pts: cur.pts, color: cur.color, size: cur.size });
        })
        .onEnd(() => {
          // If pinch is still live, hand off cleanly: null local pan refs but
          // DO NOT wipe dragXform (pinch owns it until its own onEnd fires).
          if (pinchActiveRef.current) {
            dragRef.current = null;
            activeRef.current = null;
            return;
          }

          if (dragRef.current) {
            const d = dragRef.current;
            const t = dragXformRef.current;
            if (t && t.id === d.id && (t.x != null || t.y != null)) {
              const patch: Partial<HomeDoodleSticker> = {};
              if (t.x != null) patch.x = t.x;
              if (t.y != null) patch.y = t.y;
              updateSticker(d.id, patch);
            }
            dragRef.current = null;
            dragXformRef.current = null;
            if (rafRef.current != null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
            setDragXform(null);
            return;
          }
          const cur = activeRef.current;
          if (!cur) return;
          activeRef.current = null;
          if (cur.pts.length === 0) { setActive(null); return; }
          const pts = cur.pts.length === 1 ? [...cur.pts, { x: cur.pts[0].x + 0.5, y: cur.pts[0].y + 0.5 }] : cur.pts;
          const d = buildPath(pts, cur.size);
          if (!d) { setActive(null); return; }
          const prevState = useBixi.getState().homeDoodle;
          const nextPaths: HomeDoodleStroke[] = [
            ...(prevState?.paths ?? []),
            { d, color: cur.color, width: cur.size, filled: true, pts },
          ];
          setHomeDoodle({ paths: nextPaths, stickers: prevState?.stickers ?? [] });
          setActive(null);
        })
        .onFinalize(() => {
          activeRef.current = null;
          // Same reasoning as onEnd — during a live pinch, don't touch dragRef
          // here either (onEnd already handled it if applicable).
          if (!pinchActiveRef.current) dragRef.current = null;
        }),
    [color, size, mode, clampX, clampY, setHomeDoodle, updateSticker, scheduleDragRender]
  );

  const pinch = useMemo(
    () =>
      Gesture.Pinch()
        .runOnJS(true)
        .onBegin(() => {
          const currentSelId = selectedStickerIdRef.current;
          if (!mode || !currentSelId) return;
          const sel = useBixi.getState().homeDoodle?.stickers?.find((s) => s.id === currentSelId);
          if (!sel) return;
          // Cancel any in-flight drag/stroke — pinch owns the sticker now.
          activeRef.current = null;
          setActive(null);
          dragRef.current = null;
          pinchActiveRef.current = true;
          // Snapshot base scale + current on-screen position so onEnd can
          // persist scale (and optional position from a prior drag) atomically.
          const t = dragXformRef.current && dragXformRef.current.id === sel.id ? dragXformRef.current : null;
          pinchStartRef.current = {
            id: sel.id,
            startScale: sel.scale,
            baseX: t?.x ?? sel.x,
            baseY: t?.y ?? sel.y,
          };
        })
        .onUpdate((e) => {
          const p = pinchStartRef.current;
          if (!p) return;
          const nextScale = Math.max(0.35, Math.min(4, p.startScale * e.scale));
          scheduleDragRender({
            id: p.id,
            x: p.baseX,
            y: p.baseY,
            scale: nextScale,
          });
        })
        .onEnd(() => {
          const p = pinchStartRef.current;
          const t = dragXformRef.current;
          if (p && t && t.id === p.id) {
            const patch: Partial<HomeDoodleSticker> = {};
            if (t.scale != null) patch.scale = t.scale;
            // Keep the pre-pinch position; only apply if pan had moved it.
            if (t.x != null && t.x !== p.baseX) patch.x = t.x;
            if (t.y != null && t.y !== p.baseY) patch.y = t.y;
            // Always persist the base position so the sticker doesn't jump
            // back to a stale stored value on the next render.
            if (patch.x == null) patch.x = p.baseX;
            if (patch.y == null) patch.y = p.baseY;
            if (Object.keys(patch).length > 0) updateSticker(p.id, patch);
          }
          pinchStartRef.current = null;
          pinchActiveRef.current = false;
          // Pan may still be finishing the second finger's lift; only clear
          // dragXform if pan has already released its ref.
          if (!dragRef.current) {
            dragXformRef.current = null;
            if (rafRef.current != null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
            setDragXform(null);
          }
        })
        .onFinalize(() => {
          pinchStartRef.current = null;
          pinchActiveRef.current = false;
        }),
    [mode, updateSticker, scheduleDragRender]
  );

  const composed = useMemo(() => Gesture.Simultaneous(pan, pinch), [pan, pinch]);

  const clearAll = useCallback(() => {
    tapHaptic();
    setHomeDoodle(null);
    setActive(null);
    activeRef.current = null;
    selectStickerId(null);
  }, [setHomeDoodle]);

  const exit = useCallback(() => {
    tapHaptic();
    onExit();
  }, [onExit]);

  const applyXform = (s: HomeDoodleSticker): HomeDoodleSticker => {
    if (!dragXform || dragXform.id !== s.id) return s;
    return { ...s, x: dragXform.x ?? s.x, y: dragXform.y ?? s.y, scale: dragXform.scale ?? s.scale };
  };

  const renderStickerImg = (s: HomeDoodleSticker, selected: boolean, keyPrefix: string) => {
    const def = s.stickerId ? STICKER_BY_ID[s.stickerId] : null;
    if (!def) return null;
    const w = STICKER_BASE * s.scale;
    return (
      <View
        key={keyPrefix}
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: s.x - w / 2,
          top: s.y - w / 2,
          width: w,
          height: w,
        }}
      >
        {selected && (
          <View pointerEvents="none" style={styles.stickerSelectionHalo} />
        )}
        <ExpoImage source={def.src} style={StyleSheet.absoluteFillObject} contentFit="contain" />
      </View>
    );
  };

  // Read-only mode: touches pass through, no sticker halo, no controls.
  if (!mode) {
    if (paths.length === 0 && stickers.length === 0) return null;
    return (
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          {paths.map((p, i) => renderStoredStroke(p, `ro${i}`))}
        </Svg>
        {stickers.map((s) => renderStickerImg(s, false, `rst${s.id}`))}
      </View>
    );
  }

  const selectedRaw = selectedStickerId ? stickers.find((s) => s.id === selectedStickerId) ?? null : null;
  const selected = selectedRaw ? applyXform(selectedRaw) : null;

  return (
    <View style={StyleSheet.absoluteFillObject} pointerEvents="auto">
      <GestureDetector gesture={composed}>
        <View style={StyleSheet.absoluteFillObject} collapsable={false}>
          <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
            <Rect x={0} y={0} width={W} height={H} fill="rgba(0,0,0,0.001)" />
            {paths.map((p, i) => renderStoredStroke(p, `s${i}`))}
            {active
              ? renderLiveStroke(active.pts, active.color, active.size, 'active')
              : null}
          </Svg>
          {stickers.map((s) => {
            const eff = applyXform(s);
            return renderStickerImg(eff, s.id === selectedStickerId, `st${s.id}`);
          })}
        </View>
      </GestureDetector>

      {/* Sticker-selected floating controls: delete + hint. Follows the live
          drag position so the bar tracks the finger 1:1. */}
      {selected && (() => {
        const t = dragXform && dragXform.id === selected.id ? dragXform : null;
        const sx = t?.x ?? selected.x;
        const sy = t?.y ?? selected.y;
        const sc = t?.scale ?? selected.scale;
        return (
          <View
            pointerEvents="box-none"
            style={[
              styles.selectionBar,
              { top: Math.max(48, sy - (STICKER_BASE * sc) / 2 - 46), left: Math.max(12, Math.min(W - 200, sx - 100)) },
            ]}
          >
            <View style={styles.selectionHint}>
              <Text style={styles.selectionHintTxt}>Pinch to resize · drag to move</Text>
            </View>
            <Pressable onPress={() => { tapHaptic(); if (selectedStickerId) removeSticker(selectedStickerId); }} hitSlop={8} style={styles.selectionDel}>
              <Text style={styles.selectionDelTxt}>✕</Text>
            </Pressable>
          </View>
        );
      })()}

      {/* Bottom bar: colour swatches + width picker + stickers button. */}
      <View style={[styles.bottomBar, { bottom: 115 }]} pointerEvents="box-none">
        <View style={styles.toolPill}>
          {BRUSH_COLORS.map((c) => {
            const on = c.hex === color;
            return (
              <Pressable
                key={c.key}
                onPress={() => setColor(c.hex)}
                hitSlop={6}
                style={[styles.swatch, { backgroundColor: c.hex }, on && styles.swatchOn]}
              >
                {on && <View style={styles.swatchDot} />}
              </Pressable>
            );
          })}
          <View style={styles.divider} />
          {BRUSH_WIDTHS.map((b, i) => {
            const on = i === widthIdx;
            const dotSize = Math.min(b.w, 16);
            return (
              <Pressable
                key={b.key}
                onPress={() => setWidthIdx(i)}
                hitSlop={6}
                style={[styles.widthPill, on && styles.widthPillOn]}
              >
                <View
                  style={{
                    width: dotSize,
                    height: dotSize,
                    borderRadius: dotSize / 2,
                    backgroundColor: on ? CREAM : DIM,
                  }}
                />
              </Pressable>
            );
          })}
          <View style={styles.divider} />
          <Pressable
            onPress={undoLastStroke}
            hitSlop={8}
            disabled={paths.length === 0}
            style={[styles.undoBtn, paths.length === 0 && styles.undoBtnDisabled]}
          >
            <Text style={[styles.undoBtnTxt, paths.length === 0 && styles.undoBtnTxtDisabled]}>↶</Text>
          </Pressable>
          <Pressable
            onPress={() => { tapHaptic(); setStickerPickerOpen(true); }}
            hitSlop={8}
            style={styles.stickerBtn}
          >
            <Text style={styles.stickerBtnEmoji}>✿</Text>
          </Pressable>
        </View>
      </View>

      {/* Glass sticker picker sheet — full-screen dark blur backdrop with a
          scrollable grid of 63 named doodles. Tap one to drop it on canvas. */}
      <Modal
        visible={stickerPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setStickerPickerOpen(false)}
        statusBarTranslucent
      >
        <Pressable style={styles.pickerBackdrop} onPress={() => setStickerPickerOpen(false)}>
          <Pressable style={[styles.pickerSheetWrap, { paddingBottom: insets.bottom + 24 }]} onPress={() => {}}>
            <BlurView tint="dark" style={styles.pickerBlur}>
              <View style={styles.pickerHeader}>
                <View style={styles.pickerHandle} />
                <Text style={styles.pickerTitle}>Stickers</Text>
                <Text style={styles.pickerSub}>Tap one to drop it on your doodle</Text>
              </View>

              {/* Category tabs — Couples (illustrated scenes) or Words (messages). */}
              <View style={styles.tabRow}>
                <Pressable
                  onPress={() => { tapHaptic(); setPickerTab('couples'); }}
                  style={[styles.tabBtn, pickerTab === 'couples' && styles.tabBtnOn]}
                >
                  <Text style={[styles.tabTxt, pickerTab === 'couples' && styles.tabTxtOn]}>Couples</Text>
                </Pressable>
                <Pressable
                  onPress={() => { tapHaptic(); setPickerTab('words'); }}
                  style={[styles.tabBtn, pickerTab === 'words' && styles.tabBtnOn]}
                >
                  <Text style={[styles.tabTxt, pickerTab === 'words' && styles.tabTxtOn]}>Words</Text>
                </Pressable>
              </View>

              <ScrollView
                style={{ maxHeight: 420 }}
                contentContainerStyle={styles.pickerGrid}
                showsVerticalScrollIndicator={false}
              >
                {tabList.map((sd) => (
                  <Pressable
                    key={sd.id}
                    onPress={() => addSticker(sd.id)}
                    style={({ pressed }) => [styles.pickerCell, pressed && { opacity: 0.65 }]}
                  >
                    <View style={styles.pickerImgWrap}>
                      <ExpoImage source={sd.src} style={styles.pickerImg} contentFit="contain" />
                    </View>
                    <Text style={styles.pickerCellTxt} numberOfLines={2}>{sd.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              <Pressable style={styles.pickerCloseBtn} onPress={() => setStickerPickerOpen(false)}>
                <Text style={styles.pickerCloseTxt}>Done</Text>
              </Pressable>
            </BlurView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* references so lint doesn't fire on unused declarations kept for API parity */}
      {(() => { void clearAll; void exit; void G; return null; })()}
    </View>
  );
}

const styles = StyleSheet.create({
  // Bottom-anchored toolbar. Constrained maxWidth so the pill doesn't stretch
  // to the screen edges on wider phones; centered via alignItems on parent.
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 24,
    gap: 10,
  },
  toolPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    maxWidth: '100%',
    backgroundColor: 'rgba(20,14,8,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(245,239,227,0.18)',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  swatch: {
    width: 18, height: 18, borderRadius: 9,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'transparent',
  },
  swatchOn: { borderColor: CREAM, transform: [{ scale: 1.18 }] },
  swatchDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(20,12,6,0.55)' },
  divider: { width: 1, height: 18, backgroundColor: 'rgba(245,239,227,0.18)', marginHorizontal: 3 },
  widthPill: {
    width: 26, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  widthPillOn: { backgroundColor: 'rgba(245,239,227,0.14)' },

  stickerBtn: {
    width: 28, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(199,139,255,0.24)',
    borderWidth: 1, borderColor: 'rgba(199,139,255,0.6)',
  },
  stickerBtnEmoji: {
    fontFamily: fonts.fredokaSemibold, fontSize: 13, color: '#e4d4ff',
    marginTop: -1,
  },

  undoBtn: {
    width: 28, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(245,239,227,0.06)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.22)',
  },
  undoBtnDisabled: {
    opacity: 0.35,
  },
  undoBtnTxt: {
    fontFamily: fonts.fredokaSemibold, fontSize: 15, color: CREAM,
    marginTop: -2,
  },
  undoBtnTxtDisabled: {
    color: DIM,
  },

  // Selection halo around a placed sticker (dashed accent ring).
  stickerSelectionHalo: {
    position: 'absolute',
    top: -6, left: -6, right: -6, bottom: -6,
    borderRadius: 14,
    borderWidth: 2, borderColor: ACCENT, borderStyle: 'dashed',
    opacity: 0.85,
  },

  selectionBar: {
    position: 'absolute',
    width: 200,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  selectionHint: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(20,14,8,0.82)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.18)',
    alignItems: 'center',
  },
  selectionHintTxt: {
    fontFamily: fonts.fredoka, fontSize: 10.5, color: CREAM, letterSpacing: 0.2,
  },
  selectionDel: {
    width: 28, height: 28, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#b23b2a',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.22)',
  },
  selectionDelTxt: {
    fontFamily: fonts.fredokaSemibold, fontSize: 13, color: CREAM,
  },

  // Sticker picker glass sheet.
  pickerBackdrop: {
    flex: 1, backgroundColor: 'rgba(6,3,1,0.75)',
    justifyContent: 'flex-end',
  },
  pickerSheetWrap: {
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    overflow: 'hidden',
    borderTopWidth: 1, borderLeftWidth: 1, borderRightWidth: 1,
    borderColor: 'rgba(245,239,227,0.14)',
    shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 20, shadowOffset: { width: 0, height: -6 },
  },
  pickerBlur: {
    backgroundColor: 'rgba(20,14,8,0.78)',
    paddingTop: 12, paddingBottom: 16, paddingHorizontal: 16,
  },
  pickerHeader: {
    alignItems: 'center', marginBottom: 16,
  },
  pickerHandle: {
    width: 44, height: 4, borderRadius: 2,
    backgroundColor: 'rgba(245,239,227,0.35)',
    marginBottom: 12,
  },
  pickerTitle: {
    fontFamily: fonts.fredokaSemibold, fontSize: 20, color: CREAM,
  },
  pickerSub: {
    fontFamily: fonts.fredoka, fontSize: 12.5, color: 'rgba(245,239,227,0.62)',
    marginTop: 4,
  },
  pickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingBottom: 12,
    justifyContent: 'center',
  },
  pickerCell: {
    width: 82,
    alignItems: 'center',
    marginBottom: 6,
  },
  pickerImgWrap: {
    width: 74, height: 74, borderRadius: 16,
    backgroundColor: 'rgba(245,239,227,0.08)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)',
    alignItems: 'center', justifyContent: 'center',
    padding: 6,
  },
  pickerImg: { width: '100%', height: '100%' },
  pickerCellTxt: {
    fontFamily: fonts.fredoka, fontSize: 11, color: CREAM,
    marginTop: 6, textAlign: 'center',
  },
  pickerCloseBtn: {
    marginTop: 8,
    alignSelf: 'center',
    paddingHorizontal: 28, paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: '#c78bff',
  },
  pickerCloseTxt: {
    fontFamily: fonts.fredokaSemibold, fontSize: 14, color: '#241811',
  },

  // Category tabs at the top of the picker sheet.
  tabRow: {
    flexDirection: 'row',
    alignSelf: 'center',
    gap: 8,
    marginBottom: 14,
    backgroundColor: 'rgba(245,239,227,0.06)',
    padding: 4, borderRadius: 999,
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)',
  },
  tabBtn: {
    paddingHorizontal: 20, paddingVertical: 8,
    borderRadius: 999,
  },
  tabBtnOn: {
    backgroundColor: 'rgba(199,139,255,0.28)',
    borderWidth: 1, borderColor: 'rgba(199,139,255,0.55)',
  },
  tabTxt: {
    fontFamily: fonts.fredokaSemibold, fontSize: 13.5,
    color: 'rgba(245,239,227,0.62)',
  },
  tabTxtOn: { color: '#e4d4ff' },
});
