// One-time setup: Stripe needs the studio's address (a Terminal "location")
// before a phone can take cards. POST /api/v1/terminal/location.
import { useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Field, Hero, Notice, Screen, T } from "../../ui";
import { api } from "../data";
import { TopBar, tell } from "../components";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "TapToPaySetup">;

export default function TapToPaySetupScreen({ navigation }: Props) {
  const [f, setF] = useState({ displayName: "", line1: "", city: "", state: "", postalCode: "", country: "US" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    setErr(null);
    const e: Record<string, string> = {};
    if (!f.line1.trim()) e.line1 = "Enter the street address";
    if (!f.city.trim()) e.city = "Enter the city";
    if (!f.state.trim()) e.state = "Enter the state or region";
    if (!f.postalCode.trim()) e.postalCode = "Enter the ZIP or postal code";
    if (!/^[A-Za-z]{2}$/.test(f.country.trim())) e.country = "Two letters, like US or CA";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await api.saveTerminalLocation(f);
      tell("Address saved", "This phone can take card payments now.");
      navigation.goBack();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Couldn't save the address. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.paper }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <TopBar title="Tap to Pay" />
        <Hero title="Studio address" sub="Stripe asks where you take card payments. You only do this once." />
        {err ? <Notice tone="error">{err}</Notice> : null}
        <View style={{ paddingHorizontal: space.xl }}>
          <Field label="Name on receipts (optional)" value={f.displayName} onChangeText={set("displayName")} autoCapitalize="words" />
          <Field label="Street address" value={f.line1} onChangeText={set("line1")} error={errors.line1} autoCapitalize="words" textContentType="streetAddressLine1" />
          <Field label="City" value={f.city} onChangeText={set("city")} error={errors.city} autoCapitalize="words" textContentType="addressCity" />
          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Field label="State" value={f.state} onChangeText={set("state")} error={errors.state} autoCapitalize="characters" textContentType="addressState" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="ZIP" value={f.postalCode} onChangeText={set("postalCode")} error={errors.postalCode} keyboardType="numbers-and-punctuation" textContentType="postalCode" />
            </View>
          </View>
          <Field label="Country" value={f.country} onChangeText={set("country")} error={errors.country} autoCapitalize="characters" maxLength={2} hint="Two letters, like US" />
          <T style={{ color: color.muted, fontSize: 14, marginBottom: space.lg }}>Stripe keeps this with your card payments account. Clients don't see it.</T>
          <Button label="Save address" busy={busy} onPress={save} />
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
