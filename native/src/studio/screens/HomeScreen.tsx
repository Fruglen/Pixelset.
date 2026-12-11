// HOME: today at a glance. What needs the photographer (red, numbered like a
// proof sheet), what's up next, and the three things they do most.
import { View } from "react-native";
import { color, space } from "../../theme";
import { Button, Divider, Eyebrow, H2, Hero, Loading, Mono, Row, SectionHead, Screen, T, useLoad } from "../../ui";
import { Icon } from "../../ui/Icon";
import { dayStamp, time } from "../../lib/format";
import type { Listed, Booking, Inquiry, Invoice, Notification } from "../../api/studio";
import { api } from "../data";
import { ErrorNote, NotYet, goTo, useReloadOnFocus, useStudioNav } from "../components";
import { addDays, buildNeedsYou, startOfDay, upNext } from "../logic";

type Source<T> = { state: "ok"; items: T[] } | { state: "not-yet" } | { state: "error"; message: string };

function settle<T>(r: PromiseSettledResult<Listed<T>>): Source<T> {
  if (r.status === "rejected") return { state: "error", message: r.reason instanceof Error ? r.reason.message : "Couldn't load." };
  return r.value.ready ? { state: "ok", items: r.value.items } : { state: "not-yet" };
}

async function loadHome() {
  const now = new Date();
  const [notes, inq, inv, book] = await Promise.allSettled([
    api.notifications(),
    api.inquiries(),
    api.invoices({ status: "unpaid" }),
    api.bookings({ from: startOfDay(now).toISOString(), to: addDays(startOfDay(now), 2).toISOString() }),
  ]);
  const notifications: Source<Notification> = notes.status === "fulfilled" ? { state: "ok", items: notes.value.items } : { state: "error", message: notes.reason instanceof Error ? notes.reason.message : "Couldn't load alerts." };
  return { now, notifications, inquiries: settle<Inquiry>(inq), invoices: settle<Invoice>(inv), bookings: settle<Booking>(book) };
}

const items = <T,>(s: Source<T>) => (s.state === "ok" ? s.items : null);

export default function HomeScreen() {
  const nav = useStudioNav();
  const { data, error, loading, refreshing, refresh, reload } = useLoad(loadHome, []);
  useReloadOnFocus(refresh);
  const now = data?.now ?? new Date();

  const needs = data ? buildNeedsYou({ notifications: items(data.notifications), inquiries: items(data.inquiries), invoices: items(data.invoices), now }) : [];
  const next = data && data.bookings.state === "ok" ? upNext(data.bookings.items, now) : [];
  const notYet = data ? [data.inquiries, data.invoices].some((x) => x.state === "not-yet") : false;
  const sourceErrors = data ? [data.notifications, data.inquiries, data.invoices].filter((x): x is { state: "error"; message: string } => x.state === "error") : [];

  async function openNeed(i: (typeof needs)[number]) {
    if (i.notificationId) api.markNotificationRead(i.notificationId).catch(() => null);
    if (i.route) goTo(nav, i.route);
    else if (i.notificationId) refresh(); // nothing to open in the app; just clear it
  }

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <View style={{ borderBottomWidth: 1, borderBottomColor: color.rule }}>
        <Hero
          eyebrow={dayStamp(now)}
          title="Today"
          right={<Button small label="New booking" icon={<Icon name="plus" tint={color.paper} size={18} strokeWidth={2.2} />} onPress={() => nav.navigate("NewBooking")} />}
        />
      </View>

      {loading && !data ? <Loading label="Loading your day" /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}

      {data ? (
        <>
          <SectionHead tone="pick">{`NEEDS YOU · ${needs.length}`}</SectionHead>
          {needs.length === 0 ? (
            <Row title="Nothing needs you right now" sub={notYet ? "Booking requests and overdue invoices show here once the next Pixora server update lands." : "New requests, payments and messages show up here."} last />
          ) : (
            needs.map((n, i) => (
              <Row
                key={n.key}
                n={i + 1}
                title={n.title}
                sub={n.sub}
                last={i === needs.length - 1}
                onPress={() => openNeed(n)}
                right={n.route ? <Icon name="chevron" size={20} /> : <Eyebrow>CLEAR</Eyebrow>}
                accessibilityLabel={`${n.title}. ${n.sub}${n.route ? "" : ". Marks it as seen"}`}
              />
            ))
          )}
          {sourceErrors.map((e, i) => <ErrorNote key={i} message={e.message} onRetry={reload} />)}

          <View style={{ paddingHorizontal: space.xl, paddingTop: 26, paddingBottom: 6 }}>
            <H2>Up next</H2>
          </View>
          {data.bookings.state === "not-yet" ? <NotYet title="Your sessions show here soon" sub="Today's and tomorrow's sessions arrive with the next Pixora server update." /> : null}
          {data.bookings.state === "error" ? <ErrorNote message={data.bookings.message} onRetry={reload} /> : null}
          {data.bookings.state === "ok" && next.length === 0 ? <Row title="No sessions today or tomorrow" sub="Enjoy the quiet, or book one." last /> : null}
          {next.map(({ label, booking: b }, i) => (
            <Row
              key={b.id}
              n={i + 1}
              title={b.clientName ? `${b.clientName} · ${b.sessionTypeName || b.title}` : b.title}
              sub={`${label} · ${time(b.startsAt)}${b.location ? ` · ${b.location}` : ""}`}
              last={i === next.length - 1}
              onPress={() => nav.navigate("BookingDetail", { id: b.id, booking: b })}
              right={<Icon name="chevron" size={20} />}
            />
          ))}

          <View style={{ paddingHorizontal: space.xl, paddingTop: 26 }}>
            <Eyebrow tone="ink">QUICK ACTIONS</Eyebrow>
            <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.md }}>
              <Button kind="outline" small label="Booking" icon={<Icon name="calendar" size={18} />} style={{ flex: 1 }} onPress={() => nav.navigate("NewBooking")} accessibilityLabel="New booking" />
              <Button kind="outline" small label="Invoice" icon={<Icon name="doc" size={18} />} style={{ flex: 1 }} onPress={() => nav.navigate("NewInvoice")} accessibilityLabel="New invoice" />
              <Button kind="outline" small label="Payment" icon={<Icon name="tap" size={18} />} style={{ flex: 1 }} onPress={() => nav.navigate("TakePayment")} accessibilityLabel="Take a payment" />
            </View>
          </View>

          <View style={{ paddingHorizontal: space.xl, paddingTop: 26, paddingBottom: 6 }}>
            <H2>Galleries</H2>
          </View>
          <Divider />
          <View style={{ paddingHorizontal: space.xl, paddingVertical: space.md }}>
            <T style={{ color: color.muted, fontSize: 14 }}>Your galleries arrive in the phone app with the next Pixora server update. When a client sends you their favorites, it already shows up in Needs you.</T>
            <Mono style={{ marginTop: 6 }}>MANAGE GALLERIES IN PIXORA ON THE WEB FOR NOW</Mono>
          </View>
        </>
      ) : null}
    </Screen>
  );
}
