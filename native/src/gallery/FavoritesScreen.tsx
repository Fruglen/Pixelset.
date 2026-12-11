// The visitor's favorites lists with their photos, or one list someone shared.
// Photos can be taken out of a list that hasn't been sent to the photographer.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { color, font, space } from "../theme";
import { Button, Empty, Eyebrow, Loading, Notice, Pill, SectionHead, T, Title, useLoad } from "../ui";
import { frame } from "../lib/format";
import type { FavoriteList, FavoritePhoto } from "../api/gallery";
import { api, media, useGallery } from "./api";
import { pickedLabel } from "./logic";
import { IconButton, Toast, TopBar } from "./parts";
import type { Note } from "./actions";
import type { ScreenProps } from "./types";

const SIDE = 16;
const GAP = 8;

export default function FavoritesScreen({ navigation, route }: ScreenProps<"Favorites">) {
  const { slug, share } = route.params;
  const [state, store] = useGallery(slug);
  const [note, setNote] = useState<Note>(null);
  const [pulling, setPulling] = useState(false);
  const { width } = useWindowDimensions();
  const tileW = Math.floor((Math.min(width, 700) - SIDE * 2 - GAP * 2) / 3);

  // A shared list is read on its own; the visitor's own lists live in the gallery state.
  const sharedLoad = useLoad(() => (share ? api.favorites(slug, { share }) : Promise.resolve(null)), [slug, share]);

  useEffect(() => {
    if (share) return;
    const st = store.get();
    if (st.status === "idle") store.open();
    else if (st.fav.status === "idle" || st.fav.status === "error") store.loadFavorites();
  }, [store, share]);

  useEffect(() => {
    if (!share && state.gallery?.downloadEnabled && state.downloads.status === "idle") store.loadDownloads();
  }, [share, state.gallery?.downloadEnabled, state.downloads.status, store]);

  // Frame numbers for photos already loaded in the grid.
  const frames = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of Object.values(state.feeds)) f.photos.forEach((p, i) => m.set(p.id, i + 1));
    return m;
  }, [state.feeds]);

  const remove = async (list: FavoriteList, p: FavoritePhoto) => {
    const r = await store.toggleInList(list.id, p);
    if (r.ok) {
      setNote({
        text: `Removed from “${list.name}”`,
        action: "Undo",
        onAction: () => store.toggleInList(list.id, p).catch(() => undefined),
      });
    } else if ("need" in r) {
      navigation.navigate("Identify", { slug, why: "favorites", start: r.need });
    } else setNote({ text: r.error, tone: "pick" });
  };

  const refresh = async () => {
    setPulling(true);
    if (share) await sharedLoad.refresh();
    else await store.loadFavorites();
    setPulling(false);
  };

  const g = state.gallery;
  const info = state.downloads.info;
  const canZipList = !share && !!info?.enabled;
  const lists: FavoriteList[] | null = share ? sharedLoad.data?.lists ?? null : state.fav.status === "ready" ? state.fav.lists : null;
  const hasPhotos = !!lists?.some((l) => l.photos.length > 0);

  let body: ReactNode;
  if (share) {
    if (sharedLoad.loading) body = <Loading label="Opening the list" />;
    else if (sharedLoad.error)
      body = (
        <>
          <Notice tone="error" onRetry={sharedLoad.reload}>{sharedLoad.error}</Notice>
          <Button label="Open the gallery" kind="outline" style={s.wide} onPress={() => navigation.navigate("Gallery", { slug })} />
        </>
      );
  } else if (state.status === "gate") {
    body = <Empty title="Open the gallery first" sub="This gallery needs a step before your favorites can show." action="Go to the gallery" onAction={() => navigation.navigate("Gallery", { slug })} />;
  } else if (state.fav.status === "loading" || state.fav.status === "idle") {
    body = <Loading label="Loading your favorites" />;
  } else if (state.fav.status === "needs-email") {
    body = (
      <Empty
        title="Add your email to keep favorites"
        sub="Your picks are saved under your email, so they're here when you come back."
        action="Add your email"
        onAction={() => navigation.navigate("Identify", { slug, why: "favorites", start: "email" })}
      />
    );
  } else if (state.fav.status === "needs-verify") {
    body = (
      <Empty
        title="Confirm your email"
        sub="This email already has favorites in this gallery. Enter the code we email you to open them."
        action="Get a code"
        onAction={() => navigation.navigate("Identify", { slug, why: "favorites", start: "verify" })}
      />
    );
  } else if (state.fav.status === "off") {
    body = <Empty title="Favorites are turned off" sub="Your photographer hasn't turned on favorites for this gallery." action="Back to the gallery" onAction={() => navigation.goBack()} />;
  } else if (state.fav.status === "error") {
    body = <Notice tone="error" onRetry={() => store.loadFavorites()}>{state.fav.error ?? "Your favorites didn't load."}</Notice>;
  }

  if (!body && lists && !hasPhotos) {
    body = (
      <Empty
        title={share ? "This list is empty" : "No favorites yet"}
        sub={share ? "Nothing has been picked in this list yet." : "Open any photo and tap the heart. Your picks show up here."}
        action="Back to the gallery"
        onAction={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("Gallery", { slug }))}
      />
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: color.paper }}>
      <TopBar title={g?.studio ?? "Favorites"} onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("Gallery", { slug }))} />
      <ScrollView contentContainerStyle={{ paddingBottom: 48 }} refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={color.ink} />}>
        <View style={{ paddingHorizontal: space.xl, paddingTop: 22, paddingBottom: 10 }}>
          <Eyebrow>{g ? `FAVORITES · ${g.name.toUpperCase()}` : "FAVORITES"}</Eyebrow>
          <Title style={{ marginTop: 8 }}>{share ? "Shared favorites" : "Your favorites"}</Title>
          {!share && g?.signedInAs && state.fav.status === "ready" ? <T style={{ color: color.muted, marginTop: 8, fontSize: 14 }}>{`Saved under ${g.signedInAs}`}</T> : null}
        </View>
        {body ??
          lists!.map((l) => {
            const editable = !share && !l.submittedAt && !l.shared;
            return (
              <View key={l.id} style={{ marginBottom: space.lg }}>
                <SectionHead tone="pick">{`${l.name.toUpperCase()} · ${pickedLabel(l)}`}</SectionHead>
                <View style={{ paddingHorizontal: space.xl, gap: 8, marginBottom: space.md }}>
                  {l.submittedAt ? <Pill label="Sent to your photographer" tone="ok" /> : null}
                  {l.instructions ? <T style={{ color: color.muted, fontSize: 14 }}>{l.instructions}</T> : null}
                  {l.submittedAt && !share ? <T style={{ color: color.muted, fontSize: 14 }}>This list was sent. Ask your photographer to reopen it if you want to change it.</T> : null}
                </View>
                {l.photos.length === 0 ? (
                  <T style={{ color: color.muted, paddingHorizontal: space.xl }}>No photos in this list yet.</T>
                ) : (
                  <View style={s.grid}>
                    {l.photos.map((p) => (
                      <FavTile key={p.id} p={p} width={tileW} n={frames.get(p.id)} busy={state.fav.busy.includes(p.id)} onRemove={editable ? () => remove(l, p) : undefined} />
                    ))}
                  </View>
                )}
                {canZipList && l.photos.length > 0 ? (
                  <Button label="Download this list" kind="outline" style={s.wide} onPress={() => navigation.navigate("Downloads", { slug, listId: l.id })} />
                ) : null}
              </View>
            );
          })}
      </ScrollView>
      <Toast text={note?.text ?? null} tone={note?.tone} action={note?.action} onAction={note?.onAction ? () => { setNote(null); note.onAction!(); } : undefined} onDone={() => setNote(null)} />
    </SafeAreaView>
  );
}

function FavTile({ p, width, n, onRemove, busy }: { p: FavoritePhoto; width: number; n?: number; onRemove?: () => void; busy?: boolean }) {
  const src = media(p.thumbUrl);
  const label = n ? frame(n) : p.filename ?? "PHOTO";
  return (
    <View style={{ width, opacity: busy ? 0.5 : 1 }} accessible={!onRemove} accessibilityLabel={`Photo ${label}`}>
      <View style={{ width, height: Math.round(width * 1.25), backgroundColor: color.placeholder }}>
        {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /> : (
          <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
            <Text style={s.frameNo}>FILM</Text>
          </View>
        )}
        {onRemove ? (
          <View style={{ position: "absolute", top: 0, right: 0, backgroundColor: "rgba(255,255,255,0.88)" }}>
            <IconButton name="close" label={`Remove photo ${label} from this list`} onPress={onRemove} disabled={busy} size={18} />
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={[s.frameNo, { marginTop: 4, color: color.pick }]}>{label}</Text>
      {p.note ? <T numberOfLines={2} style={{ fontSize: 12, color: color.muted, marginTop: 2 }}>{p.note}</T> : null}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: GAP, rowGap: 12, paddingHorizontal: SIDE },
  frameNo: { fontFamily: font.mono, fontSize: 11, color: color.muted },
  wide: { marginHorizontal: space.xl, marginTop: space.lg },
});
