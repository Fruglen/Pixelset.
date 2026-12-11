// The gallery, laid out like a proof sheet: studio bar, date stamp, big title,
// frame count with the picks in red, Download all / Pick favorites, the sets
// as a mono strip, and a three-column grid of 4:5 frames with numbers.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { color, font, space } from "../theme";
import { Button, Empty, Eyebrow, Loading, Notice, Strip, T, Title } from "../ui";
import { Icon } from "./icons";
import type { GalleryPhoto } from "../api/gallery";
import { useGallery } from "./api";
import { activeList, eventDay, framesLabel, isFilm, pickedIds, pickedLabel } from "./logic";
import { forgetGallery, rememberGallery } from "./saved";
import { dropStore } from "./store";
import { GateView } from "./Gate";
import { IconButton, Sheet, SheetRow, Tile, Toast, TopBar } from "./parts";
import { openFilm, shareGallery, useHeart } from "./actions";
import type { ScreenProps } from "./types";

const SIDE = 16;
const GAP = 8;

export default function GalleryScreen({ navigation, route }: ScreenProps<"Gallery">) {
  const { slug } = route.params;
  const [state, store] = useGallery(slug);
  const { heart, note, setNote, clear } = useHeart(slug, navigation);
  const [menu, setMenu] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [hint, setHint] = useState(false);
  const { width } = useWindowDimensions();
  const tileW = Math.floor((Math.min(width, 700) - SIDE * 2 - GAP * 2) / 3);

  useEffect(() => {
    const st = store.get().status;
    if (st === "idle" || st === "error" || st === "missing") store.open();
  }, [store]);

  const g = state.gallery;
  const setId = state.activeSet;
  const feed = setId ? state.feeds[setId] : undefined;
  const photos = feed?.photos ?? [];
  const firstSet = state.sets[0]?.id;
  const cover = (firstSet && state.feeds[firstSet]?.photos.find((p) => p.thumbUrl)?.thumbUrl) || null;

  // Keep this gallery on "Your galleries", with a cover once one has loaded.
  useEffect(() => {
    if (state.status === "ready" && g) rememberGallery({ slug, name: g.name, studio: g.studio, cover, locked: state.usedPassword || undefined }).catch(() => undefined);
  }, [state.status, g?.name, g?.studio, cover, slug, state.usedPassword]);

  // Downloads info decides whether "Download all" shows.
  useEffect(() => {
    if (state.status === "ready" && g?.downloadEnabled && state.downloads.status === "idle") store.loadDownloads();
  }, [state.status, g?.downloadEnabled, state.downloads.status, store]);

  const picked = useMemo(() => pickedIds(state.fav.lists), [state.fav.lists]);
  const goHome = useCallback(() => (navigation.canGoBack() ? navigation.popToTop() : navigation.replace("Home")), [navigation]);
  const remove = useCallback(async () => {
    dropStore(slug);
    await forgetGallery(slug);
    goHome();
  }, [slug, goHome]);

  const openPhoto = (p: GalleryPhoto, index: number) => {
    if (isFilm(p)) return openFilm(slug, p, (text) => setNote({ text, tone: "pick" }));
    if (setId) navigation.navigate("Viewer", { slug, setId, index });
  };

  const pickFavorites = () => {
    if (!g) return;
    if (state.fav.status === "needs-email" || state.fav.status === "needs-verify") {
      navigation.navigate("Identify", { slug, why: "favorites", start: state.fav.status === "needs-verify" ? "verify" : "email" });
      return;
    }
    if (picked.size > 0) navigation.navigate("Favorites", { slug });
    else setHint(true);
  };

  const refresh = async () => {
    setPulling(true);
    await store.refresh();
    setPulling(false);
  };

  if (state.status === "idle" || state.status === "loading") {
    return (
      <SafeAreaView edges={["top"]} style={s.screen}>
        <TopBar onBack={goHome} backLabel="Your galleries" />
        <Loading label="Opening gallery" />
      </SafeAreaView>
    );
  }

  if (state.status !== "ready" || !g) {
    return (
      <SafeAreaView edges={["top"]} style={s.screen}>
        <TopBar onBack={goHome} backLabel="Your galleries" />
        <GateView state={state} store={store} onHome={goHome} onRemove={remove} />
      </SafeAreaView>
    );
  }

  const showDownload = g.downloadEnabled && state.downloads.info?.enabled !== false;
  const day = eventDay(g.eventDate);
  const list = activeList(state.fav.lists);
  const setName = state.sets.find((x) => x.id === setId)?.name;
  const description = state.sets.find((x) => x.id === setId)?.description;

  const header = (
    <View>
      <View style={{ paddingHorizontal: space.xl, paddingTop: 22, paddingBottom: 18 }}>
        <Eyebrow>{day ? `GALLERY · ${day}` : "GALLERY"}</Eyebrow>
        <Title size={42} style={{ marginTop: 8, lineHeight: 44 }}>{g.name}</Title>
        <Text style={s.counts} accessibilityLabel={`${framesLabel(photos.length, !!feed?.nextCursor).toLowerCase()}${state.fav.status === "ready" ? `, ${pickedLabel(list).toLowerCase()}` : ""}`}>
          {feed?.status === "loading" ? "COUNTING FRAMES…" : framesLabel(photos.length, !!feed?.nextCursor)}
          {g.favoritesEnabled && state.fav.status === "ready" ? (
            <>
              {" · "}
              <Text style={{ color: color.pick }}>{pickedLabel(list)}</Text>
            </>
          ) : null}
        </Text>
        {showDownload || g.favoritesEnabled ? (
          <View style={{ flexDirection: "row", gap: 10, marginTop: 18 }}>
            {showDownload ? (
              <Button label="Download all" icon={<Icon name="download" size={20} tint={color.paper} strokeWidth={2} />} style={{ flex: 1 }} onPress={() => navigation.navigate("Downloads", { slug })} />
            ) : null}
            {g.favoritesEnabled ? (
              <Button label={picked.size > 0 ? "Your favorites" : "Pick favorites"} kind="outline" style={{ flex: 1 }} onPress={pickFavorites} />
            ) : null}
          </View>
        ) : null}
        {hint ? (
          <View style={{ marginTop: space.md, marginHorizontal: -space.xl }}>
            <Notice>Open any photo and tap the heart to pick it. You can also press and hold a photo here.</Notice>
          </View>
        ) : null}
        {state.error ? (
          <View style={{ marginTop: space.md, marginHorizontal: -space.xl }}>
            <Notice tone="error" onRetry={refresh}>{state.error}</Notice>
          </View>
        ) : null}
      </View>
      {state.sets.length > 1 && setId ? (
        <Strip label="Gallery sets" items={state.sets.map((x) => ({ key: x.id, label: x.name }))} value={setId} onChange={(k) => store.selectSet(k)} />
      ) : (
        <View style={{ height: 1, backgroundColor: color.rule }} />
      )}
      {description ? <T style={{ color: color.muted, fontSize: 14, paddingHorizontal: space.xl, paddingTop: space.md }}>{description}</T> : null}
      <View style={{ height: 14 }} />
    </View>
  );

  const footer = !feed ? null : feed.status === "more" ? (
    <View style={{ paddingVertical: space.xl }}>
      <ActivityIndicator color={color.ink} accessibilityLabel="Loading more photos" />
    </View>
  ) : feed.status === "error" && photos.length > 0 ? (
    <Notice tone="error" onRetry={() => store.loadMore(setId!)}>{feed.error ?? "More photos didn't load."}</Notice>
  ) : photos.length > 0 && !feed.nextCursor ? (
    <Text style={s.end}>{`END OF ${(setName ?? "SET").toUpperCase()} · ${framesLabel(photos.length, false)}`}</Text>
  ) : null;

  const empty =
    state.sets.length === 0 ? (
      <Empty title="No photos yet" sub="Your photographer hasn't added any photos to this gallery yet. Pull down to check again." />
    ) : !feed || feed.status === "loading" ? (
      <Loading label="Loading photos" />
    ) : feed.status === "error" ? (
      <Notice tone="error" onRetry={() => store.loadSet(setId!)}>{feed.error ?? "The photos didn't load."}</Notice>
    ) : (
      <Empty title="Nothing in this set yet" sub="Your photographer hasn't added photos here yet. Try another set, or pull down to check again." />
    );

  return (
    <SafeAreaView edges={["top"]} style={s.screen}>
      <TopBar
        title={g.studio}
        onBack={goHome}
        backLabel="Your galleries"
        right={
          <>
            <IconButton name="share" label="Share gallery" onPress={() => shareGallery(slug, g.name)} />
            <IconButton name="menu" label="Menu" onPress={() => setMenu(true)} />
          </>
        }
      />
      <FlatList
        key={`grid-${tileW}`}
        data={photos}
        keyExtractor={(p) => p.id}
        numColumns={3}
        ListHeaderComponent={header}
        ListFooterComponent={footer ?? undefined}
        ListEmptyComponent={empty}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: SIDE }}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        contentContainerStyle={{ paddingBottom: 40 }}
        renderItem={({ item, index }) => (
          <Tile
            photo={item}
            n={index + 1}
            width={tileW}
            picked={picked.has(item.id)}
            onPress={() => openPhoto(item, index)}
            onLongPress={g.favoritesEnabled ? () => heart(item) : undefined}
          />
        )}
        onEndReached={() => setId && store.loadMore(setId)}
        onEndReachedThreshold={0.6}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={color.ink} />}
        initialNumToRender={15}
        windowSize={9}
      />
      <Toast text={note?.text ?? null} tone={note?.tone} onDone={clear} />
      <Sheet open={menu} title={g.name} onClose={() => setMenu(false)}>
        {g.favoritesEnabled ? (
          <SheetRow
            icon="heart"
            label="Your favorites"
            note={state.fav.status === "ready" ? pickedLabel(list) : undefined}
            onPress={() => {
              setMenu(false);
              if (state.fav.status === "needs-email" || state.fav.status === "needs-verify") pickFavorites();
              else navigation.navigate("Favorites", { slug });
            }}
          />
        ) : null}
        {showDownload ? (
          <SheetRow
            icon="download"
            label="Downloads"
            onPress={() => {
              setMenu(false);
              navigation.navigate("Downloads", { slug });
            }}
          />
        ) : null}
        <SheetRow
          icon="share"
          label="Share gallery link"
          onPress={() => {
            setMenu(false);
            shareGallery(slug, g.name);
          }}
        />
        <SheetRow
          icon="images"
          label="Your galleries"
          onPress={() => {
            setMenu(false);
            goHome();
          }}
        />
      </Sheet>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  counts: { marginTop: 10, fontFamily: font.mono, fontSize: 12, letterSpacing: 0.72, color: color.muted },
  end: { textAlign: "center", fontFamily: font.mono, fontSize: 11, letterSpacing: 0.66, color: color.muted, paddingVertical: 28 },
});
