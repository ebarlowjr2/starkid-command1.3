import React, { useEffect, useMemo, useState } from "react";
import { View, StyleSheet, ActivityIndicator, ScrollView, SafeAreaView, Pressable } from "react-native";
import { useNavigation } from "@react-navigation/native";
import {
  getUpcomingSkyEventsService,
  getUpcomingLaunchesWindow,
  getArtemisProgramSummary,
  getCurrentActor,
  getUserProgressForModule,
  linuxLevel1Course,
  ROUTE_MANIFEST,
} from "@starkid/core";
import { SpaceBackground } from "../components/home/SpaceBackground";
import { PixelButton } from "../components/home/PixelButton";
import { colors, spacing } from "../theme/tokens";
import { SyncIdentityModal } from "../components/auth/SyncIdentityModal";
import { CustomText } from "../components/ui/CustomText";

const LINUX_MODULE_ID = "linux.level-1.prepare-for-launch";

const TOTAL_MISSIONS =
  (Array.isArray((linuxLevel1Course as any)?.blocks)
    ? (linuxLevel1Course as any).blocks.filter((b: any) => b?.type === "terminal_mission").length
    : 0) || 8;

type TrainingState = {
  completed: number;
  status: "not_started" | "in_progress" | "submitted" | "completed";
};

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function splitCountdown(targetTime: number, now: number) {
  const diff = Math.max(0, targetTime - now);
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);
  return { days, hours, minutes, seconds };
}

export default function HomeScreen() {
  const navigation = useNavigation<any>();
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<any[]>([]);
  const [launchCount, setLaunchCount] = useState(0);
  const [nextLaunch, setNextLaunch] = useState<any | null>(null);
  const [artemis, setArtemis] = useState<any | null>(null);
  const [training, setTraining] = useState<TrainingState>({ completed: 0, status: "not_started" });
  const [now, setNow] = useState(Date.now());
  const [isGuest, setIsGuest] = useState(true);
  const [showSync, setShowSync] = useState(false);

  useEffect(() => {
    let active = true;
    const pickNextLaunch = (list: any[]) => {
      if (!Array.isArray(list)) return null;
      const withDates = list
        .map((launch) => {
          const dateIso = launch?.net || launch?.window_start || launch?.date_utc;
          const time = dateIso ? new Date(dateIso).getTime() : NaN;
          return { launch, time };
        })
        .filter((item) => Number.isFinite(item.time))
        .sort((a, b) => a.time - b.time);
      return withDates[0]?.launch || null;
    };

    async function load() {
      const [eventsResult, launchesResult, artemisResult] = await Promise.allSettled([
        getUpcomingSkyEventsService({ days: 30 }),
        getUpcomingLaunchesWindow({ days: 7, limit: 12 }),
        getArtemisProgramSummary(),
      ]);

      if (!active) return;

      const skyEvents = eventsResult.status === "fulfilled" ? eventsResult.value?.data : [];
      const launches = launchesResult.status === "fulfilled" ? launchesResult.value?.data : [];
      const artemisSummary = artemisResult.status === "fulfilled" ? artemisResult.value?.data : null;

      setEvents(Array.isArray(skyEvents) ? skyEvents : []);
      setLaunchCount(Array.isArray(launches) ? launches.length : 0);
      setNextLaunch(pickNextLaunch(launches));
      setArtemis(artemisSummary || null);
      setLoading(false);
    }

    load();
    const interval = setInterval(load, 6 * 60 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadActor() {
      const actor = await getCurrentActor();
      if (active) setIsGuest(actor?.mode !== "user");
    }
    loadActor();
    return () => {
      active = false;
    };
  }, []);

  // Real training progress for signed-in cadets; silently falls back to a
  // "start training" state for guests or when progress is unavailable.
  useEffect(() => {
    let active = true;
    async function loadTraining() {
      try {
        const progress = await getUserProgressForModule(LINUX_MODULE_ID);
        if (!active || !progress) return;
        let completed = 0;
        if (progress.status === "completed") {
          completed = TOTAL_MISSIONS;
        } else if (progress.totalSteps > 0) {
          completed = Math.min(
            TOTAL_MISSIONS,
            Math.round((progress.currentStepIndex / progress.totalSteps) * TOTAL_MISSIONS),
          );
        }
        setTraining({ completed, status: progress.status });
      } catch {
        // Guest / offline / not configured — keep the default start state.
      }
    }
    loadTraining();
    return () => {
      active = false;
    };
  }, [isGuest]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const launchTarget = useMemo(() => {
    const iso = nextLaunch?.net || nextLaunch?.window_start || nextLaunch?.date_utc;
    return iso ? new Date(iso).getTime() : null;
  }, [nextLaunch]);

  const clock = useMemo(() => {
    if (!launchTarget) return null;
    return splitCountdown(launchTarget, now);
  }, [launchTarget, now]);

  const launchWindowLabel = useMemo(() => {
    if (!launchTarget) return "Window updating";
    return (
      "Window opens " +
      new Date(launchTarget).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    );
  }, [launchTarget]);

  const artemisDaysOut = useMemo(() => {
    if (!artemis?.nextMissionDate) return null;
    const diff = new Date(artemis.nextMissionDate).getTime() - now;
    if (!Number.isFinite(diff)) return null;
    return Math.max(0, Math.floor(diff / 86400000));
  }, [artemis, now]);

  const artemisYear = useMemo(() => {
    if (!artemis?.nextMissionDate) return "TBD";
    const year = new Date(artemis.nextMissionDate).getFullYear();
    return Number.isFinite(year) ? String(year) : "TBD";
  }, [artemis]);

  const eventsThisWeek = useMemo(() => {
    const weekAhead = now + 7 * 86400000;
    return events.filter((event) => {
      const iso = event?.start || event?.date;
      const time = iso ? new Date(iso).getTime() : NaN;
      return Number.isFinite(time) && time <= weekAhead;
    }).length;
  }, [events, now]);

  const skyCards = useMemo(() => events.slice(0, 6), [events]);

  const formatEventDate = (dateString?: string) => {
    if (!dateString) return "TBD";
    const date = new Date(dateString);
    const diffDays = Math.round((date.getTime() - Date.now()) / 86400000);
    if (diffDays <= 0) return "Tonight";
    if (diffDays === 1) return "Tomorrow";
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  const trainingCta =
    training.status === "completed" ? "REVIEW" : training.completed > 0 ? "RESUME" : "START";
  const trainingNext =
    training.status === "completed"
      ? "All missions complete"
      : training.completed > 0
        ? `Next: mission ${training.completed + 1} of ${TOTAL_MISSIONS}`
        : "Begin your first mission";

  if (loading) {
    return (
      <SpaceBackground>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.cyan} />
          <CustomText variant="body" style={styles.loadingText}>
            Loading command feed…
          </CustomText>
        </View>
      </SpaceBackground>
    );
  }

  const goLaunches = () => navigation.navigate(ROUTE_MANIFEST.LAUNCHES as never);
  const goSky = () => navigation.navigate(ROUTE_MANIFEST.SKY_EVENTS as never);
  const goArtemis = () => navigation.navigate(ROUTE_MANIFEST.ARTEMIS as never);
  const goLearning = () => navigation.navigate(ROUTE_MANIFEST.LEARNING as never);

  return (
    <SpaceBackground>
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {/* Top bar */}
          <View style={styles.topBar}>
            <View style={{ flexShrink: 1 }}>
              <CustomText variant="h2" style={styles.wordmark} numberOfLines={1}>
                STARKID COMMAND
              </CustomText>
              <CustomText variant="caption" style={styles.wordmarkSub}>
                Junior Science Officer Network
              </CustomText>
            </View>
            <View style={styles.liveChip}>
              <View style={styles.liveDot} />
              <CustomText variant="navLabel" style={styles.liveText}>
                LIVE
              </CustomText>
            </View>
          </View>

          {isGuest ? (
            <View style={styles.syncBanner}>
              <PixelButton label="SYNC COMMAND PROFILE" onPress={() => setShowSync(true)} />
            </View>
          ) : null}

          {/* Signature: flight clock */}
          <Pressable onPress={goLaunches} style={styles.clockBlock}>
            <CustomText variant="sectionLabel" style={styles.clockEyebrow}>
              T-MINUS · NEXT LAUNCH
            </CustomText>
            <CustomText variant="button" style={styles.clockVehicle} numberOfLines={1}>
              {nextLaunch?.name ? String(nextLaunch.name).toUpperCase() : "LAUNCH SCHEDULE UPDATING"}
            </CustomText>

            <View style={styles.clockRow}>
              <ClockSegment value={clock ? pad(clock.days) : "--"} label="DAYS" />
              <CustomText style={styles.clockColon}>:</CustomText>
              <ClockSegment value={clock ? pad(clock.hours) : "--"} label="HRS" />
              <CustomText style={styles.clockColon}>:</CustomText>
              <ClockSegment value={clock ? pad(clock.minutes) : "--"} label="MIN" />
              <CustomText style={styles.clockColon}>:</CustomText>
              <ClockSegment value={clock ? pad(clock.seconds) : "--"} label="SEC" accent={colors.cyanSoft} />
            </View>

            <View style={styles.windowRail}>
              <View style={styles.windowRailFill} />
            </View>

            <View style={styles.clockFooter}>
              <View style={styles.goChip}>
                <View style={styles.goDot} />
                <CustomText variant="navLabel" style={styles.goText}>
                  {nextLaunch ? "GO FOR LAUNCH" : "STANDING BY"}
                </CustomText>
              </View>
              <CustomText variant="button" style={styles.openBrief}>
                OPEN BRIEF →
              </CustomText>
            </View>
            <CustomText variant="caption" style={styles.windowSub}>
              {launchWindowLabel}
            </CustomText>
          </Pressable>

          {/* Telemetry chips */}
          <View style={styles.telemetryRow}>
            <TelemetryChip
              label="LAUNCHES"
              value={String(launchCount)}
              unit="this week"
              onPress={goLaunches}
            />
            <TelemetryChip
              label="SKY EVENTS"
              value={String(eventsThisWeek)}
              unit="this week"
              onPress={goSky}
            />
            <TelemetryChip
              label="ARTEMIS III"
              value={artemisDaysOut != null ? String(artemisDaysOut) : "—"}
              unit="days out"
              accent={colors.magenta}
              onPress={goArtemis}
            />
          </View>

          {/* Tonight's sky */}
          <View style={styles.sectionHeader}>
            <CustomText variant="h2" style={styles.sectionTitle}>
              TONIGHT'S SKY
            </CustomText>
            <Pressable onPress={goSky} hitSlop={8}>
              <CustomText variant="caption" style={styles.seeAll}>
                see all →
              </CustomText>
            </Pressable>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.skyRail}
          >
            {skyCards.length === 0 ? (
              <View style={styles.skyCard}>
                <CustomText variant="caption" style={styles.skyWhen}>
                  No events in view. Check back soon.
                </CustomText>
              </View>
            ) : (
              skyCards.map((event, index) => (
                <Pressable
                  key={event?.id || `${event?.title || "event"}-${index}`}
                  onPress={goSky}
                  style={styles.skyCard}
                >
                  <CustomText style={styles.skyGlyph}>✦</CustomText>
                  <CustomText variant="sectionLabel" style={styles.skyTitle} numberOfLines={2}>
                    {(event?.title || "SKY EVENT").toUpperCase?.() || "SKY EVENT"}
                  </CustomText>
                  <CustomText variant="caption" style={styles.skyWhen}>
                    {formatEventDate(event?.start || event?.date)}
                  </CustomText>
                </Pressable>
              ))
            )}
          </ScrollView>

          {/* Mission training */}
          <Pressable onPress={goLearning} style={[styles.systemCard, styles.trainingCard]}>
            <View style={styles.systemCardHead}>
              <View style={[styles.iconChip, styles.trainingChip]}>
                <CustomText style={styles.trainingGlyph}>{">_"}</CustomText>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <CustomText variant="sectionLabel" style={styles.trainingEyebrow}>
                  MISSION TRAINING
                </CustomText>
                <CustomText variant="cardMeta" style={styles.systemTitle} numberOfLines={1}>
                  Linux Level I · Prepare for Launch
                </CustomText>
              </View>
              <CustomText variant="button" style={styles.progressCount}>
                {training.completed}
                <CustomText variant="button" style={{ color: colors.green }}>
                  /{TOTAL_MISSIONS}
                </CustomText>
              </CustomText>
            </View>

            <View style={styles.segments}>
              {Array.from({ length: TOTAL_MISSIONS }).map((_, i) => (
                <View
                  key={i}
                  style={[styles.segment, i < training.completed ? styles.segmentOn : styles.segmentOff]}
                />
              ))}
            </View>

            <View style={styles.systemFooter}>
              <CustomText variant="caption" style={styles.systemNext}>
                {trainingNext}
              </CustomText>
              <View style={[styles.pill, styles.pillGreen]}>
                <CustomText variant="navLabel" style={styles.pillGreenText}>
                  {trainingCta} →
                </CustomText>
              </View>
            </View>
          </Pressable>

          {/* Moon program (Artemis) */}
          <Pressable onPress={goArtemis} style={[styles.systemCard, styles.moonCard]}>
            <View style={styles.systemCardHead}>
              <View style={[styles.iconChip, styles.moonChip]}>
                <CustomText style={styles.moonGlyph}>☾</CustomText>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <CustomText variant="sectionLabel" style={styles.moonEyebrow}>
                  MOON PROGRAM
                </CustomText>
                <CustomText variant="cardMeta" style={styles.systemTitle} numberOfLines={1}>
                  {artemis?.nextMission || "Artemis III · Return to the Moon"}
                </CustomText>
              </View>
              <CustomText variant="button" style={styles.progressCount}>
                NET <CustomText variant="button" style={{ color: colors.magenta }}>{artemisYear}</CustomText>
              </CustomText>
            </View>

            <CustomText variant="bodySmall" style={styles.moonBody} numberOfLines={2}>
              {artemis?.description || "Humans return to the lunar surface for the first time since Apollo."}
            </CustomText>

            <View style={styles.systemFooter}>
              <CustomText variant="caption" style={styles.systemNext}>
                {artemisDaysOut != null ? `T-minus ${artemisDaysOut} days` : "Milestone updating"}
              </CustomText>
              <View style={[styles.pill, styles.pillMagenta]}>
                <CustomText variant="navLabel" style={styles.pillMagentaText}>
                  TRACK →
                </CustomText>
              </View>
            </View>
          </Pressable>
        </ScrollView>
        <SyncIdentityModal open={showSync} onClose={() => setShowSync(false)} onSync={() => setShowSync(false)} />
      </SafeAreaView>
    </SpaceBackground>
  );
}

function ClockSegment({ value, label, accent }: { value: string; label: string; accent?: string }) {
  return (
    <View style={styles.clockSegment}>
      <CustomText style={[styles.clockDigits, accent ? { color: accent, textShadowColor: "transparent" } : null]}>
        {value}
      </CustomText>
      <CustomText variant="caption" style={styles.clockUnit}>
        {label}
      </CustomText>
    </View>
  );
}

function TelemetryChip({
  label,
  value,
  unit,
  accent,
  onPress,
}: {
  label: string;
  value: string;
  unit: string;
  accent?: string;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.telemetryChip,
        accent ? { borderColor: "rgba(255,79,216,0.18)" } : null,
        pressed && { transform: [{ scale: 0.98 }] },
      ]}
    >
      <CustomText variant="caption" style={styles.telemetryLabel}>
        {label}
      </CustomText>
      <CustomText style={[styles.telemetryValue, accent ? { color: accent } : null]}>{value}</CustomText>
      <CustomText variant="caption" style={styles.telemetryUnit}>
        {unit}
      </CustomText>
    </Pressable>
  );
}

const PANEL = "#0B1026";
const PANEL_STROKE = "rgba(61,235,255,0.14)";
const LABEL = "#8FA0C0";
const DIM_LABEL = "#7F8BB5";

const styles = StyleSheet.create({
  content: { padding: spacing.xl, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  loadingText: { marginTop: 10, color: LABEL },

  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  wordmark: { color: colors.text, letterSpacing: 1 },
  wordmarkSub: { color: DIM_LABEL, marginTop: 2, letterSpacing: 1 },
  liveChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(69,255,154,0.4)",
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green },
  liveText: { color: colors.green, letterSpacing: 1 },

  syncBanner: { alignSelf: "flex-end", marginTop: 12 },

  clockBlock: { marginTop: 18 },
  clockEyebrow: { color: DIM_LABEL, letterSpacing: 3 },
  clockVehicle: { color: colors.cyan, marginTop: 8, letterSpacing: 1 },
  clockRow: { flexDirection: "row", alignItems: "flex-end", marginTop: 12 },
  clockSegment: { alignItems: "center", minWidth: 56 },
  clockDigits: {
    fontFamily: "Audiowide_400Regular",
    fontSize: 44,
    lineHeight: 46,
    color: colors.cyan,
    textShadowColor: "rgba(61,235,255,0.55)",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 16,
  },
  clockColon: {
    fontFamily: "Audiowide_400Regular",
    fontSize: 30,
    color: "#2C3A66",
    paddingBottom: 16,
    paddingHorizontal: 2,
  },
  clockUnit: { color: DIM_LABEL, marginTop: 6, letterSpacing: 2, fontSize: 9 },

  windowRail: {
    marginTop: 16,
    height: 4,
    borderRadius: 999,
    backgroundColor: "#13193A",
    overflow: "hidden",
  },
  windowRailFill: { height: "100%", width: "38%", borderRadius: 999, backgroundColor: colors.cyan },

  clockFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
  },
  goChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(69,255,154,0.12)",
    borderWidth: 1,
    borderColor: "rgba(69,255,154,0.45)",
  },
  goDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.green },
  goText: { color: colors.green, letterSpacing: 1 },
  openBrief: { color: colors.cyan, letterSpacing: 1 },
  windowSub: { color: LABEL, marginTop: 8 },

  telemetryRow: { flexDirection: "row", gap: 8, marginTop: 18 },
  telemetryChip: {
    flex: 1,
    backgroundColor: PANEL,
    borderWidth: 1,
    borderColor: PANEL_STROKE,
    borderRadius: 12,
    padding: 10,
  },
  telemetryLabel: { color: DIM_LABEL, letterSpacing: 1, fontSize: 9 },
  telemetryValue: { fontFamily: "Audiowide_400Regular", fontSize: 22, color: colors.text, marginTop: 4 },
  telemetryUnit: { color: LABEL, fontSize: 9 },

  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 22,
  },
  sectionTitle: { color: colors.text, letterSpacing: 2, fontSize: 13 },
  seeAll: { color: LABEL },

  skyRail: { gap: 10, paddingTop: 12, paddingRight: 4 },
  skyCard: {
    width: 136,
    backgroundColor: PANEL,
    borderWidth: 1,
    borderColor: PANEL_STROKE,
    borderRadius: 14,
    padding: 12,
  },
  skyGlyph: { color: colors.cyan, fontSize: 20 },
  skyTitle: { color: colors.text, marginTop: 10, letterSpacing: 0.5 },
  skyWhen: { color: LABEL, marginTop: 4 },

  systemCard: {
    marginTop: 14,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  trainingCard: { backgroundColor: "#0A1322", borderColor: "rgba(69,255,154,0.28)" },
  moonCard: { backgroundColor: "#120A22", borderColor: "rgba(255,79,216,0.28)" },
  systemCardHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  iconChip: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  trainingChip: { backgroundColor: "rgba(69,255,154,0.12)", borderColor: "rgba(69,255,154,0.4)" },
  moonChip: { backgroundColor: "rgba(255,79,216,0.12)", borderColor: "rgba(255,79,216,0.4)" },
  trainingGlyph: { fontFamily: "Audiowide_400Regular", fontSize: 13, color: colors.green },
  moonGlyph: { fontSize: 18, color: colors.magenta },
  trainingEyebrow: { color: colors.green, letterSpacing: 2 },
  moonEyebrow: { color: colors.magenta, letterSpacing: 2 },
  systemTitle: { color: colors.text, marginTop: 3 },
  progressCount: { color: LABEL },

  segments: { flexDirection: "row", gap: 4 },
  segment: { flex: 1, height: 6, borderRadius: 2 },
  segmentOn: { backgroundColor: colors.green },
  segmentOff: { backgroundColor: "#15223A" },

  systemFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  systemNext: { color: LABEL },
  pill: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  pillGreen: { borderColor: "rgba(69,255,154,0.45)" },
  pillGreenText: { color: colors.green, letterSpacing: 1 },
  pillMagenta: { borderColor: "rgba(255,79,216,0.45)" },
  pillMagentaText: { color: colors.magenta, letterSpacing: 1 },

  moonBody: { color: "#B9C2E0" },
});
