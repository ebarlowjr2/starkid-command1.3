import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  View,
  Image,
  Pressable,
  TextInput,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import {
  getPublishedSketches,
  splitFeaturedAndArchive,
  searchEntries,
  filterEntries,
  getFacets,
  ILLUSTRATION_TYPE_LABELS,
} from "@starkid/core";
import { colors, spacing, radii } from "../theme/tokens";
import { CustomText } from "../components/ui/CustomText";

const ACCENT = colors.yellow;
const pad = (n: number) => String(n).padStart(2, "0");

function thumb(entry: any) {
  return entry?.asset?.media?.thumbUrl || entry?.asset?.media?.fullUrl || "";
}

export default function SketchbookHubScreen({ navigation }: any) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [entries, setEntries] = useState<any[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await getPublishedSketches();
      setEntries(data);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const facets = useMemo(() => getFacets(entries), [entries]);
  const searching = query.trim().length > 0 || !!category;
  const results = useMemo(
    () => searchEntries(filterEntries(entries, { category }), query),
    [entries, query, category]
  );
  const { featured, archive } = useMemo(() => splitFeaturedAndArchive(entries), [entries]);

  const open = (slug: string) => navigation?.navigate?.("Sketchbook Detail", { slug });

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ACCENT} />}
      >
        <CustomText variant="caption" style={styles.kicker}>STARKID COMMAND</CustomText>
        <CustomText variant="hero" style={styles.title}>Engineering Sketchbook</CustomText>
        <CustomText variant="body" style={styles.intro}>
          Explore the machines behind spaceflight, one hand-drawn sketch at a time.
        </CustomText>

        <TextInput
          style={styles.search}
          placeholder="Search sketches…"
          placeholderTextColor={colors.dim}
          value={query}
          onChangeText={setQuery}
        />

        {facets.categories.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips} contentContainerStyle={{ gap: 8 }}>
            <Chip label="All" active={!category} onPress={() => setCategory("")} />
            {facets.categories.map((c) => (
              <Chip key={c} label={c} active={category === c} onPress={() => setCategory(category === c ? "" : c)} />
            ))}
          </ScrollView>
        )}

        {status === "loading" && <ActivityIndicator color={ACCENT} style={{ marginTop: spacing.xxl }} />}
        {status === "error" && (
          <CustomText variant="body" style={styles.note}>Couldn’t reach the sketchbook. Pull to retry.</CustomText>
        )}
        {status === "ready" && entries.length === 0 && (
          <CustomText variant="body" style={styles.note}>No sketches published yet. Check back soon.</CustomText>
        )}

        {status === "ready" && searching && (
          results.length === 0 ? (
            <CustomText variant="body" style={styles.note}>No sketches match that search.</CustomText>
          ) : (
            <View style={{ marginTop: spacing.lg }}>
              {results.map((e) => <ArchiveRow key={e.slug} entry={e} onPress={() => open(e.slug)} />)}
            </View>
          )
        )}

        {status === "ready" && !searching && featured && (
          <>
            <Pressable style={styles.featured} onPress={() => open(featured.slug)}>
              {thumb(featured) ? (
                <Image source={{ uri: thumb(featured) }} style={styles.featuredImg} resizeMode="contain" />
              ) : (
                <View style={[styles.featuredImg, styles.fallback]}><CustomText variant="hero">✏️</CustomText></View>
              )}
              <View style={styles.featuredBody}>
                <CustomText variant="caption" style={styles.featuredKicker}>LATEST · #{pad(featured.issueNumber)}</CustomText>
                <CustomText variant="h2" style={styles.featuredTitle}>{featured.title}</CustomText>
                <CustomText variant="caption" style={styles.sub}>
                  {[featured.organization, featured.vehicle].filter(Boolean).join(" · ")}
                </CustomText>
                {!!featured.summary && <CustomText variant="body" style={styles.hook}>{featured.summary}</CustomText>}
                <View style={styles.openBtn}><CustomText variant="caption" style={styles.openBtnText}>OPEN SKETCH →</CustomText></View>
              </View>
            </Pressable>

            {archive.length > 0 && (
              <>
                <CustomText variant="caption" style={styles.archiveTitle}>EARLIER ISSUES</CustomText>
                {archive.map((e) => <ArchiveRow key={e.slug} entry={e} onPress={() => open(e.slug)} />)}
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Chip({ label, active, onPress }: any) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <CustomText variant="caption" style={[styles.chipText, active && styles.chipTextActive]}>{label}</CustomText>
    </Pressable>
  );
}

function ArchiveRow({ entry, onPress }: any) {
  return (
    <Pressable style={styles.row} onPress={onPress}>
      {thumb(entry) ? (
        <Image source={{ uri: thumb(entry) }} style={styles.rowThumb} resizeMode="contain" />
      ) : (
        <View style={[styles.rowThumb, styles.fallback]}><CustomText variant="body">✏️</CustomText></View>
      )}
      <View style={{ flex: 1 }}>
        <CustomText variant="caption" style={styles.rowIssue}>#{pad(entry.issueNumber)}</CustomText>
        <CustomText variant="h2" style={styles.rowTitle}>{entry.title}</CustomText>
        <CustomText variant="caption" style={styles.sub}>
          {[entry.organization, entry.category].filter(Boolean).join(" · ")}
        </CustomText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg0 },
  container: { padding: spacing.xl, paddingBottom: 44 },
  kicker: { color: ACCENT, letterSpacing: 2 },
  title: { color: colors.text, marginTop: spacing.xs },
  intro: { color: colors.muted, marginTop: spacing.sm },
  search: {
    marginTop: spacing.lg, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.stroke,
    borderRadius: radii.card, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, color: colors.text,
  },
  chips: { marginTop: spacing.sm },
  chip: { borderWidth: 1, borderColor: colors.stroke, borderRadius: radii.pill, paddingHorizontal: spacing.md, paddingVertical: 6 },
  chipActive: { backgroundColor: "rgba(255,209,102,0.16)", borderColor: ACCENT },
  chipText: { color: colors.dim },
  chipTextActive: { color: ACCENT },
  note: { color: colors.muted, marginTop: spacing.xxl, textAlign: "center" },
  featured: {
    marginTop: spacing.lg, backgroundColor: colors.panel, borderWidth: 1, borderColor: "rgba(255,209,102,0.4)",
    borderRadius: radii.card, overflow: "hidden",
  },
  featuredImg: { width: "100%", height: 260, backgroundColor: "#f4f1ea" },
  fallback: { alignItems: "center", justifyContent: "center" },
  featuredBody: { padding: spacing.lg },
  featuredKicker: { color: ACCENT, letterSpacing: 1.5 },
  featuredTitle: { color: colors.text, marginTop: spacing.xs },
  sub: { color: colors.dim, marginTop: 4 },
  hook: { color: colors.muted, marginTop: spacing.sm },
  openBtn: { marginTop: spacing.md, alignSelf: "flex-start", borderWidth: 1, borderColor: "rgba(255,209,102,0.5)", borderRadius: radii.pill, paddingHorizontal: spacing.md, paddingVertical: 8 },
  openBtnText: { color: ACCENT },
  archiveTitle: { color: colors.dim, letterSpacing: 2, marginTop: spacing.xl, marginBottom: spacing.sm },
  row: {
    flexDirection: "row", gap: spacing.md, alignItems: "center", backgroundColor: colors.panel2,
    borderWidth: 1, borderColor: colors.stroke, borderRadius: radii.card, padding: spacing.sm, marginBottom: spacing.sm,
  },
  rowThumb: { width: 56, height: 72, borderRadius: 8, backgroundColor: "#f4f1ea" },
  rowIssue: { color: ACCENT, letterSpacing: 1 },
  rowTitle: { color: colors.text, marginVertical: 2 },
});
