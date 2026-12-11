// Take a payment (D13): pick what the client is paying for, choose a tip, then
// the client taps their card or phone on this phone. The Stripe Terminal part
// (ChargePanel) is loaded only when the native module is present, so Expo Go
// and the web show a plain explanation instead.
import { useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, font, space } from "../../theme";
import { Button, Empty, Eyebrow, Hero, Loading, Mono, Notice, Row, Screen, T, useLoad } from "../../ui";
import { money } from "../../lib/format";
import type { Invoice } from "../../api/studio";
import { api } from "../data";
import { Chips, ErrorNote, NotYet, TopBar, useReloadOnFocus } from "../components";
import { invoiceMatches } from "../logic";
import type { RootStackParamList } from "../nav";
import { checkCharge, tipChoices } from "./amounts";
import { useTapToPayAvailability } from "./TapToPayProvider";

type Props = NativeStackScreenProps<RootStackParamList, "TakePayment">;
type Target = { kind: "invoice"; id: string; label: string; dueCents: number } | { kind: "booking"; id: string; label: string; dueCents: number };

export default function TakePaymentScreen({ route, navigation }: Props) {
  const p = route.params;
  const preset: Target | null = p?.invoiceId
    ? { kind: "invoice", id: p.invoiceId, label: p.label ?? "Invoice", dueCents: p.dueCents ?? 0 }
    : p?.bookingId
      ? { kind: "booking", id: p.bookingId, label: p.label ?? "Booking", dueCents: p.dueCents ?? 0 }
      : null;
  const [target, setTarget] = useState<Target | null>(preset);
  const [tipKey, setTipKey] = useState<string>("none");
  const tap = useTapToPayAvailability();
  const status = useLoad(() => api.terminalStatus(), []);
  useReloadOnFocus(status.refresh);

  const header = (
    <>
      <TopBar title="Take a payment" />
      <Hero title="Take a payment" sub="Your client taps their card or phone on this phone." />
    </>
  );

  if (!tap.available) {
    return (
      <Screen>
        {header}
        <Notice>{tap.reason ?? "Tap to Pay isn't available on this phone."}</Notice>
        <View style={{ paddingHorizontal: space.xl }}>
          <T style={{ color: color.muted }}>You can still send the invoice so your client pays online, or record a cash payment on the invoice.</T>
        </View>
      </Screen>
    );
  }

  if (status.loading && !status.data) return <Screen>{header}<Loading label="Checking card payments" /></Screen>;
  if (status.error) return <Screen>{header}<ErrorNote message={status.error} onRetry={status.reload} /></Screen>;
  if (status.data && !status.data.connected) {
    return (
      <Screen>
        {header}
        <Notice>{status.data.message || "Card payments aren't connected yet."}</Notice>
        <View style={{ paddingHorizontal: space.xl }}>
          <T style={{ color: color.muted }}>Connect Stripe in Pixora on the web under Settings, Payments. Then come back here.</T>
        </View>
      </Screen>
    );
  }
  if (status.data?.connected && !status.data.location) {
    return (
      <Screen>
        {header}
        <View style={{ paddingHorizontal: space.xl }}>
          <Eyebrow>ONE-TIME SETUP</Eyebrow>
          <T style={{ fontFamily: font.bold, fontSize: 20, marginTop: 6, marginBottom: space.lg }}>Add your studio address so Stripe can turn on Tap to Pay.</T>
          <Button label="Add studio address" onPress={() => navigation.navigate("TapToPaySetup")} />
        </View>
      </Screen>
    );
  }
  const locationId = status.data?.connected ? status.data.location : null;
  if (!locationId) return <Screen>{header}<Loading label="Checking card payments" /></Screen>;

  if (!target) return <PickInvoice header={header} onPick={(inv) => setTarget({ kind: "invoice", id: inv.id, label: `${inv.number}, ${inv.clientName || "No client"}`, dueCents: inv.dueCents })} />;

  const tips = tipChoices(target.dueCents);
  const tipCents = tips.find((t) => t.key === tipKey)?.cents ?? 0;
  const problem = checkCharge(target.dueCents, tipCents);

  // Loaded only here, after the provider confirmed the native module exists.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ChargePanel } = require("./ChargePanel") as typeof import("./ChargePanel");

  return (
    <Screen>
      {header}
      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg }}>
        <Eyebrow>PAYING FOR</Eyebrow>
        <T style={{ fontFamily: font.bold, fontSize: 18, marginTop: 4 }}>{target.label}</T>
        <Mono style={{ marginTop: 4 }}>{`DUE ${money(target.dueCents)}`}</Mono>
        {!preset ? <Button kind="text" small label="Choose another invoice" onPress={() => setTarget(null)} style={{ alignSelf: "flex-start", marginTop: space.sm }} /> : null}
      </View>
      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg }}>
        <Eyebrow style={{ marginBottom: space.sm }}>TIP</Eyebrow>
        <Chips label="Tip" items={tips.map((t) => ({ key: t.key, label: t.label }))} value={tipKey} onChange={setTipKey} />
        <T style={{ color: color.muted, fontSize: 14, marginTop: space.sm }}>Tips only apply when they're turned on in your payment settings.</T>
      </View>
      {problem ? (
        <Notice tone="error">{problem}</Notice>
      ) : (
        <ChargePanel
          target={target.kind === "invoice" ? { invoiceId: target.id } : { bookingId: target.id }}
          totalCents={target.dueCents + tipCents}
          tipCents={tipCents}
          merchantName={null}
          locationId={locationId}
          onDone={() => navigation.goBack()}
        />
      )}
    </Screen>
  );
}

function PickInvoice({ header, onPick }: { header: React.ReactNode; onPick: (inv: Invoice) => void }) {
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api.invoices({ status: "unpaid" }), []);
  const now = new Date();
  const rows = data?.ready ? data.items.filter((i) => invoiceMatches(i, "unpaid", now) && i.dueCents > 0) : [];
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      {header}
      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.sm }}>
        <Eyebrow>WHICH INVOICE?</Eyebrow>
      </View>
      {loading && !data ? <Loading label="Loading unpaid invoices" /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}
      {data && !data.ready ? <NotYet title="Pick from your invoices soon" sub="The invoice list arrives with the next Pixora server update. Open an invoice or booking and tap Take a payment there." /> : null}
      {data?.ready && rows.length === 0 ? <Empty title="Nothing waiting to be paid" sub="Every invoice is settled. Open a booking to take a payment for it." /> : null}
      {rows.map((inv, i) => (
        <Row
          key={inv.id}
          n={i + 1}
          title={inv.clientName || "No client"}
          sub={inv.number}
          last={i === rows.length - 1}
          onPress={() => onPick(inv)}
          right={<T style={{ fontFamily: font.bold }}>{money(inv.dueCents)}</T>}
        />
      ))}
    </Screen>
  );
}
