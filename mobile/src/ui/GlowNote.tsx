/**
 * GlowNote - a small glowing sticky note on Home. It shows the note your partner
 * left for you (if any, within the last 24h) and taps open a tiny composer to
 * write one back. One note per keeper every 2 hours (server-enforced), capped to
 * a short length, and it disappears 24 hours after it was written.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Animated, KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';

import { fonts } from '@/theme';
import { useBixi } from '@/game/store';
import { addNote, fetchNotes, reportNoteRpc, subscribeToNotes, type Note } from '@/lib/api';
import { track } from '@/lib/analytics';
import { DEV_TOOLS } from '@/lib/config';
import { NoteSentHintCard } from './NoteSentHint';

const CREAM = '#f5efe3';
const DIM = 'rgba(245,239,227,0.55)';
const LINE = 'rgba(245,239,227,0.14)';
const ACCENT = '#f0895f';

// Note paper colours. `paper` is the sticky background; `from`/`body` are the
// darker inks that read on that paper; `glow` is the breathing outline on Home.
// The stored note.color is the paper hex.
const NOTE_COLORS = [
  { key: 'green', paper: '#c9e8a3', from: '#4d7a2b', body: '#2f4a1c', glow: '#a8ec8e' },
  { key: 'purple', paper: '#d9c7f0', from: '#6a3fa0', body: '#3d2366', glow: '#cbb0f7' },
  { key: 'deeppurple', paper: '#b499e6', from: '#43217e', body: '#2a1456', glow: '#a877f5' },
  { key: 'pink', paper: '#f5c6d6', from: '#b0416a', body: '#6e2740', glow: '#f7b3cd' },
  { key: 'blue', paper: '#bcdcf2', from: '#35688f', body: '#1f3f5c', glow: '#a9d6f7' },
  { key: 'amber', paper: '#f5d8a8', from: '#a56a1e', body: '#6b4310', glow: '#f6d79a' },
];
const DEFAULT_NOTE_COLOR = NOTE_COLORS[0];
const paletteFor = (color: string | null) =>
  NOTE_COLORS.find((c) => c.paper.toLowerCase() === (color ?? '').toLowerCase()) ?? DEFAULT_NOTE_COLOR;

const NOTE_TTL_MS = 24 * 60 * 60 * 1000; // a note stays for 24h (or until a newer one replaces it)
// one note per keeper every 2h in production; ~5s on dev/preview builds so the
// colour feature is testable without waiting (DEV_TOOLS is false in production)
const NOTE_COOLDOWN_MS = DEV_TOOLS ? 5 * 1000 : 2 * 60 * 60 * 1000;
const MAX_LEN = 500;

function countdown(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}
function ago(iso: string, now: number): string {
  const m = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

export function GlowNote({
  pairId, selfId, partnerName = 'your person', open, onOpen, onClose,
}: {
  pairId: string | null; selfId: string; partnerName?: string;
  open: boolean; onOpen: () => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const notesReadAt = useBixi((st) => st.notesReadAt);
  const [notes, setNotes] = useState<Note[]>([]);
  const [text, setText] = useState('');
  const [color, setColor] = useState(DEFAULT_NOTE_COLOR.paper);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [sendErr, setSendErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // When true, the composer swaps its body for the inline "note sent" hint.
  // Inline (not a separate Modal) to avoid the iOS Modal-stacking bug that
  // left the note card uninteractable after the second Modal dismissed.
  const [showHint, setShowHint] = useState(false);
  const hintDismissed = useBixi((s) => s.noteSentHintDismissed);
  const [showAll, setShowAll] = useState(false); // "view all" - notes from the last 7 days
  const [reported, setReported] = useState<Set<string>>(new Set());
  // the "Sent" auto-close timer - tracked so reopening/unmounting cancels it
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  useEffect(() => {
    if (!pairId) { setNotes([]); return; }
    let alive = true;
    const load = () => { fetchNotes(pairId).then((n) => { if (alive) setNotes(n); }).catch(() => {}); };
    load();
    const ch = subscribeToNotes(pairId, load);
    return () => { alive = false; void ch.unsubscribe(); };
  }, [pairId]);

  // live ticking so the TTL / cooldown countdowns stay honest
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // the partner's still-alive note (within the last 24h), unless it's been
  // reported. You never see your OWN note on your home - only your partner's,
  // in whatever colour they chose. You get a "sent" confirmation instead.
  const partnerNote = useMemo(
    () => notes.find((n) => n.author_id !== selfId && !reported.has(n.id) && now - new Date(n.created_at).getTime() < NOTE_TTL_MS) ?? null,
    [notes, selfId, now, reported]
  );

  // Report an objectionable note (Apple UGC 1.2). Server-side (migration 0049):
  // records the report, auto-hides the note for BOTH keepers, and lands in the
  // admin REPORTS tab for review. Local `reported` set is a belt-and-suspenders
  // hide-on-tap in case the realtime refetch races the modal close.
  const reportNote = (note: Note) => {
    Alert.alert(
      'Report this note?',
      'It will be hidden immediately for both of you and sent to the Bixi team for review. You can also mute or leave your co-parent in the You tab.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Report',
          style: 'destructive',
          onPress: async () => {
            track('note_reported', { note_id: note.id });
            setReported((s) => new Set(s).add(note.id));
            onClose();
            try {
              await reportNoteRpc(note.id, null);
            } catch (e) {
              // surface the failure so the user knows the flag didn't land;
              // the local hide still holds so they don't see it in the meantime.
              const msg = (e as { message?: string })?.message ?? '';
              if (!/cannot_report_own_note|not_authenticated/i.test(msg)) {
                Alert.alert('Couldn’t send report', 'Please check your connection and try again.');
              }
            }
          },
        },
      ]
    );
  };
  const unread = !!partnerNote && new Date(partnerNote.created_at).getTime() > (notesReadAt ?? 0);

  // every note (yours + your partner's) from the last 7 days, newest first
  const recentNotes = useMemo(
    () => notes.filter((n) => now - new Date(n.created_at).getTime() < 7 * 24 * 60 * 60 * 1000),
    [notes, now]
  );

  // my last note → 2h send cooldown
  const myLastAt = useMemo(
    () => notes.reduce((mx, n) => (n.author_id === selfId ? Math.max(mx, new Date(n.created_at).getTime()) : mx), 0),
    [notes, selfId]
  );
  const unlockAt = myLastAt ? myLastAt + NOTE_COOLDOWN_MS : 0;
  const locked = now < unlockAt;
  const remaining = Math.max(0, unlockAt - now);

  // a soft, always-on breathing outline - brighter when a note is waiting
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1500, useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: 1500, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [glow]);
  const glowOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: unread ? [0.4, 0.85] : [0.15, 0.45] });
  // the outline glow matches the colour of the note currently on the sticky
  const glowColor = partnerNote ? paletteFor(partnerNote.color).glow : DEFAULT_NOTE_COLOR.glow;

  const openIt = () => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    setSent(false); setShowHint(false); setSendErr(null); setShowAll(false);
    useBixi.getState().markNotesRead(); onOpen();
  };

  const send = async () => {
    const body = text.trim();
    if (!body || busy || !pairId || locked) return;
    setBusy(true); setSendErr(null);
    try {
      await addNote(pairId, body, color);
      track('note_sent', { color });
      setText('');
      const n = await fetchNotes(pairId);
      setNotes(n);
      // You don't see your own note on Home, so confirm it landed. Two paths:
      //  1. Hint dismissed forever → brief "Sent" inline text then auto-close.
      //  2. First few sends → swap the composer body for the hint card, user
      //     taps "Got it" to close (no Modal stacking, iOS keeps behaving).
      setSent(true);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      if (hintDismissed) {
        closeTimer.current = setTimeout(() => { setSent(false); onClose(); }, 1500);
      } else {
        setShowHint(true);
      }
    } catch (e) {
      const m = (e as { message?: string })?.message ?? '';
      setSendErr(m.includes('note_cooldown')
        ? 'One note every 2 hours, hang tight.'
        : 'Couldn’t send that. Check your connection.');
    }
    setBusy(false);
  };

  if (!pairId) return null;

  return (
    <>
      {/* the note card under the icon row - dark rounded card with a glowing
          border (in the note's colour), a heading, the body, and Edit. */}
      <Pressable onPress={openIt} style={styles.noteWrap} hitSlop={8}>
        <Animated.View style={[styles.noteGlow, { opacity: glowOpacity, borderColor: glowColor, shadowColor: glowColor }]} pointerEvents="none" />
        <View style={[styles.sticky, { borderColor: glowColor }]}>
          <Text style={styles.noteHead} numberOfLines={1}>Note to {partnerName}</Text>
          {partnerNote ? (
            <Text style={styles.noteBody} numberOfLines={2}>{partnerNote.body}</Text>
          ) : (
            <Text style={styles.notePlaceholder} numberOfLines={2}>Tap to leave a note…</Text>
          )}
        </View>
      </Pressable>

      {/* the composer */}
      <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={0}>
          <Pressable style={styles.scrim} onPress={onClose}>
            <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]} onPress={() => {}}>
              <View style={styles.grip} />

              {showHint ? (
                // Inline "note sent" confirmation - replaces the composer body
                // so we never stack Modals (see the touch-stuck iOS bug).
                <NoteSentHintCard
                  partnerName={partnerName}
                  onClose={() => {
                    // IMPORTANT: close the Modal FIRST, then reset showHint/sent
                    // AFTER the slide-out animation. Resetting them synchronously
                    // swaps the modal body back to the composer form mid-animation,
                    // which reads as a "flash of previous screen".
                    onClose();
                    setTimeout(() => { setShowHint(false); setSent(false); }, 320);
                  }}
                />
              ) : (
              <>
              <View style={styles.headerRow}>
                <Text style={styles.title}>{showAll ? 'Recent notes' : `A note for ${partnerName}`}</Text>
                <Pressable onPress={() => setShowAll((v) => !v)} hitSlop={8}>
                  <Text style={styles.viewAll}>{showAll ? '‹ Back' : 'View all'}</Text>
                </Pressable>
              </View>

              {showAll ? (
                <ScrollView style={styles.allList} contentContainerStyle={{ paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
                  {recentNotes.length === 0 ? (
                    <Text style={styles.allEmpty}>No notes in the last 7 days.</Text>
                  ) : recentNotes.map((n) => {
                    const pal = paletteFor(n.color);
                    const mine = n.author_id === selfId;
                    return (
                      <View key={n.id} style={[styles.allCard, { backgroundColor: pal.paper }]}>
                        <Text style={[styles.allFrom, { color: pal.from }]}>{mine ? 'You' : partnerName} · {ago(n.created_at, now)}</Text>
                        <Text style={[styles.allBody, { color: pal.body }]}>{n.body}</Text>
                      </View>
                    );
                  })}
                </ScrollView>
              ) : (
              <>
              <Text style={styles.seenHint}>Only {partnerName} sees this, it shows up on their home.</Text>

              {partnerNote && (
                <View style={[styles.readCard, { backgroundColor: paletteFor(partnerNote.color).paper }]}>
                  <Text style={[styles.readFrom, { color: paletteFor(partnerNote.color).from }]}>{partnerName} · {ago(partnerNote.created_at, now)}</Text>
                  <Text style={[styles.readBody, { color: paletteFor(partnerNote.color).body }]}>{partnerNote.body}</Text>
                  <Pressable onPress={() => reportNote(partnerNote)} hitSlop={8} style={styles.report}>
                    <Text style={[styles.reportTxt, { color: paletteFor(partnerNote.color).from }]}>Report</Text>
                  </Pressable>
                </View>
              )}

              <View style={styles.swatchRow}>
                {NOTE_COLORS.map((c) => {
                  const on = c.paper === color;
                  return (
                    <Pressable
                      key={c.key}
                      onPress={() => setColor(c.paper)}
                      hitSlop={8}
                      style={[styles.swatch, { backgroundColor: c.paper }, on && styles.swatchOn]}
                    >
                      {on && <View style={styles.swatchDot} />}
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.inputWrap}>
                <TextInput
                  value={text}
                  onChangeText={(t) => { setSendErr(null); setText(t.slice(0, MAX_LEN)); }}
                  editable={!locked}
                  placeholder={locked ? `Come back in ${countdown(remaining)}…` : `Something sweet, short and sweet…`}
                  placeholderTextColor="rgba(245,239,227,0.38)"
                  style={[styles.input, { borderColor: color }, locked && { opacity: 0.5 }]}
                  multiline
                  maxLength={MAX_LEN}
                />
                <Text style={styles.counter}>{text.length}/{MAX_LEN}</Text>
              </View>

              {sent ? (
                <Text style={[styles.rules, { color: '#7fc07a' }]}>Sent 💌 {partnerName} will see it on their home</Text>
              ) : sendErr ? (
                <Text style={styles.err}>{sendErr}</Text>
              ) : (
                <Text style={styles.rules}>
                  {locked ? `🔒 One note every 2 hours · next in ${countdown(remaining)}` : '💌 One note every 2 hours · it stays for 24 hours'}
                </Text>
              )}

              <Pressable
                onPress={send}
                disabled={!text.trim() || busy || locked || sent}
                style={({ pressed }) => [styles.sendBtn, (!text.trim() || busy || locked || sent) && styles.sendOff, pressed && { opacity: 0.9 }]}
              >
                {busy ? <ActivityIndicator color="#1a120a" /> : <Text style={styles.sendTxt}>{sent ? 'Sent 💌' : 'Send it'}</Text>}
              </Pressable>
              </>
              )}

              <Pressable onPress={onClose} style={styles.cancel} hitSlop={8}>
                <Text style={styles.cancelTxt}>Close</Text>
              </Pressable>
              </>
              )}
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}


const styles = StyleSheet.create({
  // a dark rounded card under the icon row with a glowing coloured border - a
  // heading, the note body, and Edit at the bottom-right (matches the mockup).
  noteWrap: { width: 178 },
  noteGlow: {
    position: 'absolute', top: -2, left: -2, right: -2, bottom: -2,
    borderRadius: 20, borderWidth: 1.5, borderColor: '#a8ec8e',
    shadowColor: '#7fc07a', shadowOpacity: 0.9, shadowRadius: 10, shadowOffset: { width: 0, height: 0 },
  },
  sticky: {
    width: 178, minHeight: 72,
    paddingHorizontal: 13, paddingTop: 9, paddingBottom: 10, borderRadius: 16,
    backgroundColor: 'rgba(20,14,8,0.82)', borderWidth: 1, borderColor: '#a8ec8e',
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  noteHead: { fontFamily: fonts.sansBold, fontSize: 12, color: CREAM, marginBottom: 4, letterSpacing: 0.1 },
  noteBody: { fontFamily: fonts.sans, fontSize: 12.5, color: 'rgba(245,239,227,0.9)', lineHeight: 17 },
  notePlaceholder: { fontFamily: fonts.sans, fontSize: 12.5, color: 'rgba(245,239,227,0.5)', fontStyle: 'italic', lineHeight: 17 },

  fill: { flex: 1 },
  scrim: { flex: 1, backgroundColor: 'rgba(6,4,2,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#1c130b', borderTopLeftRadius: 26, borderTopRightRadius: 26,
    paddingHorizontal: 22, paddingTop: 12, borderWidth: 1, borderColor: LINE,
  },
  grip: { alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: 'rgba(245,239,227,0.25)', marginBottom: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fonts.serifSemibold, fontSize: 21, color: CREAM },
  viewAll: { fontFamily: fonts.sansSemibold, fontSize: 13.5, color: ACCENT },
  seenHint: { fontFamily: fonts.sans, fontSize: 12.5, color: DIM, marginTop: 4, lineHeight: 18 },
  allList: { marginTop: 14, maxHeight: 380 },
  allEmpty: { fontFamily: fonts.sans, fontSize: 14, color: DIM, textAlign: 'center', paddingVertical: 40 },
  allCard: { padding: 13, borderRadius: 14, marginBottom: 10 },
  allFrom: { fontFamily: fonts.sansBold, fontSize: 11, marginBottom: 4 },
  allBody: { fontFamily: fonts.sans, fontSize: 14.5, lineHeight: 20 },

  readCard: {
    marginTop: 14, padding: 14, borderRadius: 16,
    backgroundColor: 'rgba(245,239,227,0.06)', borderWidth: 1, borderColor: LINE,
  },
  readFrom: { fontFamily: fonts.sansBold, fontSize: 11, color: ACCENT, marginBottom: 4 },
  readBody: { fontFamily: fonts.sans, fontSize: 15, color: CREAM, lineHeight: 21 },
  report: { alignSelf: 'flex-end', marginTop: 8, paddingVertical: 2 },
  reportTxt: { fontFamily: fonts.sansSemibold, fontSize: 11.5, color: DIM, textDecorationLine: 'underline' },

  swatchRow: { flexDirection: 'row', gap: 12, marginTop: 16, alignItems: 'center' },
  swatch: {
    width: 30, height: 30, borderRadius: 15,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'transparent',
  },
  swatchOn: { borderColor: CREAM, transform: [{ scale: 1.12 }] },
  swatchDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(20,12,6,0.55)' },

  inputWrap: { marginTop: 14 },
  input: {
    minHeight: 64, maxHeight: 130, borderRadius: 16, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12,
    backgroundColor: 'rgba(245,239,227,0.06)', borderWidth: 1, borderColor: LINE,
    fontFamily: fonts.sans, fontSize: 15.5, color: CREAM,
  },
  counter: { alignSelf: 'flex-end', fontFamily: fonts.mono, fontSize: 11, color: DIM, marginTop: 5 },
  err: { fontFamily: fonts.sansBold, fontSize: 12, color: '#ff8a7a', marginTop: 8, textAlign: 'center' },
  rules: { fontFamily: fonts.sansSemibold, fontSize: 11.5, color: DIM, marginTop: 8, textAlign: 'center' },

  sendBtn: { height: 52, borderRadius: 26, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  sendOff: { backgroundColor: 'rgba(245,239,227,0.14)' },
  sendTxt: { fontFamily: fonts.sansBold, fontSize: 16, color: '#1a120a' },
  cancel: { alignSelf: 'center', paddingVertical: 12 },
  cancelTxt: { fontFamily: fonts.sansSemibold, fontSize: 14, color: DIM },
});
