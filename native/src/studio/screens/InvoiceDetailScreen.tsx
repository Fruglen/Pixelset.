// One invoice: what's owed, what it's for, the payment schedule, and what to
// do next (send it, take a card payment, record cash or a check, share the
// pay link, or cancel). Reads GET /api/v1/studio/invoices/{id}.
import { useEffect, useState } from "react";
import { Share, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, font, space } from "../../theme";
import { Button, Divider, Eyebrow, Hero, Loading, Notice, Screen, T, useLoad } from "../../ui";
import { dateStamp, money } from "../../lib/format";
import type { InvoiceDetail } from "../../api/studio";
import { api, payPageUrl } from "../data";
import { ErrorNote, Facts, Lines, NotYet, TopBar, confirm, studioStyles, useReloadOnFocus } from "../components";
import { invoiceState, paidByLabel } from "../logic";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "InvoiceDetail">;

export default function InvoiceDetailScreen({ route, navigation }: Props) {
  const { id } = route.params;
  const given = route.params.invoice;
  const { data, error, loading, reload, refresh } = useLoad(() => api.invoice(id), [id]);
  useReloadOnFocus(refresh);
  const [inv, setInv] = useState<InvoiceDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (data?.ready) setInv(data.item);
  }, [data]);

  async function act(key: string, fn: () => Promise<string | void>) {
    setBusy(key);
    setErr(null);
    setDone(null);
    try {
      const m = await fn();
      if (m) setDone(m);
      refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  if (!inv) {
    return (
      <Screen>
        <TopBar title={given?.number ? `Invoice ${given.number}` : "Invoice"} />
        {loading ? <Loading label="Loading the invoice" /> : null}
        {error ? <ErrorNote message={error} onRetry={reload} /> : null}
        {data && !data.ready ? <NotYet title="Invoice details show here soon" sub="Invoice details arrive with the next Pixora server update. Open Invoices in Pixora on the web for now." /> : null}
        {given && data && !data.ready ? <Facts rows={[["Client", given.clientName], ["Owed", money(given.dueCents)], ["Total", money(given.totalCents)]]} /> : null}
      </Screen>
    );
  }

  const st = invoiceState(inv);
  const who = inv.clientName || "your client";
  const label = inv.number ? `Invoice ${inv.number}` : "This invoice";
  const shown = st === "paid" ? inv.totalCents : st === "draft" ? inv.totalCents : inv.dueCents;
  const link = inv.payUrl || (inv.token ? payPageUrl(inv.token) : "");
  const paid = inv.payments.filter((p) => p.paidAt);
  const open = inv.payments.filter((p) => !p.paidAt);

  return (
    <Screen refreshing={false} onRefresh={refresh}>
      <TopBar title={inv.number ? `Invoice ${inv.number}` : "Invoice"} />
      <Hero eyebrow={st.toUpperCase()} title={inv.clientName || "No client yet"} sub={inv.title || undefined} />
      {done ? <Notice tone="ok">{done}</Notice> : null}
      {err ? <Notice tone="error">{err}</Notice> : null}

      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg }}>
        <Eyebrow tone={st === "overdue" ? "pick" : "muted"}>{st === "paid" ? "PAID" : st === "draft" ? "TOTAL" : "BALANCE DUE"}</Eyebrow>
        <T style={{ fontFamily: font.heavy, fontSize: 40, letterSpacing: -1, color: st === "overdue" ? color.pick : color.ink }}>{money(shown)}</T>
        {st !== "paid" && st !== "draft" && inv.dueCents !== inv.totalCents ? <T style={{ color: color.muted }}>{`of ${money(inv.totalCents)} in total`}</T> : null}
      </View>
      <Divider />

      {inv.items.length ? (
        <>
          <View style={studioStyles.pad}><Eyebrow>FOR</Eyebrow></View>
          <Lines rows={inv.items.map((it, i) => ({ key: String(i), left: it.description || "Item", sub: it.qty > 1 ? `${it.qty} × ${money(it.unitCents)}` : undefined, right: money(it.unitCents * it.qty) }))} />
          <Divider />
        </>
      ) : null}

      <Facts
        rows={[
          ["Number", inv.number || "Given when saved"],
          ["Issued", inv.issueDate ? dateStamp(inv.issueDate) : ""],
          ["Due", inv.dueDate ? dateStamp(inv.dueDate) : "No due date"],
          ["Session", inv.booking ? `${inv.booking.title}, ${dateStamp(inv.booking.startsAt)}` : ""],
          ["Subtotal", money(inv.subtotalCents)],
          ["Discount", inv.discountCents ? `-${money(inv.discountCents)}` : ""],
          ["Tax", inv.taxCents ? money(inv.taxCents) : ""],
          ["Tip", inv.tipCents ? money(inv.tipCents) : ""],
          ["Total", money(inv.totalCents)],
        ]}
      />

      {inv.payments.length ? (
        <>
          <Divider />
          <View style={studioStyles.pad}><Eyebrow>PAYMENT SCHEDULE</Eyebrow></View>
          <Lines
            rows={inv.payments.map((p) => ({
              key: p.id,
              left: p.label || "Payment",
              sub: p.paidAt ? `${paidByLabel(p.method)}, ${dateStamp(p.paidAt)}` : `Due ${dateStamp(p.dueDate)}`,
              right: money(p.amountCents),
              tone: p.paidAt ? "muted" : undefined,
            }))}
          />
        </>
      ) : null}
      <Divider />

      {st === "paid" ? <Notice tone="ok">{paid.length > 1 ? `Paid in full over ${paid.length} payments.` : "Paid in full. Nothing more to do."}</Notice> : null}
      {st === "cancelled" ? <Notice>This invoice is cancelled. Its pay page says nothing is due.</Notice> : null}

      {st === "draft" ? (
        <View style={studioStyles.actions}>
          <T style={{ color: color.muted, fontSize: 14 }}>This is a draft. Your client hasn't seen it yet.</T>
          <Button
            label="Send invoice"
            busy={busy === "send"}
            disabled={!!busy || inv.totalCents <= 0}
            onPress={() => act("send", async () => {
              const ok = await confirm(`Send ${inv.number ? `invoice ${inv.number}` : "this invoice"}?`, `Pixora emails ${who} the invoice for ${money(inv.totalCents)} with a link to pay online.`, "Send");
              if (!ok) return;
              await api.sendInvoice(inv.id);
              setInv({ ...inv, status: "SENT" });
              return `Sent to ${who}.`;
            })}
          />
          {inv.totalCents <= 0 ? <T style={{ color: color.muted, fontSize: 14 }}>{`Add what you're charging for in Pixora on the web before sending; this invoice comes to ${money(0)}.`}</T> : null}
        </View>
      ) : null}

      {st === "sent" || st === "overdue" ? (
        <View style={studioStyles.actions}>
          <Button label="Take a card payment" onPress={() => navigation.navigate("TakePayment", { invoiceId: inv.id, label: `${label}, ${who}`, dueCents: open[0]?.amountCents ?? inv.dueCents })} />
          {inv.canRecordPayment ? <Button kind="outline" label="Record cash or a check" onPress={() => navigation.navigate("CashPayment", { invoice: inv })} /> : null}
          {link ? (
            <Button
              kind="outline"
              label="Share the pay link"
              onPress={() => Share.share({ message: `${label} from your photographer: ${link}`, url: link }).catch(() => null)}
            />
          ) : null}
        </View>
      ) : null}

      {st === "draft" || st === "sent" || st === "overdue" ? (
        <View style={[studioStyles.actions, { marginTop: space.xxl }]}>
          <Button
            kind="text"
            label="Cancel this invoice"
            busy={busy === "cancel"}
            disabled={!!busy}
            onPress={() => act("cancel", async () => {
              const ok = await confirm("Cancel this invoice?", "Nothing more can be paid on it and its pay page will say nothing is due. Money already paid stays recorded.", "Cancel invoice", true);
              if (!ok) return;
              await api.cancelInvoice(inv.id);
              setInv({ ...inv, status: "CANCELLED" });
              return "Invoice cancelled.";
            })}
          />
        </View>
      ) : null}
    </Screen>
  );
}
