// "Your galleries": every gallery this phone has opened, newest first, and a
// field to open one from the link or code the photographer sent.
import { useCallback, useState } from "react";
import { Alert, FlatList, Keyboard, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { Image } from "expo-image";
import { color, space } from "../theme";
import { Button, Divider, Eyebrow, Field, Loading, Mono, SectionHead, Strong, T, Title } from "../ui";
import { ago } from "../lib/format";
import { typedTarget, type SavedGallery } from "./logic";
import { forgetGallery, loadSaved } from "./saved";
import { dropStore } from "./store";
import { media } from "./api";
import { IconButton } from "./parts";
import type { ScreenProps } from "./types";

export default function HomeScreen({ navigation }: ScreenProps<"Home">) {
  const [saved, setSaved] = useState<SavedGallery[] | null>(null);
  const [typed, setTyped] = useState("");
  const [typedError, setTypedError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadSaved().then((l) => alive && setSaved(l));
      return () => {
        alive = false;
      };
    }, [])
  );

  const open = () => {
    const t = typedTarget(typed);
    if (!t) {
      setTypedError("That doesn't look like a gallery link. Paste the whole link from your photographer's email, or just the code after /g/.");
      return;
    }
    setTypedError(null);
    setTyped("");
    Keyboard.dismiss();
    navigation.navigate("Gallery", { slug: t.slug });
    if (t.share) navigation.navigate("Favorites", { slug: t.slug, share: t.share });
  };

  const remove = (g: SavedGallery) => {
    Alert.alert(`Remove “${g.name}”?`, "It's only taken off this phone. You can open it again any time with its link.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          dropStore(g.slug);
          setSaved(await forgetGallery(g.slug));
        },
      },
    ]);
  };

  const header = (
    <View>
      <View style={{ paddingHorizontal: space.xl, paddingTop: 22, paddingBottom: space.lg }}>
        <Eyebrow>PIXORA GALLERY</Eyebrow>
        <Title size={42} style={{ marginTop: 8 }}>Your galleries</Title>
        <T style={{ color: color.muted, marginTop: 10 }}>Your photos from your photographer, kept on this phone.</T>
      </View>
      <View style={{ paddingHorizontal: space.xl, paddingTop: space.sm }}>
        <Field
          label="Open a gallery"
          placeholder="Paste the link or code"
          value={typed}
          onChangeText={(v) => {
            setTyped(v);
            if (typedError) setTypedError(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="go"
          onSubmitEditing={open}
          error={typedError}
          hint="It's in the email or message your photographer sent you."
        />
        <Button label="Open gallery" onPress={open} disabled={!typed.trim()} />
      </View>
      {saved && saved.length > 0 ? <SectionHead>{`OPENED ON THIS PHONE · ${saved.length}`}</SectionHead> : null}
    </View>
  );

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: color.paper }}>
      <FlatList
        data={saved ?? []}
        keyExtractor={(g) => g.slug}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        ItemSeparatorComponent={Divider}
        contentContainerStyle={{ paddingBottom: space.xxl }}
        ListEmptyComponent={
          saved === null ? (
            <Loading label="Loading your galleries" />
          ) : (
            <View style={s.empty}>
              <Strong>No galleries yet</Strong>
              <T style={{ color: color.muted, marginTop: 6 }}>
                When you open a gallery link on this phone, it shows up here so you can come back to it in one tap.
              </T>
            </View>
          )
        }
        renderItem={({ item }) => <SavedRow g={item} onOpen={() => navigation.navigate("Gallery", { slug: item.slug })} onRemove={() => remove(item)} />}
      />
    </SafeAreaView>
  );
}

function SavedRow({ g, onOpen, onRemove }: { g: SavedGallery; onOpen: () => void; onRemove: () => void }) {
  const cover = media(g.cover);
  const when = Date.parse(g.lastOpened) > 0 ? `OPENED ${ago(g.lastOpened).toUpperCase()}` : null;
  return (
    <View style={s.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[g.name, g.studio, when?.toLowerCase()].filter(Boolean).join(", ")}
        accessibilityHint="Opens the gallery. Long press to remove it from this phone."
        onPress={onOpen}
        onLongPress={onRemove}
        style={({ pressed }) => [s.rowMain, pressed && { backgroundColor: color.wash }]}
      >
        <View style={s.thumb}>{cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /> : null}</View>
        <View style={{ flex: 1 }}>
          <Strong numberOfLines={2}>{g.name}</Strong>
          {g.studio ? <T numberOfLines={1} style={{ color: color.muted, fontSize: 14, marginTop: 2 }}>{g.studio}</T> : null}
          {when ? <Mono style={{ marginTop: 4, fontSize: 11 }}>{when}</Mono> : null}
        </View>
      </Pressable>
      <IconButton name="close" label={`Remove ${g.name} from this phone`} onPress={onRemove} tint={color.muted} size={20} />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingRight: space.sm },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: space.md, paddingLeft: space.xl, minHeight: 84 },
  thumb: { width: 48, height: 60, backgroundColor: color.placeholder },
  empty: { marginHorizontal: space.xl, marginTop: space.xl, paddingVertical: space.xl, borderTopWidth: 1, borderTopColor: color.rule },
});
