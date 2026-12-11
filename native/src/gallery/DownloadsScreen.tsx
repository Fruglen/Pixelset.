// What this visitor can download, and the whole gallery (or one favorites list)
// as a ZIP: checked first, then sent as an emailed link or opened in the browser.
// Single photos are saved from the photo viewer.
import { useEffect, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Linking from "expo-linking";
import { color, font, space } from "../theme";
import { Button, Empty, Eyebrow, Field, Loading, Mono, Notice, SectionHead, Strong, T, Title } from "../ui";
import { Icon } from "./icons";
import { plural } from "../lib/format";
import { gateReason, type ZipManifest } from "../api/gallery";
import { ApiError } from "../api/http";
import { api, useGallery } from "./api";
import { browserZipUrl } from "./save";
import { browserCanDownload, defaultSize, looksLikeEmail } from "./logic";
import { loadSaved } from "./saved";
import { TopBar } from "./parts";
import type { ScreenProps } from "./types";

const msg = (e: unknown) => (e instanceof Error ? e.message : "That didn't work. Please try again.");

export default function DownloadsScreen({ navigation, route }: ScreenProps<"Downloads">) {
  const { slug, listId } = route.params;
  const [state, store] = useGallery(slug);
  const [lockedBefore, setLockedBefore] = useState(false);
  const [size, setSize] = useState<string | null>(null);
  const [pin, setPin] = useState(state.pin);
  const [pinError, setPinError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [manifest, setManifest] = useState<ZipManifest | null>(null);
  const [phoneOnlyEmail, setPhoneOnlyEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [to, setTo] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    const st = store.get();
    if (st.status === "idle") store.open().then(() => store.loadDownloads());
    else if (st.downloads.status === "idle" || st.downloads.status === "error") store.loadDownloads();
    loadSaved().then((l) => setLockedBefore(!!l.find((x) => x.slug === slug)?.locked));
  }, [store, slug]);

  const info = state.downloads.info;
  const g = state.gallery;
  const list = listId ? state.fav.lists.find((l) => l.id === listId) : null;
  const chosen = size ?? defaultSize(info);
  const zipAllowed = !!info && (listId ? true : info.wholeGallery);
  const needEmail = !!info && info.emailNeeded.forWholeGallery && !g?.signedInAs;
  const needPin = !!info?.pin.forWholeGallery;
  const inBrowser = browserCanDownload(info, { locked: lockedBefore || state.usedPassword, listId, tickets: true });
  const email = g?.signedInAs ?? "";

  const reset = () => {
    setManifest(null);
    setPhoneOnlyEmail(null);
    setSentTo(null);
    setError(null);
  };

  const check = async () => {
    if (needPin && !pin.trim()) return setPinError("Enter the download PIN.");
    setChecking(true);
    reset();
    setPinError(null);
    try {
      const m = await api.zipManifest(slug, info, { size: chosen, pin: pin.trim(), listId });
      setManifest(m);
      if (pin.trim()) store.rememberPin(pin.trim());
    } catch (e) {
      const reason = gateReason(e);
      if (reason === "email" || reason === "verify") {
        navigation.navigate("Identify", { slug, why: "download", start: reason === "verify" ? "verify" : "email" });
      } else if (e instanceof ApiError && e.data.desktopOnly === true) {
        setPhoneOnlyEmail(e.message);
      } else if (e instanceof ApiError && /pin/i.test(e.message) && (e.status === 401 || e.status === 403)) {
        setPinError(e.message);
        store.rememberPin("");
      } else setError(msg(e));
    } finally {
      setChecking(false);
    }
  };

  const sendLink = async () => {
    const address = (email || to).trim();
    if (!looksLikeEmail(address)) return setError("Please check the email address.");
    setSending(true);
    setError(null);
    try {
      const r = await api.emailZip(slug, info, { size: chosen, pin: pin.trim(), listId, to: address });
      setSentTo(r.email);
    } catch (e) {
      const reason = gateReason(e);
      if (reason === "verify") navigation.navigate("Identify", { slug, why: "download", start: "verify" });
      else setError(msg(e));
    } finally {
      setSending(false);
    }
  };

  const openPart = async (part?: number) => {
    // The browser has no gallery cookie, so the address carries a download ticket.
    let url: string;
    try {
      url = await browserZipUrl(slug, api.zipUrl(slug, info, { size: chosen, pin: pin.trim(), listId, part }));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "The download couldn't be prepared. Please try again.");
      return;
    }
    Linking.openURL(url).catch(() => setError("Your phone couldn't open the browser. Try the email link instead."));
  };

  const back = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("Gallery", { slug }));
  const title = listId ? "Download your favorites" : "Download";

  let content: ReactNode = null;
  if (state.status === "gate") {
    content = <Empty title="Open the gallery first" sub="This gallery needs a step before downloads can show." action="Go to the gallery" onAction={() => navigation.navigate("Gallery", { slug })} />;
  } else if (!info && (state.downloads.status === "loading" || state.downloads.status === "idle")) {
    content = <Loading label="Checking downloads" />;
  } else if (!info) {
    content = <Notice tone="error" onRetry={() => store.loadDownloads()}>{state.downloads.error ?? "Download details didn't load."}</Notice>;
  } else if (!info.enabled) {
    content = <Empty title="Downloads are turned off" sub="Your photographer hasn't turned on downloads for this gallery. You can still view and pick favorites." action="Back to the gallery" onAction={back} />;
  } else {
    content = (
      <>
        {!listId ? (
          <>
            <SectionHead>SINGLE PHOTOS</SectionHead>
            <View style={s.block}>
              <T style={{ color: info.singlePhoto ? color.ink : color.muted }}>
                {info.singlePhoto
                  ? `Open any photo and tap Download to save it to Photos.${info.films ? " Films work the same way." : ""}`
                  : "Saving single photos is off for this gallery."}
              </T>
              {info.singlePhoto && (info.pin.forSinglePhoto || info.emailNeeded.forSinglePhoto) ? (
                <T style={{ color: color.muted, fontSize: 14, marginTop: 6 }}>
                  {[info.emailNeeded.forSinglePhoto ? "You'll be asked for your email." : null, info.pin.forSinglePhoto ? "You'll need the download PIN." : null].filter(Boolean).join(" ")}
                </T>
              ) : null}
            </View>
          </>
        ) : null}

        <SectionHead>{listId ? (list ? list.name.toUpperCase() : "FAVORITES LIST") : "WHOLE GALLERY"}</SectionHead>
        <View style={s.block}>
          {!zipAllowed ? (
            <T style={{ color: color.muted }}>
              Downloading the whole gallery at once is off.{info.singlePhoto ? " You can still save photos one at a time." : ""}
            </T>
          ) : info.sizes.length === 0 ? (
            <T style={{ color: color.muted }}>Your photographer hasn't picked download sizes yet. Ask them to turn one on.</T>
          ) : needEmail ? (
            <>
              <T>{info.emailNeeded.invitedClientsOnly ? "Downloads are for the clients your photographer invited. Add the email they sent the gallery to." : "Your photographer asks for your email before downloads."}</T>
              <Button label="Add your email" style={{ marginTop: space.lg }} onPress={() => navigation.navigate("Identify", { slug, why: "download", start: "email" })} />
            </>
          ) : (
            <>
              <T style={{ color: color.muted, marginBottom: space.md }}>
                {listId
                  ? `${list ? plural(list.photos.length, "photo") : "Your picks"} in one ZIP file.`
                  : "Every photo you can see, in one ZIP file. Big galleries come in parts."}
              </T>
              <Eyebrow style={{ marginBottom: 6 }}>SIZE</Eyebrow>
              <View accessibilityRole="radiogroup" style={{ borderTopWidth: 1, borderTopColor: color.rule, marginBottom: space.lg }}>
                {info.sizes.map((z) => {
                  const on = z.id === chosen;
                  return (
                    <Pressable
                      key={z.id}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={z.label}
                      onPress={() => {
                        setSize(z.id);
                        reset();
                      }}
                      style={({ pressed }) => [s.sizeRow, pressed && { backgroundColor: color.wash }]}
                    >
                      <View style={[s.radio, on && { borderColor: color.ink }]}>{on ? <View style={s.radioDot} /> : null}</View>
                      <Text style={s.sizeLabel}>{z.label}</Text>
                      <Mono style={{ fontSize: 11 }}>{z.longEdgePx ? `${z.longEdgePx} PX` : "FULL SIZE"}</Mono>
                    </Pressable>
                  );
                })}
              </View>
              {needPin ? (
                <Field
                  label="Download PIN"
                  value={pin}
                  onChangeText={(v) => {
                    setPin(v);
                    setPinError(null);
                    reset();
                  }}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  error={pinError}
                  hint="It's in the email your photographer sent with the gallery."
                />
              ) : null}
              {!manifest && !phoneOnlyEmail ? <Button label="Get the download" busy={checking} onPress={check} icon={<Icon name="download" size={20} tint={color.paper} strokeWidth={2} />} /> : null}
            </>
          )}

          {error ? (
            <View style={{ marginHorizontal: -space.xl, marginTop: space.md }}>
              <Notice tone="error">{error}</Notice>
            </View>
          ) : null}

          {manifest || phoneOnlyEmail ? (
            <View style={s.ready}>
              {manifest ? (
                <>
                  <Eyebrow tone="ink">READY</Eyebrow>
                  <Strong style={{ fontSize: 20, marginTop: 6 }}>{plural(manifest.total, "file")}</Strong>
                  {manifest.parts.length > 1 ? <T style={{ color: color.muted, marginTop: 4 }}>{`Split into ${manifest.parts.length} ZIP files so each one downloads reliably.`}</T> : null}
                </>
              ) : (
                <T>{phoneOnlyEmail}</T>
              )}

              {sentTo ? (
                <View style={{ marginHorizontal: -space.lg, marginTop: space.md }}>
                  <Notice tone="ok">{`We're getting your ZIP ready. The link goes to ${sentTo}, usually within a few minutes, and works for 7 days.`}</Notice>
                </View>
              ) : (
                <>
                  <T style={{ marginTop: space.lg }}>
                    {inBrowser && !phoneOnlyEmail ? "Best on a phone: get a link by email and open it whenever you're on Wi-Fi." : "On a phone, the easiest way is a link by email. Open it on this phone or a computer."}
                  </T>
                  {!email ? (
                    <View style={{ marginTop: space.md }}>
                      <Field label="Send the link to" value={to} onChangeText={setTo} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" />
                    </View>
                  ) : null}
                  <Button label={email ? `Email the link to ${email}` : "Email me the link"} busy={sending} style={{ marginTop: email ? space.md : 0 }} onPress={sendLink} />
                </>
              )}

              {manifest && inBrowser && !phoneOnlyEmail ? (
                <View style={{ marginTop: space.lg }}>
                  <Eyebrow style={{ marginBottom: 6 }}>OR IN YOUR BROWSER</Eyebrow>
                  {manifest.parts.length > 1 ? (
                    manifest.parts.map((p) => (
                      <Button key={p.part} kind="outline" style={{ marginTop: 8 }} label={`Part ${p.part} of ${manifest.parts.length} · ${plural(p.files, "file")}`} onPress={() => openPart(p.part)} />
                    ))
                  ) : (
                    <Button kind="outline" label="Download in your browser" onPress={() => openPart()} />
                  )}
                </View>
              ) : null}
              <Button label="Change size or PIN" kind="text" style={{ alignSelf: "flex-start", marginTop: space.sm }} onPress={reset} />
            </View>
          ) : null}
        </View>
      </>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: color.paper }}>
      <TopBar title={g?.studio ?? "Downloads"} onBack={back} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 48 }}>
          <View style={{ paddingHorizontal: space.xl, paddingTop: 22, paddingBottom: 6 }}>
            <Eyebrow>{g ? `DOWNLOADS · ${g.name.toUpperCase()}` : "DOWNLOADS"}</Eyebrow>
            <Title style={{ marginTop: 8 }}>{title}</Title>
          </View>
          {content}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  block: { paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.lg },
  sizeRow: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: space.md, borderBottomWidth: 1, borderBottomColor: color.rule },
  sizeLabel: { flex: 1, fontFamily: font.bold, fontSize: 16, color: color.ink },
  radio: { width: 22, height: 22, borderWidth: 1.5, borderColor: "#8A8A8A", alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, backgroundColor: color.ink },
  ready: { marginTop: space.lg, padding: space.lg, borderWidth: 1.5, borderColor: color.ink },
});
