// Studio-only building blocks on top of the Contact Sheet kit (src/ui).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { color, font, space, TAP } from "../theme";
import { Button, Divider, Eyebrow, Field, Mono, Notice, Strong, T } from "../ui";
import { Icon } from "../ui/Icon";
import { NOT_YET_MESSAGE, type Contact } from "../api/studio";
import { api } from "./data";
import { weekDays } from "./logic";
import type { RootStackParamList, Route } from "./nav";

export type Nav = NativeStackNavigationProp<RootStackParamList>;
export const useStudioNav = () => useNavigation<Nav>();

/** Go to a place described as data (push taps, Needs you rows). */
export function goTo(nav: Nav, route: Route) {
  // The union keeps each name paired with its own params.
  (nav.navigate as (name: string, params?: object) => void)(route.name, route.params as object | undefined);
}

// ---------------------------------------------------------------- top bar

export function TopBar({ title, onBack, right }: { title?: string; onBack?: () => void; right?: React.ReactNode }) {
  const nav = useNavigation();
  const back = onBack ?? (() => (nav.canGoBack() ? nav.goBack() : undefined));
  return (
    <View style={s.topBar}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={6} style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: color.wash }]}>
        <Icon name="back" />
      </Pressable>
      <View style={{ flex: 1 }}>{title ? <Eyebrow tone="ink" style={{ textAlign: "center" }}>{title.toUpperCase()}</Eyebrow> : null}</View>
      <View style={{ minWidth: TAP, alignItems: "flex-end" }}>{right}</View>
    </View>
  );
}

export function IconButton({ name, label, onPress }: { name: React.ComponentProps<typeof Icon>["name"]; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: color.wash }]}>
      <Icon name={name} />
    </Pressable>
  );
}

// ---------------------------------------------------------------- honest states

/** A read the server doesn't have yet: say so calmly, never fake rows. */
export function NotYet({ title = "Coming with the next update", sub = NOT_YET_MESSAGE }: { title?: string; sub?: string }) {
  return (
    <View style={s.notYet} accessibilityLiveRegion="polite">
      <Eyebrow>NOT ON THE SERVER YET</Eyebrow>
      <Strong style={{ marginTop: 6 }}>{title}</Strong>
      <T style={{ color: color.muted, marginTop: 4, fontSize: 14 }}>{sub}</T>
    </View>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <Notice tone="error" onRetry={onRetry}>{message}</Notice>;
}

/** Label / value pairs, like the back of a print. */
export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <View style={{ paddingHorizontal: space.xl }}>
      {rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v], i) => (
        <View key={k} style={[s.fact, i > 0 && { borderTopWidth: 1, borderTopColor: color.rule }]}>
          <Eyebrow style={{ width: 96 }}>{k.toUpperCase()}</Eyebrow>
          <View style={{ flex: 1 }}>{typeof v === "string" ? <T>{v}</T> : v}</View>
        </View>
      ))}
    </View>
  );
}

/** Rows with words on the left and an amount on the right, like an invoice. */
export function Lines({ rows }: { rows: { key: string; left: string; sub?: string; right: string; tone?: "muted" | "ok" }[] }) {
  return (
    <View style={{ paddingHorizontal: space.xl }}>
      {rows.map((r, i) => (
        <View key={r.key} style={[s.line, i > 0 && { borderTopWidth: 1, borderTopColor: color.rule }]}>
          <View style={{ flex: 1 }}>
            <T>{r.left}</T>
            {r.sub ? <T style={{ color: r.tone === "ok" ? color.ink : color.muted, fontSize: 14 }}>{r.sub}</T> : null}
          </View>
          <Mono style={{ fontSize: 15, color: r.tone === "muted" ? color.muted : color.ink }}>{r.right}</Mono>
        </View>
      ))}
    </View>
  );
}

/** Reload a screen's data when the photographer comes back to it. */
export function useReloadOnFocus(reload: () => void) {
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      reload();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );
}

// ---------------------------------------------------------------- confirm

/** Ask before anything that reaches a client or moves money. */
export function confirm(title: string, message: string, ok: string, destructive = false): Promise<boolean> {
  if (Platform.OS === "web") {
    const w = globalThis as unknown as { confirm?: (m: string) => boolean };
    return Promise.resolve(w.confirm ? w.confirm(`${title}\n\n${message}`) : true);
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: "Not now", style: "cancel", onPress: () => resolve(false) },
      { text: ok, style: destructive ? "destructive" : "default", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export function tell(title: string, message: string) {
  if (Platform.OS === "web") {
    const w = globalThis as unknown as { alert?: (m: string) => void };
    w.alert?.(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
}

// ---------------------------------------------------------------- tab bar

const TAB_LABEL: Record<string, string> = { Home: "HOME", Bookings: "BOOKINGS", Inbox: "INBOX", Money: "MONEY", More: "MORE" };

/** Mono capitals with the open tab underlined in red, as in the home design. */
export function StudioTabBar({ state, navigation, insets, descriptors }: BottomTabBarProps) {
  return (
    <View accessibilityRole="tablist" style={[s.tabBar, { paddingBottom: insets.bottom, height: 60 + insets.bottom }]}>
      {state.routes.map((route, index) => {
        const on = state.index === index;
        const label = TAB_LABEL[route.name] ?? route.name.toUpperCase();
        const badge = descriptors[route.key]?.options.tabBarBadge;
        const onPress = () => {
          const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
          if (!on && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={badge ? `${label}, ${badge} new` : label}
            onPress={onPress}
            style={s.tab}
          >
            <View style={[s.tabInner, on && s.tabOn]}>
              <Text style={[s.tabText, { color: on ? color.ink : color.muted, fontFamily: on ? font.monoMedium : font.mono }]}>{label}</Text>
              {badge ? <View style={s.dot} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------- contact picker

/**
 * Pick one of the studio's contacts. Needs the contacts read; until the server
 * has it, the form shows its own name and email fields instead.
 */
export function ContactPicker({ value, onChange, label = "Client" }: { value: Contact | null; onChange: (c: Contact | null) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [state, setState] = useState<{ loading: boolean; ready: boolean; items: Contact[]; error: string | null }>({ loading: false, ready: true, items: [], error: null });
  const load = useCallback(async () => {
    setState((x) => ({ ...x, loading: true, error: null }));
    try {
      const r = await api.contacts();
      setState({ loading: false, ready: r.ready, items: r.ready ? r.items : [], error: null });
    } catch (e) {
      setState({ loading: false, ready: true, items: [], error: e instanceof Error ? e.message : "Couldn't load contacts." });
    }
  }, []);
  useEffect(() => {
    if (open) load();
  }, [open, load]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return state.items.filter((c) => !t || c.name.toLowerCase().includes(t) || (c.email ?? "").toLowerCase().includes(t)).slice(0, 25);
  }, [q, state.items]);

  if (value) {
    return (
      <View style={{ marginBottom: space.lg }}>
        <Eyebrow style={{ marginBottom: 6 }}>{label.toUpperCase()}</Eyebrow>
        <View style={s.picked}>
          <View style={{ flex: 1 }}>
            <Strong>{value.name}</Strong>
            {value.email ? <T style={{ color: color.muted, fontSize: 14 }}>{value.email}</T> : null}
          </View>
          <Button kind="text" label="Change" onPress={() => { onChange(null); setOpen(true); }} />
        </View>
      </View>
    );
  }
  if (!open) {
    return <Button kind="outline" label={`Choose from your contacts`} onPress={() => setOpen(true)} style={{ marginBottom: space.lg }} />;
  }
  return (
    <View style={{ marginBottom: space.lg, borderWidth: 1, borderColor: color.rule }}>
      <View style={{ padding: space.md }}>
        <Field label="Search contacts" value={q} onChangeText={setQ} autoCapitalize="none" autoCorrect={false} placeholder="Name or email" />
      </View>
      {state.loading ? <T style={{ padding: space.md, color: color.muted }}>Loading contacts…</T> : null}
      {state.error ? <ErrorNote message={state.error} onRetry={load} /> : null}
      {!state.loading && !state.ready ? (
        <T style={{ padding: space.md, color: color.muted, fontSize: 14 }}>Your contact list arrives with the next Pixora server update. Type the client's details below instead.</T>
      ) : null}
      {state.ready && !state.loading && !state.error && shown.length === 0 ? <T style={{ padding: space.md, color: color.muted }}>{q ? "No contact matches." : "No contacts yet."}</T> : null}
      <ScrollView style={{ maxHeight: 280 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {shown.map((c, i) => (
          <View key={c.id}>
            {i > 0 ? <Divider /> : null}
            <Pressable accessibilityRole="button" accessibilityLabel={`Choose ${c.name}`} onPress={() => { onChange(c); setOpen(false); }} style={({ pressed }) => [s.pickRow, pressed && { backgroundColor: color.wash }]}>
              <Strong>{c.name}</Strong>
              {c.email ? <Mono>{c.email}</Mono> : null}
            </Pressable>
          </View>
        ))}
      </ScrollView>
      <Button kind="text" label="Close the list" onPress={() => setOpen(false)} style={{ alignSelf: "center" }} />
    </View>
  );
}

/** A week of days with arrows, like the edge of a contact sheet. */
export function WeekStrip({ anchor, selected, onSelect, onWeek, marks }: { anchor: Date; selected: string; onSelect: (key: string, date: Date) => void; onWeek: (delta: number) => void; marks?: Set<string> }) {
  const days = weekDays(anchor);
  const first = days[0].date;
  const last = days[6].date;
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const range = `${MON[first.getMonth()]} ${first.getDate()} – ${first.getMonth() === last.getMonth() ? "" : `${MON[last.getMonth()]} `}${last.getDate()}`;
  return (
    <View style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.rule }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.sm }}>
        <IconButtonFlip label="Previous week" onPress={() => onWeek(-1)} flip />
        <Eyebrow tone="ink" style={{ flex: 1, textAlign: "center" }}>{range}</Eyebrow>
        <IconButtonFlip label="Next week" onPress={() => onWeek(1)} />
      </View>
      <View style={{ flexDirection: "row", paddingHorizontal: space.sm, paddingBottom: space.sm }}>
        {days.map((d) => {
          const on = d.key === selected;
          return (
            <Pressable
              key={d.key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${d.date.toDateString()}${marks?.has(d.key) ? ", has sessions" : ""}${d.today ? ", today" : ""}`}
              onPress={() => onSelect(d.key, d.date)}
              style={[s.day, on && { backgroundColor: color.ink }]}
            >
              <Text style={[s.dayLetter, { color: on ? color.paper : color.muted }]}>{d.letter}</Text>
              <Text style={[s.dayNum, { color: on ? color.paper : color.ink }, d.today && !on && { textDecorationLine: "underline" }]}>{d.num}</Text>
              <View style={[s.mark, { backgroundColor: marks?.has(d.key) ? (on ? color.paper : color.pick) : "transparent" }]} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function IconButtonFlip({ label, onPress, flip }: { label: string; onPress: () => void; flip?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: color.wash }]}>
      <Icon name={flip ? "back" : "chevron"} size={20} />
    </Pressable>
  );
}

/** Horizontal choice chips (filters, stages, tips). */
export function Chips<K extends string>({ items, value, onChange, label }: { items: { key: K; label: string }[]; value: K | null; onChange: (k: K) => void; label: string }) {
  return (
    <View accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable
            key={it.key}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={it.label}
            onPress={() => onChange(it.key)}
            style={[s.chip, on && { backgroundColor: color.ink, borderColor: color.ink }]}
          >
            <Text style={[s.chipText, { color: on ? color.paper : color.ink }]}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const studioStyles = StyleSheet.create({
  pad: { paddingHorizontal: space.xl },
  actions: { paddingHorizontal: space.xl, gap: space.sm, marginTop: space.lg },
});

const s = StyleSheet.create({
  topBar: { height: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: space.sm, borderBottomWidth: 1, borderBottomColor: color.rule },
  iconBtn: { width: TAP, height: TAP, alignItems: "center", justifyContent: "center" },
  notYet: { marginHorizontal: space.xl, marginVertical: space.md, padding: space.lg, backgroundColor: color.wash },
  fact: { flexDirection: "row", paddingVertical: 12, gap: space.md, alignItems: "flex-start" },
  line: { flexDirection: "row", paddingVertical: 12, gap: space.md, alignItems: "flex-start", minHeight: TAP },
  tabBar: { flexDirection: "row", borderTopWidth: 1.5, borderTopColor: color.ink, backgroundColor: color.paper },
  tab: { flex: 1, minHeight: TAP, alignItems: "center", justifyContent: "center" },
  tabInner: { flexDirection: "row", alignItems: "center", paddingVertical: 6, borderBottomWidth: 2, borderBottomColor: "transparent", gap: 4 },
  tabOn: { borderBottomColor: color.pick },
  tabText: { fontSize: 11, letterSpacing: 0.66 },
  dot: { width: 6, height: 6, backgroundColor: color.pick },
  picked: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderColor: "#8A8A8A", paddingLeft: 12, minHeight: 56 },
  pickRow: { paddingHorizontal: space.md, paddingVertical: 10, minHeight: TAP + 8, justifyContent: "center" },
  day: { flex: 1, minHeight: 60, alignItems: "center", justifyContent: "center", gap: 2 },
  dayLetter: { fontFamily: font.mono, fontSize: 11 },
  dayNum: { fontFamily: font.bold, fontSize: 17 },
  mark: { width: 5, height: 5, marginTop: 2 },
  chip: { minHeight: TAP, paddingHorizontal: 14, justifyContent: "center", borderWidth: 1.5, borderColor: color.rule },
  chipText: { fontFamily: font.bold, fontSize: 14 },
});
