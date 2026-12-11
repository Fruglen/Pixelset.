// MONEY: what's owed, what's paid, and Take a payment.
import { useState } from "react";
import { View } from "react-native";
import { color, font, space } from "../../theme";
import { Button, Empty, Eyebrow, Hero, Loading, Mono, Row, Screen, Strip, T, useLoad } from "../../ui";
import { Icon } from "../../ui/Icon";
import { dateStamp, money } from "../../lib/format";
import { api } from "../data";
import { ErrorNote, NotYet, useReloadOnFocus, useStudioNav } from "../components";
import { invoiceMatches, invoiceState, type InvoiceFilter } from "../logic";

const STATE_LABEL = { draft: "Draft", sent: "Sent", overdue: "Overdue", paid: "Paid", cancelled: "Cancelled" } as const;

export default function MoneyScreen() {
  const nav = useStudioNav();
  const [filter, setFilter] = useState<InvoiceFilter>("unpaid");
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api.invoices({ status: filter === "all" ? "" : filter }), [filter]);
  useReloadOnFocus(refresh);
  const now = new Date();
  const rows = data?.ready ? data.items.filter((i) => invoiceMatches(i, filter, now)) : [];
  const owed = rows.filter((i) => invoiceMatches(i, "unpaid", now)).reduce((s, i) => s + (i.dueCents || 0), 0);
  const overdue = rows.filter((i) => invoiceState(i, now) === "overdue").length;

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <Hero
        title="Money"
        right={<Button small kind="outline" label="New invoice" icon={<Icon name="plus" size={18} />} onPress={() => nav.navigate("NewInvoice")} />}
      >
        <Button label="Take a payment" icon={<Icon name="tap" tint={color.paper} />} onPress={() => nav.navigate("TakePayment")} />
      </Hero>

      {data?.ready && filter !== "paid" ? (
        <View style={{ flexDirection: "row", paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.xl }}>
          <View style={{ flex: 1 }}>
            <Eyebrow>WAITING TO BE PAID</Eyebrow>
            <T style={{ fontFamily: font.heavy, fontSize: 28, marginTop: 4 }}>{money(owed)}</T>
          </View>
          <View style={{ flex: 1 }}>
            <Eyebrow tone={overdue ? "pick" : "muted"}>OVERDUE</Eyebrow>
            <T style={{ fontFamily: font.heavy, fontSize: 28, marginTop: 4, color: overdue ? color.pick : color.ink }}>{String(overdue)}</T>
          </View>
        </View>
      ) : null}

      <Strip
        label="Show invoices"
        value={filter}
        onChange={setFilter}
        items={[
          { key: "unpaid", label: "Unpaid" },
          { key: "paid", label: "Paid" },
          { key: "all", label: "All" },
        ]}
      />

      {loading && !data ? <Loading label="Loading invoices" /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}
      {data && !data.ready ? <NotYet title="Your invoices show here soon" sub="The invoice list arrives with the next Pixora server update. You can already make a new invoice and take payments." /> : null}
      {data?.ready && rows.length === 0 ? (
        <Empty
          title={filter === "unpaid" ? "Nothing waiting to be paid" : filter === "paid" ? "No paid invoices yet" : "No invoices yet"}
          sub={filter === "unpaid" ? "Every invoice is settled." : "Invoices you make show up here."}
          action={filter === "paid" ? undefined : "Make an invoice"}
          onAction={() => nav.navigate("NewInvoice")}
        />
      ) : null}
      {rows.map((inv, i) => {
        const st = invoiceState(inv, now);
        return (
          <Row
            key={inv.id}
            n={i + 1}
            tone={st === "overdue" ? "pick" : undefined}
            title={`${inv.clientName || "No client"}`}
            sub={`${inv.number} · ${STATE_LABEL[st]}${inv.dueDate && st !== "paid" && st !== "cancelled" ? ` · due ${dateStamp(inv.dueDate)}` : ""}`}
            last={i === rows.length - 1}
            onPress={() => nav.navigate("InvoiceDetail", { id: inv.id, invoice: inv })}
            right={
              <View style={{ alignItems: "flex-end" }}>
                <T style={{ fontFamily: font.bold, color: st === "overdue" ? color.pick : color.ink }}>{money(st === "paid" ? inv.totalCents : inv.dueCents)}</T>
                {st !== "paid" && inv.dueCents !== inv.totalCents ? <Mono>{`OF ${money(inv.totalCents)}`}</Mono> : null}
              </View>
            }
          />
        );
      })}
    </Screen>
  );
}
