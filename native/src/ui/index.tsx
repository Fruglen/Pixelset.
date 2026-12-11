import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { color, font, space, TAP } from "../theme";

// The Contact Sheet kit: every screen in both apps is built from these.

export function Screen({ children, scroll = true, refreshing, onRefresh, style, edges = ["top"] }: {
  children: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  style?: StyleProp<ViewStyle>;
  edges?: ("top" | "bottom" | "left" | "right")[];
}) {
  return (
    <SafeAreaView edges={edges} style={[s.screen, style]}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={{ paddingBottom: space.xxl }}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={color.ink} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </SafeAreaView>
  );
}

export function T({ style, ...p }: React.ComponentProps<typeof Text>) {
  return <Text {...p} style={[s.body, style]} />;
}
export function Strong({ style, ...p }: React.ComponentProps<typeof Text>) {
  return <Text {...p} style={[s.strong, style]} />;
}
export function Mono({ style, ...p }: React.ComponentProps<typeof Text>) {
  return <Text {...p} style={[s.mono, style]} />;
}
/** Mono capitals, like the stamp on a proof sheet. */
export function Eyebrow({ children, tone = "muted", style }: { children: React.ReactNode; tone?: "muted" | "pick" | "ink"; style?: StyleProp<TextStyle> }) {
  return <Text accessibilityRole="text" style={[s.eyebrow, { color: tone === "pick" ? color.pick : tone === "ink" ? color.ink : color.muted }, style]}>{children}</Text>;
}
export function Title({ children, size = 34, style }: { children: React.ReactNode; size?: number; style?: StyleProp<TextStyle> }) {
  return <Text accessibilityRole="header" style={[s.title, { fontSize: size, lineHeight: size * 1.05 }, style]}>{children}</Text>;
}
export function H2({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text accessibilityRole="header" style={[s.h2, style]}>{children}</Text>;
}

export function Hero({ eyebrow, title, sub, right, children }: { eyebrow?: string; title: string; sub?: React.ReactNode; right?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <View style={s.hero}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: space.md }}>
        <View style={{ flex: 1 }}>
          {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
          <Title style={{ marginTop: eyebrow ? 6 : 0 }}>{title}</Title>
        </View>
        {right}
      </View>
      {sub ? <View style={{ marginTop: 10 }}>{typeof sub === "string" ? <Eyebrow>{sub}</Eyebrow> : sub}</View> : null}
      {children ? <View style={{ marginTop: 18 }}>{children}</View> : null}
    </View>
  );
}

type ButtonProps = Omit<PressableProps, "children" | "style"> & {
  label: string;
  kind?: "solid" | "outline" | "text" | "danger";
  busy?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
};
export function Button({ label, kind = "solid", busy, icon, style, small, disabled, ...p }: ButtonProps) {
  const off = disabled || busy;
  const solid = kind === "solid" || kind === "danger";
  const bg = kind === "solid" ? color.ink : kind === "danger" ? color.pick : "transparent";
  const fg = solid ? color.paper : kind === "text" ? color.ink : color.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      hitSlop={kind === "text" ? 8 : 0}
      style={({ pressed }) => [
        s.btn,
        { height: small ? TAP : 48, backgroundColor: bg, opacity: off ? 0.45 : pressed ? 0.8 : 1, paddingHorizontal: small ? 14 : 18 },
        kind === "outline" && s.btnOutline,
        kind === "text" && { paddingHorizontal: 0, height: TAP },
        style,
      ]}
      {...p}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon}
      <Text style={[s.btnText, { color: fg, fontSize: small ? 14 : 15 }, kind === "text" && { textDecorationLine: "underline" }]}>{label}</Text>
    </Pressable>
  );
}

/** A list row with a frame number, like the design's "Needs you" list. */
export function Row({ n, title, sub, right, onPress, last, tone, accessibilityLabel, children }: {
  n?: string | number;
  title: string;
  sub?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  last?: boolean;
  tone?: "pick";
  accessibilityLabel?: string;
  children?: React.ReactNode;
}) {
  const body = (
    <>
      {n !== undefined ? <Mono style={{ width: 28, color: tone === "pick" ? color.pick : color.muted, fontSize: 12 }}>{typeof n === "number" ? String(n).padStart(2, "0") : n}</Mono> : null}
      <View style={{ flex: 1 }}>
        <Strong numberOfLines={2}>{title}</Strong>
        {sub ? <T style={{ color: color.muted, fontSize: 14, marginTop: 2 }} numberOfLines={2}>{sub}</T> : null}
        {children}
      </View>
      {right}
    </>
  );
  const style = [s.row, last ? null : s.rule];
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? [title, sub].filter(Boolean).join(", ")} onPress={onPress} style={({ pressed }) => [style, pressed && { backgroundColor: color.wash }]}>
      {body}
    </Pressable>
  );
}

export function SectionHead({ children, tone, action, onAction }: { children: string; tone?: "pick"; action?: string; onAction?: () => void }) {
  return (
    <View style={s.sectionHead}>
      <Eyebrow tone={tone === "pick" ? "pick" : "ink"}>{children}</Eyebrow>
      {action && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={12} style={{ minHeight: TAP, justifyContent: "center" }}>
          <Eyebrow tone="ink" style={{ textDecorationLine: "underline" }}>{action}</Eyebrow>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Field({ label, hint, error, style, ref, ...p }: TextInputProps & { label: string; hint?: string; error?: string | null; ref?: React.Ref<TextInputInstance> }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ marginBottom: space.lg }}>
      <Eyebrow style={{ marginBottom: 6 }}>{label.toUpperCase()}</Eyebrow>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor="#767676"
        {...p}
        onFocus={(e) => { setFocus(true); p.onFocus?.(e); }}
        onBlur={(e) => { setFocus(false); p.onBlur?.(e); }}
        style={[s.input, p.multiline && { height: 120, paddingTop: 12, textAlignVertical: "top" }, focus && { borderColor: color.ink, borderWidth: 2 }, error ? { borderColor: color.pick } : null, style]}
      />
      {error ? <T style={{ color: color.pick, fontSize: 13, marginTop: 6 }}>{error}</T> : hint ? <T style={{ color: color.muted, fontSize: 13, marginTop: 6 }}>{hint}</T> : null}
    </View>
  );
}

export function Notice({ children, tone = "info", onRetry }: { children: React.ReactNode; tone?: "info" | "error" | "ok"; onRetry?: () => void }) {
  const c = tone === "error" ? color.pick : tone === "ok" ? color.ok : color.ink;
  return (
    <View accessibilityLiveRegion="polite" style={[s.notice, { borderColor: c }]}>
      <T style={{ color: c, flex: 1, fontSize: 14 }}>{children}</T>
      {onRetry ? <Button kind="text" label="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <View style={s.center} accessibilityLabel={label}>
      <ActivityIndicator color={color.ink} />
      <Eyebrow style={{ marginTop: 10 }}>{label.toUpperCase()}</Eyebrow>
    </View>
  );
}

export function Empty({ title, sub, action, onAction }: { title: string; sub?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={[s.center, { paddingHorizontal: space.xl }]}>
      <Strong style={{ textAlign: "center" }}>{title}</Strong>
      {sub ? <T style={{ color: color.muted, textAlign: "center", marginTop: 6 }}>{sub}</T> : null}
      {action && onAction ? <Button label={action} kind="outline" style={{ marginTop: space.lg }} onPress={onAction} /> : null}
    </View>
  );
}

/** Mono tab strip with an ink underline on the open tab (sets, filters). */
export function Strip<K extends string>({ items, value, onChange, label }: { items: { key: K; label: string }[]; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label} style={s.strip} contentContainerStyle={{ paddingHorizontal: space.xl, gap: space.xl }}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable key={it.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(it.key)} style={[s.stripItem, on && { borderBottomColor: color.ink }]}>
            <Text style={[s.eyebrow, { color: on ? color.ink : color.muted, fontFamily: on ? font.monoMedium : font.mono }]}>{it.label.toUpperCase()}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Pill({ label, tone = "ink" }: { label: string; tone?: "ink" | "pick" | "muted" | "ok" }) {
  const c = tone === "pick" ? color.pick : tone === "ok" ? color.ok : tone === "muted" ? color.muted : color.ink;
  return (
    <View style={{ borderWidth: 1, borderColor: c, paddingHorizontal: 6, paddingVertical: 2, alignSelf: "flex-start" }}>
      <Text style={[s.eyebrow, { color: c, fontSize: 10 }]}>{label.toUpperCase()}</Text>
    </View>
  );
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: color.rule }} />;
}

/** Load data for a screen, with pull-to-refresh and a retry. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  const run = useCallback(async (soft = false) => {
    soft ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const d = await load();
      if (alive.current) setData(d);
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      if (alive.current) { setLoading(false); setRefreshing(false); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    alive.current = true;
    run();
    return () => { alive.current = false; };
  }, [run]);
  return { data, setData, error, loading, refreshing, reload: () => run(false), refresh: () => run(true) };
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  body: { fontFamily: font.regular, fontSize: 16, color: color.ink },
  strong: { fontFamily: font.bold, fontSize: 16, color: color.ink },
  mono: { fontFamily: font.mono, fontSize: 12, color: color.muted },
  eyebrow: { fontFamily: font.mono, fontSize: 12, letterSpacing: 0.72 },
  title: { fontFamily: font.heavy, color: color.ink, letterSpacing: -1 },
  h2: { fontFamily: font.heavy, fontSize: 22, color: color.ink, letterSpacing: -0.4 },
  hero: { paddingHorizontal: space.xl, paddingTop: 22, paddingBottom: 18 },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  btnOutline: { borderWidth: 1.5, borderColor: color.ink },
  btnText: { fontFamily: font.bold },
  row: { minHeight: 64, paddingVertical: 10, paddingHorizontal: space.xl, flexDirection: "row", alignItems: "center", gap: 14 },
  rule: { borderBottomWidth: 1, borderBottomColor: color.rule },
  sectionHead: { paddingHorizontal: space.xl, paddingTop: 18, paddingBottom: 4, flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: TAP },
  input: { height: 48, borderWidth: 1.5, borderColor: "#8A8A8A", paddingHorizontal: 12, fontFamily: font.regular, fontSize: 16, color: color.ink, backgroundColor: color.paper },
  notice: { marginHorizontal: space.xl, marginVertical: space.md, borderLeftWidth: 0, borderWidth: 1.5, padding: space.md, flexDirection: "row", alignItems: "center", gap: space.sm },
  center: { paddingVertical: 48, alignItems: "center", justifyContent: "center" },
  strip: { flexGrow: 0, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.rule },
  stripItem: { height: TAP, justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
});
