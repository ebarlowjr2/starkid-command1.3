import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  View,
  Image,
  Animated,
  Pressable,
  PanResponder,
  Modal,
  ActivityIndicator,
  Share,
  LayoutChangeEvent,
} from "react-native";
import {
  getSketchBySlug,
  buildCanonicalUrl,
  fitBase,
  computeFocusTransform,
  fitTransform,
  clampPan,
  ILLUSTRATION_TYPE_LABELS,
} from "@starkid/core";
import { colors, spacing, radii } from "../theme/tokens";
import { CustomText } from "../components/ui/CustomText";

const ACCENT = colors.yellow;
const MIN_SCALE = 1;
const MAX_SCALE = 6;
const pad = (n: number) => String(n).padStart(2, "0");

// Zoom toward a focal point for RN's center-origin transform, keeping the point
// under the fingers fixed. (Gesture code is app-owned; focus math is shared.)
function zoomAtCenterOrigin(prevScale: number, nextScale: number, fx: number, fy: number, vw: number, vh: number, tx: number, ty: number) {
  const scale = Math.max(MIN_SCALE, Math.min(nextScale, MAX_SCALE));
  const k = 1 - scale / prevScale;
  return { scale, dx: tx + (fx - vw / 2 - tx) * k, dy: ty + (fy - vh / 2 - ty) * k };
}

type StageProps = {
  entry: any;
  idx: number;
  interactive: boolean;
  onTap?: () => void;
  onIdxReset?: () => void;
};

// Renders the sheet and applies the current focus/zoom transform. When
// interactive, adds pinch / pan / double-tap; otherwise it only reflects the
// active focus region and taps to enlarge.
function SketchStage({ entry, idx, interactive, onTap, onIdxReset }: StageProps) {
  const iw = entry.asset?.width || 1;
  const ih = entry.asset?.height || 1;
  const src = entry.asset?.media?.fullUrl || entry.asset?.media?.thumbUrl || "";

  const [size, setSize] = useState({ w: 0, h: 0 });
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const sc = useRef(new Animated.Value(1)).current;
  const cur = useRef({ scale: 1, dx: 0, dy: 0 });
  const gesture = useRef<any>({ startDist: 0, startScale: 1, startDx: 0, startDy: 0, lastTap: 0, moved: false });

  const base = useMemo(
    () => (size.w && size.h ? fitBase(size.w, size.h, iw, ih) : { bw: 0, bh: 0 }),
    [size, iw, ih]
  );

  const apply = (scale: number, dx: number, dy: number, animate = false) => {
    const clamped = clampPan(dx, dy, scale, base.bw, base.bh, size.w, size.h);
    cur.current = { scale, dx: clamped.dx, dy: clamped.dy };
    if (animate) {
      Animated.parallel([
        Animated.timing(sc, { toValue: scale, duration: 280, useNativeDriver: true }),
        Animated.timing(tx, { toValue: clamped.dx, duration: 280, useNativeDriver: true }),
        Animated.timing(ty, { toValue: clamped.dy, duration: 280, useNativeDriver: true }),
      ]).start();
    } else {
      sc.setValue(scale);
      tx.setValue(clamped.dx);
      ty.setValue(clamped.dy);
    }
  };

  // Focus the active region whenever it or the measured size changes.
  useEffect(() => {
    if (!size.w || !size.h) return;
    const rect = entry.stops?.[idx]?.rect;
    const t = idx >= 0 && rect ? computeFocusTransform(rect, size.w, size.h, iw, ih) : fitTransform();
    apply(t.scale, t.dx, t.dy, true);
  }, [idx, size, iw, ih]); // eslint-disable-line react-hooks/exhaustive-deps

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ w: width, h: height });
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => interactive,
        onMoveShouldSetPanResponder: () => interactive,
        onPanResponderGrant: (e) => {
          const touches = e.nativeEvent.touches;
          gesture.current.startScale = cur.current.scale;
          gesture.current.startDx = cur.current.dx;
          gesture.current.startDy = cur.current.dy;
          gesture.current.moved = false;
          if (touches.length === 2) {
            gesture.current.startDist = Math.hypot(
              touches[0].pageX - touches[1].pageX,
              touches[0].pageY - touches[1].pageY
            );
          } else {
            const now = Date.now();
            if (now - gesture.current.lastTap < 300) {
              // double tap: toggle between fit and 2.4x at the tap point
              const target = cur.current.scale < 1.1 ? 2.4 : 1;
              const z = zoomAtCenterOrigin(cur.current.scale, target, e.nativeEvent.locationX, e.nativeEvent.locationY, size.w, size.h, cur.current.dx, cur.current.dy);
              apply(z.scale, z.dx, z.dy, true);
              if (z.scale <= 1 && idx >= 0) onIdxReset?.();
              gesture.current.lastTap = 0;
            } else {
              gesture.current.lastTap = now;
            }
          }
        },
        onPanResponderMove: (e, g) => {
          const touches = e.nativeEvent.touches;
          gesture.current.moved = true;
          if (touches.length === 2 && gesture.current.startDist > 0) {
            const dist = Math.hypot(
              touches[0].pageX - touches[1].pageX,
              touches[0].pageY - touches[1].pageY
            );
            const nextScale = gesture.current.startScale * (dist / gesture.current.startDist);
            const fx = (touches[0].locationX + touches[1].locationX) / 2;
            const fy = (touches[0].locationY + touches[1].locationY) / 2;
            const z = zoomAtCenterOrigin(gesture.current.startScale, nextScale, fx, fy, size.w, size.h, gesture.current.startDx, gesture.current.startDy);
            apply(z.scale, z.dx, z.dy, false);
          } else if (touches.length === 1 && cur.current.scale > 1) {
            apply(cur.current.scale, gesture.current.startDx + g.dx, gesture.current.startDy + g.dy, false);
          }
        },
        onPanResponderRelease: () => {
          if (cur.current.scale <= 1 && idx >= 0) onIdxReset?.();
          apply(cur.current.scale, cur.current.dx, cur.current.dy, false); // re-clamp
        },
      }),
    [interactive, size, base, idx] // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <View style={styles.stage} onLayout={onLayout} {...(interactive ? responder.panHandlers : {})}>
      {src ? (
        <Animated.Image
          source={{ uri: src }}
          style={[{ width: base.bw, height: base.bh }, { transform: [{ translateX: tx }, { translateY: ty }, { scale: sc }] }]}
          resizeMode="contain"
        />
      ) : (
        <View style={styles.fallback}><CustomText variant="hero">✏️</CustomText></View>
      )}
      {!interactive && src ? <Pressable style={StyleSheet.absoluteFill} onPress={onTap} /> : null}
    </View>
  );
}

export default function SketchbookDetailScreen({ route, navigation }: any) {
  const slug = route?.params?.slug;
  const [status, setStatus] = useState<"loading" | "ready" | "notfound" | "error">("loading");
  const [entry, setEntry] = useState<any>(null);
  const [idx, setIdx] = useState(-1);
  const [expanded, setExpanded] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);

  useEffect(() => {
    let alive = true;
    setStatus("loading");
    getSketchBySlug(slug)
      .then((e) => {
        if (!alive) return;
        if (!e) { setStatus("notfound"); return; }
        setEntry(e);
        setStatus("ready");
      })
      .catch(() => alive && setStatus("error"));
    return () => { alive = false; };
  }, [slug]);

  const stops = entry?.stops || [];
  const typeLabel = entry ? ILLUSTRATION_TYPE_LABELS[entry.illustrationType] || "" : "";

  const onShare = async () => {
    try {
      await Share.share({ message: `${entry.title} — ${buildCanonicalUrl(entry.slug)}`, url: buildCanonicalUrl(entry.slug) });
    } catch {}
  };

  if (status === "loading") {
    return <SafeAreaView style={styles.safe}><ActivityIndicator color={ACCENT} style={{ marginTop: 60 }} /></SafeAreaView>;
  }
  if (status === "notfound" || status === "error") {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <CustomText variant="body" style={styles.note}>
            {status === "notfound" ? "That sketch isn’t available." : "Couldn’t load this sketch."}
          </CustomText>
          <Pressable style={styles.btn} onPress={() => navigation.goBack()}><CustomText variant="caption" style={styles.btnText}>← Back</CustomText></Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <View style={styles.crumbs}>
          <Pressable onPress={() => navigation.goBack()} hitSlop={10}><CustomText variant="caption" style={styles.crumbLink}>← Sketchbook</CustomText></Pressable>
          <CustomText variant="caption" style={styles.issue}>#{pad(entry.issueNumber)}</CustomText>
        </View>

        <CustomText variant="caption" style={styles.kicker}>{entry.category}{typeLabel ? ` · ${typeLabel}` : ""}</CustomText>
        <CustomText variant="title" style={styles.title}>{entry.title}</CustomText>
        <CustomText variant="caption" style={styles.sub}>{[entry.organization, entry.vehicle, entry.system].filter(Boolean).join(" · ")}</CustomText>

        {/* Inline fit view; tap to enlarge. */}
        <SketchStage entry={entry} idx={idx} interactive={false} onTap={() => setExpanded(true)} onIdxReset={() => setIdx(-1)} />
        <View style={styles.inlineTools}>
          <Pressable style={styles.chip} onPress={() => setExpanded(true)} hitSlop={8}><CustomText variant="caption" style={styles.chipText}>Tap to enlarge ⤢</CustomText></Pressable>
          {idx >= 0 && <Pressable style={styles.chip} onPress={() => setIdx(-1)} hitSlop={8}><CustomText variant="caption" style={styles.chipText}>Fit</CustomText></Pressable>}
        </View>

        {stops.length > 0 && (
          <View style={styles.tour}>
            <View style={styles.tourHead}>
              <CustomText variant="h2" style={styles.tourTitle}>{entry.tourTitle || "Follow the flow"}</CustomText>
              <CustomText variant="caption" style={styles.sub}>{idx >= 0 ? `${idx + 1} of ${stops.length}` : `${stops.length} parts`}</CustomText>
            </View>
            <View style={styles.stepper}>
              <Pressable style={styles.stepBtn} onPress={() => setIdx(Math.max(-1, idx - 1))} disabled={idx < 0} hitSlop={8}>
                <CustomText variant="h2" style={styles.stepBtnText}>‹</CustomText>
              </Pressable>
              <View style={{ flex: 1 }}>
                <CustomText variant="caption" style={styles.stepLabel}>{idx >= 0 ? stops[idx].label : "Start the tour"}</CustomText>
                {idx >= 0 && <CustomText variant="body" style={styles.stepText}>{stops[idx].text}</CustomText>}
              </View>
              <Pressable style={styles.stepBtn} onPress={() => setIdx(idx >= stops.length - 1 ? -1 : idx + 1)} hitSlop={8}>
                <CustomText variant="h2" style={styles.stepBtnText}>›</CustomText>
              </Pressable>
            </View>
          </View>
        )}

        {entry.reflection?.question ? (
          <View style={styles.panel}>
            <CustomText variant="caption" style={styles.panelLabel}>SOMETHING TO THINK ABOUT</CustomText>
            <CustomText variant="body" style={styles.body}>{entry.reflection.question}</CustomText>
            <Pressable onPress={() => setShowAnswer((v) => !v)} hitSlop={8}>
              <CustomText variant="caption" style={styles.reveal}>{showAnswer ? "Hide answer" : "Reveal answer"}</CustomText>
            </Pressable>
            {showAnswer && <CustomText variant="body" style={styles.body}>{entry.reflection.answer}</CustomText>}
          </View>
        ) : null}

        {entry.explanation ? (
          <View style={styles.panel}><CustomText variant="caption" style={styles.panelLabel}>HOW IT WORKS</CustomText><CustomText variant="body" style={styles.body}>{entry.explanation}</CustomText></View>
        ) : null}
        {entry.asset?.transcript ? (
          <View style={styles.panel}><CustomText variant="caption" style={styles.panelLabel}>DIAGRAM TRANSCRIPT</CustomText><CustomText variant="body" style={styles.body}>{entry.asset.transcript}</CustomText></View>
        ) : null}
        {entry.sources?.length > 0 && (
          <View style={styles.panel}>
            <CustomText variant="caption" style={styles.panelLabel}>SOURCES</CustomText>
            {entry.sources.map((s: any, i: number) => <CustomText key={i} variant="body" style={styles.source}>{s.label}</CustomText>)}
          </View>
        )}
        {entry.asset?.illustrationNote ? <CustomText variant="caption" style={styles.copyright}>{entry.asset.illustrationNote}</CustomText> : null}

        <Pressable style={styles.share} onPress={onShare}><CustomText variant="caption" style={styles.shareText}>Share</CustomText></Pressable>
      </ScrollView>

      {/* Enlarged viewer: full gestures. One Close dismisses before leaving the issue. */}
      <Modal visible={expanded} animationType="fade" onRequestClose={() => setExpanded(false)} supportedOrientations={["portrait", "landscape"]}>
        <SafeAreaView style={styles.modal}>
          <SketchStage entry={entry} idx={idx} interactive onIdxReset={() => setIdx(-1)} />
          <View style={styles.modalTools}>
            <Pressable style={styles.modalBtn} onPress={() => setIdx(-1)} hitSlop={8}><CustomText variant="caption" style={styles.chipText}>Fit</CustomText></Pressable>
            {stops.length > 0 && (
              <>
                <Pressable style={styles.modalBtn} onPress={() => setIdx(Math.max(-1, idx - 1))} hitSlop={8}><CustomText variant="caption" style={styles.chipText}>‹ Prev</CustomText></Pressable>
                <Pressable style={styles.modalBtn} onPress={() => setIdx(idx >= stops.length - 1 ? -1 : idx + 1)} hitSlop={8}><CustomText variant="caption" style={styles.chipText}>Next ›</CustomText></Pressable>
              </>
            )}
            <Pressable style={[styles.modalBtn, styles.closeBtn]} onPress={() => setExpanded(false)} hitSlop={8}><CustomText variant="caption" style={styles.closeText}>Close ✕</CustomText></Pressable>
          </View>
          {idx >= 0 && <CustomText variant="body" style={styles.modalCaption}>{pad(idx + 1)} · {stops[idx].label} — {stops[idx].text}</CustomText>}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg0 },
  container: { padding: spacing.xl, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xl },
  note: { color: colors.muted, textAlign: "center" },
  btn: { borderWidth: 1, borderColor: colors.stroke, borderRadius: radii.pill, paddingHorizontal: spacing.lg, paddingVertical: 10, minHeight: 44, justifyContent: "center" },
  btnText: { color: ACCENT },
  crumbs: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.sm },
  crumbLink: { color: ACCENT },
  issue: { color: colors.dim },
  kicker: { color: ACCENT, letterSpacing: 1.5 },
  title: { color: colors.text, marginTop: spacing.xs },
  sub: { color: colors.dim, marginTop: 4 },
  stage: { width: "100%", aspectRatio: 4 / 5, backgroundColor: "#f4f1ea", borderRadius: radii.card, overflow: "hidden", marginTop: spacing.lg, alignItems: "center", justifyContent: "center" },
  stageImg: {},
  fallback: { alignItems: "center", justifyContent: "center", flex: 1 },
  inlineTools: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  chip: { borderWidth: 1, borderColor: colors.stroke, borderRadius: radii.pill, paddingHorizontal: spacing.md, paddingVertical: 8, minHeight: 44, justifyContent: "center" },
  chipText: { color: colors.text },
  tour: { marginTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.stroke, paddingTop: spacing.md },
  tourHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  tourTitle: { color: colors.text },
  stepper: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm },
  stepBtn: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.stroke, alignItems: "center", justifyContent: "center" },
  stepBtnText: { color: ACCENT },
  stepLabel: { color: colors.text, fontWeight: "700" },
  stepText: { color: colors.muted, marginTop: 4 },
  panel: { marginTop: spacing.md, backgroundColor: colors.panel2, borderWidth: 1, borderColor: colors.stroke, borderRadius: radii.card, padding: spacing.md },
  panelLabel: { color: ACCENT, letterSpacing: 1.5, marginBottom: 6 },
  body: { color: colors.muted, marginTop: 4 },
  reveal: { color: ACCENT, marginTop: 8 },
  source: { color: colors.cyan, marginTop: 4 },
  copyright: { color: colors.dim, marginTop: spacing.md },
  share: { marginTop: spacing.lg, alignSelf: "flex-start", borderWidth: 1, borderColor: "rgba(255,209,102,0.5)", borderRadius: radii.pill, paddingHorizontal: spacing.lg, paddingVertical: 10, minHeight: 44, justifyContent: "center" },
  shareText: { color: ACCENT },
  modal: { flex: 1, backgroundColor: "#050b13" },
  modalTools: { flexDirection: "row", gap: spacing.sm, padding: spacing.md, flexWrap: "wrap", justifyContent: "center" },
  modalBtn: { borderWidth: 1, borderColor: colors.stroke, borderRadius: radii.pill, paddingHorizontal: spacing.md, paddingVertical: 8, minHeight: 44, justifyContent: "center" },
  closeBtn: { borderColor: "rgba(255,209,102,0.6)" },
  closeText: { color: ACCENT },
  modalCaption: { color: colors.muted, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, textAlign: "center" },
});
