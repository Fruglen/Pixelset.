// Small pieces the gallery screens share: the top bar, icon buttons, the
// proof-sheet tile, the film mark, a bottom sheet and a short-lived message.
import { useEffect, useRef, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, font, space, TAP } from "../theme";
import { H2, Mono } from "../ui";
import { Icon, Path, Svg, type IconName } from "./icons";
import { frame } from "../lib/format";
import type { GalleryPhoto } from "../api/gallery";
import { isFilm } from "./logic";
import { media } from "./api";

export function IconButton({ name, label, onPress, tint = color.ink, disabled, size = 22 }: { name: IconName; label: string; onPress: () => void; tint?: string; disabled?: boolean; size?: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [s.iconBtn, { opacity: disabled ? 0.35 : pressed ? 0.55 : 1 }]}
    >
      <Icon name={name} size={size} tint={tint} />
    </Pressable>
  );
}

/** 56 px bar with a rule under it: back, a heavy title, and actions on the right. */
export function TopBar({ title, onBack, backLabel = "Back", right }: { title?: string; onBack?: () => void; backLabel?: string; right?: ReactNode }) {
  return (
    <View style={s.bar}>
      {onBack ? <IconButton name="back" label={backLabel} onPress={onBack} /> : <View style={{ width: space.md }} />}
      <Text accessibilityRole="header" numberOfLines={1} style={[s.barTitle, !onBack && { marginLeft: space.sm }]}>{title ?? ""}</Text>
      <View style={{ flexDirection: "row", gap: 2 }}>{right}</View>
    </View>
  );
}

/** A small play mark for films, drawn (no emoji). */
export function PlayMark({ seconds, big }: { seconds?: number | null; big?: boolean }) {
  const d = big ? 64 : 24;
  const time = seconds && seconds > 0 ? `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}` : null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }} pointerEvents="none">
      <View style={{ width: d, height: d, backgroundColor: color.ink, alignItems: "center", justifyContent: "center" }}>
        <Svg width={d * 0.5} height={d * 0.5} viewBox="0 0 24 24">
          <Path d="M8 5l11 7-11 7z" fill={color.paper} />
        </Svg>
      </View>
      {time && !big ? (
        <View style={{ height: d, paddingHorizontal: 5, backgroundColor: "rgba(17,17,17,0.72)", justifyContent: "center" }}>
          <Text style={{ fontFamily: font.mono, fontSize: 10, color: color.paper }}>{time}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** One frame on the proof sheet: 4:5 picture, frame number under it, red when picked. */
export function Tile({ photo, n, picked, width, onPress, onLongPress }: { photo: GalleryPhoto; n: number; picked: boolean; width: number; onPress: () => void; onLongPress?: () => void }) {
  const film = isFilm(photo);
  const src = media(photo.thumbUrl);
  const what = film ? "Film" : "Photo";
  const label = [`${what} ${frame(n)}`, photo.filename, picked ? "in your favorites" : null, film ? "opens in your browser" : null].filter(Boolean).join(", ");
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={onLongPress ? (picked ? "Press and hold to take it out of your favorites." : "Press and hold to add it to your favorites.") : undefined} onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [{ width, opacity: pressed ? 0.8 : 1 }]}>
      <View style={{ width, height: Math.round(width * 1.25), backgroundColor: color.placeholder }}>
        {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} recyclingKey={photo.id} cachePolicy="memory-disk" accessible={false} /> : null}
        {film ? (
          <View style={{ position: "absolute", left: 6, bottom: 6 }}>
            <PlayMark seconds={photo.durationSec} />
          </View>
        ) : null}
        {picked ? <View pointerEvents="none" style={s.pickRing} /> : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 3, marginTop: picked ? 6 : 4, minHeight: 14 }}>
        <Text style={[s.frameNo, picked && { color: color.pick, fontFamily: font.monoMedium }]}>{frame(n)}</Text>
        {picked ? <Icon name="heart-filled" size={11} tint={color.pick} /> : null}
      </View>
    </Pressable>
  );
}

/** A sheet that slides up from the bottom, with a title and a Cancel. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(17,17,17,0.4)" }]} />
        <View accessibilityViewIsModal style={[s.sheet, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: space.xl, paddingRight: space.sm, paddingTop: space.sm }}>
            <H2 style={{ flex: 1 }}>{title}</H2>
            <IconButton name="close" label="Close" onPress={onClose} />
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
}

/** A row in a sheet: big tap target, optional mono note on the right. */
export function SheetRow({ label, note, onPress, selected, icon, danger }: { label: string; note?: string; onPress: () => void; selected?: boolean; icon?: IconName; danger?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={note ? `${label}, ${note}` : label}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ pressed }) => [s.sheetRow, pressed && { backgroundColor: color.wash }]}
    >
      {icon ? <Icon name={icon} size={20} tint={danger ? color.pick : color.ink} /> : null}
      <Text style={[s.sheetLabel, danger && { color: color.pick }]}>{label}</Text>
      {note ? <Mono style={{ fontSize: 11 }}>{note.toUpperCase()}</Mono> : null}
      {selected ? <Icon name="check" size={20} /> : null}
    </Pressable>
  );
}

/** A short message over the bottom of the screen; it goes away by itself. */
export function Toast({ text, tone = "ink", onDone, action, onAction, style }: { text: string | null; tone?: "ink" | "pick"; onDone: () => void; action?: string; onAction?: () => void; style?: StyleProp<ViewStyle> }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!text) return;
    timer.current = setTimeout(onDone, action ? 6000 : 3500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [text, onDone, action]);
  if (!text) return null;
  return (
    <View accessibilityLiveRegion="polite" style={[s.toast, { backgroundColor: tone === "pick" ? color.pick : color.ink }, style]}>
      <Text style={s.toastText}>{text}</Text>
      {action && onAction ? (
        <Pressable accessibilityRole="button" accessibilityLabel={action} onPress={onAction} style={{ minHeight: TAP, justifyContent: "center", paddingHorizontal: space.sm }}>
          <Text style={[s.toastText, { fontFamily: font.bold, textDecorationLine: "underline" }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  iconBtn: { width: TAP, height: TAP, alignItems: "center", justifyContent: "center" },
  bar: { height: 56, flexDirection: "row", alignItems: "center", paddingRight: space.sm, borderBottomWidth: 1, borderBottomColor: color.rule, backgroundColor: color.paper },
  barTitle: { flex: 1, fontFamily: font.heavy, fontSize: 16, letterSpacing: -0.16, color: color.ink },
  frameNo: { fontFamily: font.mono, fontSize: 11, color: color.muted },
  pickRing: { position: "absolute", top: -4, left: -4, right: -4, bottom: -4, borderWidth: 2, borderColor: color.pick, borderRadius: 2 },
  sheet: { backgroundColor: color.paper, borderTopWidth: 1, borderColor: color.rule },
  sheetRow: { minHeight: 56, paddingHorizontal: space.xl, flexDirection: "row", alignItems: "center", gap: space.md, borderTopWidth: 1, borderTopColor: color.rule },
  sheetLabel: { flex: 1, fontFamily: font.bold, fontSize: 16, color: color.ink },
  toast: { position: "absolute", left: space.lg, right: space.lg, bottom: space.lg, minHeight: 48, paddingLeft: space.lg, paddingRight: space.sm, flexDirection: "row", alignItems: "center", gap: space.sm },
  toastText: { flex: 1, fontFamily: font.regular, fontSize: 15, color: color.paper },
});
