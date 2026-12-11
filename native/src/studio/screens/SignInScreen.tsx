// Sign in to Pixora Studio: email and password, then the authenticator code
// when two-step sign-in is on. The server keeps the session in a cookie; the
// phone remembers only the email.
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, View, type TextInputInstance } from "react-native";
import * as Linking from "expo-linking";
import { color, space } from "../../theme";
import { Button, Eyebrow, Field, Notice, Screen, T, Title } from "../../ui";
import { api, apiBase, saveEmail, savedEmail } from "../data";

export default function SignInScreen({ onSignedIn, notice }: { onSignedIn: (email: string) => void; notice?: string | null }) {
  const [step, setStep] = useState<"password" | "code">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(notice ?? null);
  const passRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    savedEmail().then((e) => e && setEmail((cur) => cur || e));
  }, []);

  async function submitPassword() {
    setError(null);
    setInfo(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter the email you use for Pixora.");
    if (!password) return setError("Enter your password.");
    setBusy(true);
    try {
      const r = await api.signIn(email, password);
      await saveEmail(email.trim().toLowerCase());
      setPassword("");
      if (r.step === "code") setStep("code");
      else onSignedIn(email.trim().toLowerCase());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't sign in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitCode() {
    setError(null);
    if (code.trim().length < 6) return setError("Enter the 6-digit code from your authenticator app, or a recovery code.");
    setBusy(true);
    try {
      const r = await api.submitCode(code);
      if (r.step === "restart") {
        setStep("password");
        setCode("");
        setInfo(r.message);
        return;
      }
      if (r.usedRecovery) setInfo(`You used a recovery code. ${r.recoveryLeft ?? 0} left.`);
      onSignedIn(email.trim().toLowerCase());
    } catch (e) {
      setError(e instanceof Error ? e.message : "That code didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.paper }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen edges={["top", "bottom"]}>
        <View style={{ paddingHorizontal: space.xl, paddingTop: 48 }}>
          <Eyebrow>PIXORA STUDIO</Eyebrow>
          <Title style={{ marginTop: 8 }}>{step === "password" ? "Sign in" : "Enter your code"}</Title>
          <T style={{ color: color.muted, marginTop: 10, marginBottom: 28 }}>
            {step === "password"
              ? "Bookings, invoices, payments and messages from your studio, on your phone."
              : "Two-step sign-in is on for this account. Open your authenticator app and enter the newest code, or use a recovery code."}
          </T>
        </View>
        {info ? <Notice>{info}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <View style={{ paddingHorizontal: space.xl, marginTop: space.md }}>
          {step === "password" ? (
            <>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                autoComplete="email"
                textContentType="username"
                returnKeyType="next"
                onSubmitEditing={() => passRef.current?.focus()}
              />
              <Field
                ref={passRef}
                label="Password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={submitPassword}
              />
              <Button label="Sign in" busy={busy} onPress={submitPassword} />
              <Button kind="text" label="Forgot your password?" style={{ alignSelf: "center", marginTop: space.md }} onPress={() => Linking.openURL(`${apiBase}/forgot-password`)} />
            </>
          ) : (
            <>
              <Field
                label="Code"
                value={code}
                onChangeText={setCode}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType={Platform.OS === "ios" ? "default" : "visible-password"}
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                returnKeyType="go"
                onSubmitEditing={submitCode}
                autoFocus
              />
              <Button label="Continue" busy={busy} onPress={submitCode} />
              <Button kind="text" label="Use a different account" style={{ alignSelf: "center", marginTop: space.md }} onPress={() => { setStep("password"); setCode(""); setError(null); }} />
            </>
          )}
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
