// One photo at a time, full screen on white paper. Swipe left and right through
// the set; heart it, download it, or share the gallery link.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { color, font, space } from "../theme";
import { Button, Empty, Field, Mono, T } from "../ui";
import { Icon, type IconName } from "./icons";
import { frame } from "../lib/format";
import { gateReason, type GalleryPhoto } from "../api/gallery";
import { ApiError } from "../api/http";
import { useGallery, api, media } from "./api";
import { framesLabel, isFilm, photoDownload, pickedIds } from "./logic";
import { IconButton, PlayMark, Sheet, SheetRow, Toast } from "./parts";
import { openFilm, shareGallery, useHeart } from "./actions";
import { canGoToPhotos, fetchToCache, saveToPhotos, shareFile } from "./save";
import Zoomable from "./Zoomable";
import type { ScreenProps } from "./types";

export default function ViewerScreen({ navigation, route }: ScreenProps<"Viewer">) {
  const { slug, setId } = route.params;
  const [state, store] = useGallery(slug);
  const { heart, note, setNote, clear } = useHeart(slug, navigation);
  const { width } = useWindowDimensions();
  const feed = state.feeds[setId];
  const photos = feed?.photos ?? [];
  const [index, setIndex] = useState(Math.min(route.params.index, Math.max(0, photos.length - 1)));
  const pager = useRef<FlatList<GalleryPhoto>>(null);
  // Pinch to zoom: while a photo is zoomed, swiping moves the photo, not the frame.
  const [zoomed, setZoomed] = useState(false);
  const [pageHeight, setPageHeight] = useState(0);
  const picked = useMemo(() => pickedIds(state.fav.lists), [state.fav.lists]);
  const current = photos[index];
  const g = state.gallery;

  // Download steps: size, then PIN, then the file.
  const [sizeFor, setSizeFor] = useState<GalleryPhoto | null>(null);
  const [pinFor, setPinFor] = useState<{ photo: GalleryPhoto; size: string; error?: string } | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const chosenSize = useRef<string | null>(null);

  useEffect(() => {
    if (g?.downloadEnabled && state.downloads.status === "idle") store.loadDownloads();
  }, [g?.downloadEnabled, state.downloads.status, store]);

  // Keep the next page coming as the visitor nears the end of what's loaded.
  useEffect(() => {
    if (photos.length && index >= photos.length - 4) store.loadMore(setId);
  }, [index, photos.length, setId, store]);

  const onSwipe = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const i = Math.round(e.nativeEvent.contentOffset.x / width);
      if (i !== index && i >= 0 && i < photos.length) {
        setIndex(i);
        setZoomed(false);
      }
    },
    [width, index, photos.length]
  );

  const info = state.downloads.info;
  const dl = current ? photoDownload(info, current) : { ok: false as const, why: "off" as const };

  const run = async (photo: GalleryPhoto, size: string, usePin: string) => {
    setBusy(true);
    try {
      const url = api.singlePhotoUrl(slug, info, { photoId: photo.id, size, pin: usePin });
      const fallback = photo.filename || `pixora-${frame(photos.indexOf(photo) + 1)}${photo.mediaType === "VIDEO" ? ".mp4" : ".jpg"}`;
      const { file, contentType } = await fetchToCache(url, fallback, slug);
      if (usePin) store.rememberPin(usePin);
      if (canGoToPhotos(contentType)) {
        const r = await saveToPhotos(file);
        if (r === "saved") setNote({ text: photo.mediaType === "VIDEO" ? "Film saved to Photos" : "Saved to Photos" });
        else
          setNote({
            text: "Pixora isn't allowed to add to Photos. You can turn it on in Settings, or share the file instead.",
            action: "Share",
            onAction: () => shareFile(file, contentType).catch((e) => setNote({ text: e instanceof Error ? e.message : "Sharing didn't work.", tone: "pick" })),
          });
      } else {
        await shareFile(file, contentType);
      }
    } catch (e) {
      const reason = gateReason(e);
      if (reason === "email" || reason === "verify") {
        navigation.navigate("Identify", { slug, why: "download", start: reason === "verify" ? "verify" : "email" });
      } else if (e instanceof ApiError && e.status === 401 && /pin/i.test(e.message)) {
        store.rememberPin("");
        setPin("");
        setPinFor({ photo, size, error: usePin ? e.message : undefined });
      } else {
        setNote({ text: e instanceof Error ? e.message : "The download didn't work.", tone: "pick", action: "Try again", onAction: () => run(photo, size, usePin) });
      }
    } finally {
      setBusy(false);
    }
  };

  const withPin = (photo: GalleryPhoto, size: string) => {
    if (info?.pin.forSinglePhoto && !state.pin) {
      setPin("");
      setPinFor({ photo, size });
      return;
    }
    run(photo, size, state.pin);
  };

  const download = async (photo: GalleryPhoto) => {
    if (busy) return;
    const i = info ?? (await store.loadDownloads());
    if (!i) return setNote({ text: store.get().downloads.error ?? "Download details didn't load. Please try again.", tone: "pick" });
    if (!photoDownload(i, photo).ok) return setNote({ text: "This one can't be downloaded.", tone: "pick" });
    if (i.emailNeeded.forSinglePhoto && !store.get().gallery?.signedInAs) {
      navigation.navigate("Identify", { slug, why: "download", start: "email" });
      return;
    }
    if (photo.mediaType === "VIDEO") return withPin(photo, "original");
    if (i.sizes.length > 1 && !chosenSize.current) return setSizeFor(photo);
    withPin(photo, chosenSize.current ?? i.sizes[0]?.id ?? "original");
  };

  if (!current) {
    return (
      <SafeAreaView style={s.screen}>
        <View style={s.top}>
          <IconButton name="close" label="Back to the gallery" onPress={() => navigation.goBack()} />
        </View>
        <Empty title="This photo isn't loaded" sub="Go back to the gallery and open it again." action="Back to the gallery" onAction={() => navigation.goBack()} />
      </SafeAreaView>
    );
  }

  const isPicked = picked.has(current.id);
  const total = framesLabel(photos.length, !!feed?.nextCursor).replace(/ FRAMES?$/, "");

  return (
    <SafeAreaView edges={["top", "bottom"]} style={s.screen}>
      <View style={s.top}>
        <IconButton name="close" label="Back to the gallery" onPress={() => navigation.goBack()} />
        <Text style={s.counter} accessibilityLabel={`Frame ${index + 1} of ${photos.length}${feed?.nextCursor ? " so far" : ""}`}>
          {`${frame(index + 1)} / ${total}`}
        </Text>
        <IconButton name="share" label="Share gallery" onPress={() => g && shareGallery(slug, g.name)} />
      </View>

      <FlatList
        ref={pager}
        data={photos}
        keyExtractor={(p) => p.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={index}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={onSwipe}
        scrollEnabled={!zoomed}
        extraData={index}
        onLayout={(e) => setPageHeight(e.nativeEvent.layout.height)}
        windowSize={3}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        style={{ flex: 1 }}
        renderItem={({ item, index: i }) => (
          <View style={{ width, flex: 1, padding: space.sm }}>
            {isFilm(item) ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Play film ${frame(i + 1)} in your browser`} onPress={() => openFilm(slug, item, (text) => setNote({ text, tone: "pick" }))} style={{ flex: 1 }}>
                {media(item.previewUrl) ? <Image source={{ uri: media(item.previewUrl)! }} style={StyleSheet.absoluteFill} contentFit="contain" accessible={false} /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: color.placeholder }]} />}
                <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
                  <PlayMark big />
                  <Mono style={{ marginTop: 10, color: color.ink, backgroundColor: color.paper, paddingHorizontal: 6 }}>PLAYS IN YOUR BROWSER</Mono>
                </View>
              </Pressable>
            ) : (
              <Zoomable width={width - space.sm * 2} height={Math.max(0, pageHeight - space.sm * 2)} onZoomChange={i === index ? setZoomed : () => undefined}>
                <Image
                  source={{ uri: media(item.previewUrl) ?? undefined }}
                  placeholder={media(item.thumbUrl) ? { uri: media(item.thumbUrl)! } : undefined}
                  placeholderContentFit="contain"
                  style={{ flex: 1 }}
                  contentFit="contain"
                  transition={150}
                  recyclingKey={item.id}
                  accessible
                  accessibilityLabel={`Photo ${frame(i + 1)}${item.filename ? `, ${item.filename}` : ""}`}
                  accessibilityHint="Pinch or double tap to zoom"
                />
              </Zoomable>
            )}
          </View>
        )}
      />

      <View style={s.bottom}>
        <View style={{ flex: 1, paddingRight: space.sm }}>
          <Mono style={{ color: isPicked ? color.pick : color.muted }}>{`FRAME ${frame(index + 1)}${isPicked ? " · PICKED" : ""}`}</Mono>
          {current.filename ? (
            <T numberOfLines={1} style={{ fontSize: 14, marginTop: 2 }}>
              {current.filename}
            </T>
          ) : null}
        </View>
        {g?.favoritesEnabled ? (
          <Tool
            icon={isPicked ? "heart-filled" : "heart"}
            tint={isPicked ? color.pick : color.ink}
            caption={isPicked ? "PICKED" : "FAVORITE"}
            label={isPicked ? "Remove from favorites" : "Add to favorites"}
            busy={state.fav.busy.includes(current.id)}
            onPress={() => heart(current)}
          />
        ) : null}
        {g?.downloadEnabled && dl.ok ? <Tool icon="download" caption={busy ? "SAVING…" : "DOWNLOAD"} label={current.mediaType === "VIDEO" ? "Download this film" : "Download this photo"} busy={busy} onPress={() => download(current)} /> : null}
      </View>

      <Toast text={note?.text ?? null} tone={note?.tone} action={note?.action} onAction={note?.onAction ? () => { clear(); note.onAction!(); } : undefined} onDone={clear} style={{ bottom: 88 }} />

      <Sheet open={!!sizeFor} title="Which size?" onClose={() => setSizeFor(null)}>
        <T style={{ color: color.muted, paddingHorizontal: space.xl, paddingBottom: space.md }}>Bigger sizes are best for printing; smaller ones are quicker to share.</T>
        {info?.sizes.map((z) => (
          <SheetRow
            key={z.id}
            label={z.label}
            note={z.longEdgePx ? `${z.longEdgePx} PX` : "FULL SIZE"}
            onPress={() => {
              const p = sizeFor;
              setSizeFor(null);
              chosenSize.current = z.id;
              // Let this sheet finish closing before a PIN sheet opens (iOS shows one at a time).
              if (p) setTimeout(() => withPin(p, z.id), 400);
            }}
          />
        ))}
      </Sheet>

      <Sheet open={!!pinFor} title="Download PIN" onClose={() => setPinFor(null)}>
        <View style={{ paddingHorizontal: space.xl, paddingTop: space.sm }}>
          <T style={{ color: color.muted, marginBottom: space.lg }}>Your photographer set a PIN for downloads. It's in the email they sent with your gallery.</T>
          <Field
            label="PIN"
            value={pin}
            onChangeText={setPin}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            returnKeyType="go"
            error={pinFor?.error}
            onSubmitEditing={() => {
              if (!pin || !pinFor) return;
              const p = pinFor;
              setPinFor(null);
              run(p.photo, p.size, pin);
            }}
          />
          <Button
            label="Download"
            disabled={!pin}
            onPress={() => {
              if (!pinFor) return;
              const p = pinFor;
              setPinFor(null);
              run(p.photo, p.size, pin);
            }}
          />
        </View>
      </Sheet>
    </SafeAreaView>
  );
}

function Tool({ icon, caption, label, onPress, tint = color.ink, busy }: { icon: IconName; caption: string; label: string; onPress: () => void; tint?: string; busy?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [s.tool, { opacity: busy ? 0.5 : pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} size={24} tint={tint} />
      <Text style={[s.toolCaption, { color: tint === color.pick ? color.pick : color.ink }]}>{caption}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  top: { height: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.xs, borderBottomWidth: 1, borderBottomColor: color.rule },
  counter: { fontFamily: font.monoMedium, fontSize: 13, letterSpacing: 0.78, color: color.ink },
  bottom: { minHeight: 72, flexDirection: "row", alignItems: "center", paddingLeft: space.xl, paddingRight: space.sm, borderTopWidth: 1, borderTopColor: color.rule, gap: 2 },
  tool: { minWidth: 72, minHeight: 56, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  toolCaption: { fontFamily: font.mono, fontSize: 10, letterSpacing: 0.6, marginTop: 4 },
});
