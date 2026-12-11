// What a visitor sees before a gallery opens: the password, their name and
// email, "not open yet", "closed", "can't find it", or a connection problem.
// Every one ends in a next step.
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { color, space } from "../theme";
import { Button, Eyebrow, Field, Notice, T, Title } from "../ui";
import type { GalleryState, GalleryStore } from "./store";
import { looksLikeEmail } from "./logic";
import { api } from "./api";

type Props = { state: GalleryState; store: GalleryStore; onHome: () => void; onRemove: () => void };

export function GateView({ state, store, onHome, onRemove }: Props) {
  const reason = state.status === "gate" ? state.gate?.reason : state.status;
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, paddingTop: 28, paddingBottom: 48 }}>
        {reason === "password" ? <PasswordGate state={state} store={store} onHome={onHome} /> : null}
        {reason === "email" ? <EmailGate store={store} onHome={onHome} /> : null}
        {reason === "prerelease" ? <NotOpenYet state={state} store={store} onHome={onHome} /> : null}
        {reason === "expired" ? (
          <Ended
            eyebrow="GALLERY CLOSED"
            title="This gallery has closed"
            body="The time to view these photos has ended. Ask your photographer if they can open it again for you."
            store={store}
            onHome={onHome}
            onRemove={onRemove}
          />
        ) : null}
        {reason === "missing" ? (
          <Ended
            eyebrow="NOT FOUND"
            title="We can't find this gallery"
            body="The link may have a typo in it, or the photographer has taken the gallery down. Check the link in their email, or ask them for a new one."
            onHome={onHome}
            onRemove={onRemove}
          />
        ) : null}
        {reason === "error" ? (
          <>
            <Eyebrow>CAN'T CONNECT</Eyebrow>
            <Title style={{ marginTop: 8 }}>The gallery didn't load</Title>
            <T style={{ color: color.muted, marginTop: 12 }}>{state.error ?? "Check your connection and try again."}</T>
            <Button label="Try again" style={{ marginTop: 24 }} onPress={() => store.open()} />
            <Button label="Back to your galleries" kind="outline" style={{ marginTop: 10 }} onPress={onHome} />
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function PasswordGate({ state, store, onHome }: { state: GalleryState; store: GalleryStore; onHome: () => void }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const error = state.gate?.tried ? state.gate.message : null;
  const submit = async () => {
    if (!pw || busy) return;
    setBusy(true);
    const r = await store.open({ password: pw });
    setBusy(false);
    if (r !== "ok") setPw("");
  };
  return (
    <>
      <Eyebrow>PRIVATE GALLERY</Eyebrow>
      <Title style={{ marginTop: 8 }}>Enter the password</Title>
      <T style={{ color: color.muted, marginTop: 12, marginBottom: 24 }}>
        Your photographer keeps this gallery private. The password is in the email or message they sent with the link.
      </T>
      <Field
        label="Gallery password"
        value={pw}
        onChangeText={setPw}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
        error={error}
      />
      <Button label="Open gallery" busy={busy} disabled={!pw} onPress={submit} />
      <Button label="Back to your galleries" kind="text" style={{ marginTop: 12, alignSelf: "center" }} onPress={onHome} />
    </>
  );
}

function EmailGate({ store, onHome }: { store: GalleryStore; onHome: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!looksLikeEmail(email)) return setError("Please check your email address.");
    setBusy(true);
    setError(null);
    try {
      await store.identify(email, name);
      await store.open();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Eyebrow>BEFORE YOU LOOK</Eyebrow>
      <Title style={{ marginTop: 8 }}>Add your name and email</Title>
      <T style={{ color: color.muted, marginTop: 12, marginBottom: 24 }}>
        Your photographer asks who's visiting before showing the photos. They'll see your name and email.
      </T>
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
        onSubmitEditing={submit}
        error={error}
      />
      <Button label="See the photos" busy={busy} disabled={!email.trim()} onPress={submit} />
      <Button label="Back to your galleries" kind="text" style={{ marginTop: 12, alignSelf: "center" }} onPress={onHome} />
    </>
  );
}

function NotOpenYet({ state, store, onHome }: { state: GalleryState; store: GalleryStore; onHome: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notify = async () => {
    if (!looksLikeEmail(email)) return setError("Please check your email address.");
    setBusy(true);
    setError(null);
    try {
      await api.notifyWhenOpen(state.slug, email, name);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const check = async () => {
    setChecking(true);
    await store.open({ soft: true });
    setChecking(false);
  };
  return (
    <>
      <Eyebrow>COMING SOON</Eyebrow>
      <Title style={{ marginTop: 8 }}>Not open yet</Title>
      <T style={{ color: color.muted, marginTop: 12, marginBottom: 24 }}>
        Your photographer is still getting this gallery ready. Leave your email and we'll let you know the moment it opens.
      </T>
      {done ? (
        <Notice tone="ok">Thanks. We'll email you when the gallery opens.</Notice>
      ) : (
        <>
          <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" />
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
            onSubmitEditing={notify}
            error={error}
          />
          <Button label="Tell me when it opens" busy={busy} disabled={!email.trim()} onPress={notify} />
        </>
      )}
      <Button label="Check again" kind="outline" busy={checking} style={{ marginTop: 10 }} onPress={check} />
      <Button label="Back to your galleries" kind="text" style={{ marginTop: 12, alignSelf: "center" }} onPress={onHome} />
    </>
  );
}

function Ended({ eyebrow, title, body, store, onHome, onRemove }: { eyebrow: string; title: string; body: string; store?: GalleryStore; onHome: () => void; onRemove: () => void }) {
  const [checking, setChecking] = useState(false);
  return (
    <View>
      <Eyebrow>{eyebrow}</Eyebrow>
      <Title style={{ marginTop: 8 }}>{title}</Title>
      <T style={{ color: color.muted, marginTop: 12, marginBottom: 24 }}>{body}</T>
      <Button label="Back to your galleries" onPress={onHome} />
      {store ? (
        <Button
          label="Check again"
          kind="outline"
          busy={checking}
          style={{ marginTop: 10 }}
          onPress={async () => {
            setChecking(true);
            await store.open({ soft: true });
            setChecking(false);
          }}
        />
      ) : null}
      <Button label="Remove from this phone" kind="text" style={{ marginTop: 12, alignSelf: "center" }} onPress={onRemove} />
    </View>
  );
}
