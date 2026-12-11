// Name and email, for favorites and for downloads that ask for it. When the
// photographer named their clients, the server also asks for a code it emails;
// that step is here too.
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { color, space } from "../theme";
import { Button, Eyebrow, Field, Notice, T, Title } from "../ui";
import { useGallery } from "./api";
import { looksLikeEmail } from "./logic";
import { TopBar } from "./parts";
import type { ScreenProps } from "./types";

const msg = (e: unknown) => (e instanceof Error ? e.message : "That didn't work. Please try again.");

export default function IdentifyScreen({ navigation, route }: ScreenProps<"Identify">) {
  const { slug, why, photoId } = route.params;
  const [state, store] = useGallery(slug);
  const [step, setStep] = useState<"email" | "code">(route.params.start === "verify" && state.gallery?.signedInAs ? "code" : "email");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(state.gallery?.signedInAs ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<"sending" | "sent" | "failed" | null>(null);
  const asked = useRef(false);

  const finish = async () => {
    if (photoId) {
      const photo = Object.values(store.get().feeds).flatMap((f) => f.photos).find((p) => p.id === photoId);
      if (photo) await store.toggle(photo);
    }
    navigation.goBack();
  };

  const sendCode = async () => {
    setSent("sending");
    setError(null);
    try {
      const required = await store.requestCode();
      if (!required) return finish();
      setSent("sent");
    } catch (e) {
      setSent("failed");
      setError(msg(e));
    }
  };

  // Ask for the code as soon as this step opens.
  useEffect(() => {
    if (step === "code" && !asked.current) {
      asked.current = true;
      sendCode();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const submitEmail = async () => {
    if (!looksLikeEmail(email)) return setError("Please check your email address.");
    setBusy(true);
    setError(null);
    try {
      const r = await store.identify(email, name);
      if (r === "verify") {
        asked.current = false;
        setStep("code");
      } else await finish();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async () => {
    if (!code.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await store.confirmCode(code);
      await finish();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const title = why === "download" ? "Add your email to download" : "Save your favorites";
  const lead =
    why === "download"
      ? "Your photographer asks for your email before downloads, so they know who has the photos."
      : "Your picks are saved under your email, so they're here when you come back and your photographer can see them.";

  return (
    <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: color.paper }}>
      <TopBar title={state.gallery?.name} onBack={() => navigation.goBack()} backLabel="Close" />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, paddingTop: 24, paddingBottom: 48 }}>
          {step === "email" ? (
            <>
              <Eyebrow>{why === "download" ? "DOWNLOADS" : "FAVORITES"}</Eyebrow>
              <Title style={{ marginTop: 8 }}>{title}</Title>
              <T style={{ color: color.muted, marginTop: 12, marginBottom: 24 }}>{lead}</T>
              <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" returnKeyType="next" />
              <Field
                label="Email"
                value={email}
                onChangeText={(v) => {
                  setEmail(v);
                  if (error) setError(null);
                }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="go"
                onSubmitEditing={submitEmail}
                error={error}
              />
              <Button label="Continue" busy={busy} disabled={!email.trim()} onPress={submitEmail} />
              <T style={{ color: color.muted, fontSize: 13, marginTop: space.lg }}>Only your photographer sees your name and email.</T>
            </>
          ) : (
            <>
              <Eyebrow>CONFIRM YOUR EMAIL</Eyebrow>
              <Title style={{ marginTop: 8 }}>Check your email</Title>
              <T style={{ color: color.muted, marginTop: 12, marginBottom: 24 }}>
                {sent === "sending"
                  ? `Sending a code to ${state.gallery?.signedInAs ?? "your email"}…`
                  : `We sent a code to ${state.gallery?.signedInAs ?? "your email"}. It works for 10 minutes. This keeps anyone else from opening your favorites.`}
              </T>
              {sent === "failed" ? (
                <View style={{ marginHorizontal: -space.xl, marginBottom: space.lg }}>
                  <Notice tone="error" onRetry={sendCode}>{error ?? "The code didn't send."}</Notice>
                </View>
              ) : null}
              <Field
                label="Code"
                value={code}
                onChangeText={(v) => {
                  setCode(v);
                  if (error && sent !== "failed") setError(null);
                }}
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                returnKeyType="go"
                maxLength={12}
                onSubmitEditing={submitCode}
                error={sent === "failed" ? null : error}
                hint="Letters and numbers, from the email."
              />
              <Button label="Confirm" busy={busy} disabled={!code.trim()} onPress={submitCode} />
              <Button label="Send a new code" kind="outline" style={{ marginTop: 10 }} busy={sent === "sending"} onPress={sendCode} />
              <Button
                label="Use a different email"
                kind="text"
                style={{ marginTop: 12, alignSelf: "center" }}
                onPress={() => {
                  setError(null);
                  setCode("");
                  setSent(null);
                  setStep("email");
                }}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
