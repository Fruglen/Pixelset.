// Account, alerts on this phone, Tap to Pay setup, and sign out.
import { useCallback, useEffect, useState } from "react";
import { Linking, Switch, View } from "react-native";
import { color, space } from "../../theme";
import { Button, Eyebrow, Hero, Loading, Mono, Notice, Screen, SectionHead, Strong, T } from "../../ui";
import type { TerminalStatus } from "../../api/studio";
import { api, apiBase } from "../data";
import { ErrorNote, Facts, TopBar, confirm, studioStyles, tell, useStudioNav } from "../components";
import { alertsOn, alertsSupport, turnOffAlerts, turnOnAlerts } from "../push";
import { useSession } from "../session";
import { useTapToPayAvailability } from "../tap-to-pay/TapToPayProvider";

export default function SettingsScreen() {
  const nav = useStudioNav();
  const { email, signOut } = useSession();
  const tap = useTapToPayAvailability();
  const support = alertsSupport();

  const [business, setBusiness] = useState<string | null>(null);
  const [push, setPush] = useState<{ on: boolean; busy: boolean; note: string | null; error: string | null }>({ on: false, busy: true, note: null, error: null });
  const [term, setTerm] = useState<{ loading: boolean; status: TerminalStatus | null; error: string | null }>({ loading: true, status: null, error: null });
  const [testing, setTesting] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const loadTerminal = useCallback(async () => {
    setTerm({ loading: true, status: null, error: null });
    try {
      setTerm({ loading: false, status: await api.terminalStatus(), error: null });
    } catch (e) {
      setTerm({ loading: false, status: null, error: e instanceof Error ? e.message : "Couldn't check Tap to Pay." });
    }
  }, []);

  useEffect(() => {
    api.profile().then((p) => setBusiness(p.businessName || null)).catch(() => null);
    alertsOn().then((on) => setPush((x) => ({ ...x, on, busy: false }))).catch(() => setPush((x) => ({ ...x, busy: false })));
    loadTerminal();
  }, [loadTerminal]);

  async function togglePush(next: boolean) {
    setPush((x) => ({ ...x, busy: true, note: null, error: null }));
    if (!next) {
      await turnOffAlerts();
      setPush({ on: false, busy: false, note: "Alerts are off on this phone.", error: null });
      return;
    }
    try {
      const r = await turnOnAlerts();
      if (!r.ok) setPush({ on: false, busy: false, note: null, error: r.message });
      else
        setPush({
          on: true,
          busy: false,
          note: r.serverReady ? "Alerts are on. You'll hear about new bookings, payments and messages." : "This phone is registered, but Pixora's alert sending isn't set up on the server yet. Alerts start once it is.",
          error: null,
        });
    } catch (e) {
      setPush({ on: false, busy: false, note: null, error: e instanceof Error ? e.message : "Couldn't turn alerts on. Please try again." });
    }
  }

  async function testAlert() {
    setTesting(true);
    try {
      const r = await api.testPush();
      tell(r.sent ? "Test alert sent" : "No alert sent", r.sent ? "It should arrive in a few seconds." : "Pixora couldn't reach this phone. Turn alerts off and on again.");
    } catch (e) {
      tell("No alert sent", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setTesting(false);
    }
  }

  async function leave() {
    const ok = await confirm("Sign out?", "Alerts stop on this phone until you sign in again.", "Sign out", true);
    if (!ok) return;
    setLeaving(true);
    await signOut();
  }

  const status = term.status;
  return (
    <Screen>
      <TopBar title="Settings" />
      <Hero title="Settings" />

      <SectionHead>ACCOUNT</SectionHead>
      <Facts rows={[["Signed in", email ? <Mono>{email}</Mono> : "—"], ["Business", business]]} />
      <View style={studioStyles.pad}>
        <Button kind="text" label="Edit your profile on the web" onPress={() => Linking.openURL(`${apiBase}/settings/profile`).catch(() => null)} style={{ alignSelf: "flex-start" }} />
      </View>

      <SectionHead>ALERTS ON THIS PHONE</SectionHead>
      <View style={studioStyles.pad}>
        {support.ok ? (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", minHeight: 52 }}>
              <View style={{ flex: 1, paddingRight: space.md }}>
                <Strong>New bookings, payments and messages</Strong>
                <T style={{ color: color.muted, fontSize: 14 }}>Tap an alert to open it here.</T>
              </View>
              <Switch
                accessibilityLabel="Alerts on this phone"
                value={push.on}
                disabled={push.busy}
                onValueChange={togglePush}
                trackColor={{ true: color.pick, false: color.rule }}
              />
            </View>
            {push.note ? <T style={{ color: color.muted, fontSize: 14, marginTop: space.sm }}>{push.note}</T> : null}
            {push.error ? <T style={{ color: color.pick, fontSize: 14, marginTop: space.sm }}>{push.error}</T> : null}
            {push.on ? <Button kind="text" label="Send a test alert" busy={testing} onPress={testAlert} style={{ alignSelf: "flex-start" }} /> : null}
          </>
        ) : (
          <T style={{ color: color.muted }}>{support.reason}</T>
        )}
      </View>

      <SectionHead>TAP TO PAY</SectionHead>
      <View style={studioStyles.pad}>
        {term.loading ? <Loading label="Checking card payments" /> : null}
        {term.error ? <ErrorNote message={term.error} onRetry={loadTerminal} /> : null}
        {status && !status.connected ? (
          <>
            <Eyebrow tone="pick">CARD PAYMENTS NOT CONNECTED</Eyebrow>
            <T style={{ marginTop: 4 }}>{status.message}</T>
            <T style={{ color: color.muted, fontSize: 14, marginTop: space.sm }}>
              In Pixora on the web, open Studio, then Settings, then Payments, and connect Stripe. Then come back here.
            </T>
            <Button kind="text" label="Check again" onPress={loadTerminal} style={{ alignSelf: "flex-start" }} />
          </>
        ) : null}
        {status?.connected ? (
          <>
            <Eyebrow tone={status.location ? "ink" : "pick"}>{status.location ? "CARD PAYMENTS CONNECTED" : "ONE STEP LEFT"}</Eyebrow>
            <T style={{ marginTop: 4 }}>
              {status.location ? "Your studio address is saved with Stripe." : "Stripe needs your studio's address before this phone can take cards."}
            </T>
            <Button kind={status.location ? "text" : "solid"} label={status.location ? "Change studio address" : "Add studio address"} onPress={() => nav.navigate("TapToPaySetup")} style={{ marginTop: space.sm, alignSelf: status.location ? "flex-start" : "stretch" }} />
          </>
        ) : null}
        <T style={{ color: color.muted, fontSize: 14, marginTop: space.md }}>{tap.available ? "This phone can take card payments." : tap.reason}</T>
      </View>

      <View style={{ padding: space.xl, marginTop: space.lg }}>
        {leaving ? <Notice>Signing out…</Notice> : <Button kind="danger" label="Sign out" onPress={leave} />}
      </View>
    </Screen>
  );
}
