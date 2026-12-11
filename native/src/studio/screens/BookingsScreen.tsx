// BOOKINGS: the week as a strip, the chosen day's sessions below, and
// booking requests waiting for an answer.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { color, space } from "../../theme";
import { Button, Empty, Hero, Loading, Mono, Pill, Row, Screen, useLoad } from "../../ui";
import { Icon } from "../../ui/Icon";
import { dateStamp, time } from "../../lib/format";
import { api } from "../data";
import { ErrorNote, NotYet, WeekStrip, useReloadOnFocus, useStudioNav } from "../components";
import { addDays, bookingStatusLabel, isBookingRequest, onDay, weekRange, ymd } from "../logic";

export default function BookingsScreen() {
  const nav = useStudioNav();
  const [anchor, setAnchor] = useState(() => new Date());
  const [selected, setSelected] = useState(() => ymd(new Date()));
  const range = useMemo(() => weekRange(anchor), [anchor]);

  const week = useLoad(() => api.bookings({ from: range.from, to: range.to }), [range.from]);
  const requests = useLoad(() => api.inquiries(), []);
  useReloadOnFocus(() => {
    week.refresh();
    requests.refresh();
  });

  const all = week.data?.ready ? week.data.items : [];
  const marks = useMemo(() => new Set(all.filter((b) => b.status !== "CANCELLED").map((b) => ymd(new Date(b.startsAt)))), [all]);
  const today = onDay(all, selected);
  const waiting = requests.data?.ready ? requests.data.items.filter(isBookingRequest).length : 0;
  const allInquiries = requests.data?.ready ? requests.data.items.length : 0;

  return (
    <Screen refreshing={week.refreshing} onRefresh={() => { week.refresh(); requests.refresh(); }}>
      <Hero
        eyebrow={dateStamp(new Date(`${selected}T12:00:00`)).split(",")[0]}
        title="Bookings"
        right={<Button small label="New" icon={<Icon name="plus" tint={color.paper} size={18} strokeWidth={2.2} />} onPress={() => nav.navigate("NewBooking", { date: selected })} accessibilityLabel="New booking" />}
      />

      <Row
        title={allInquiries > 0 ? `Requests and inquiries · ${allInquiries}` : "Requests and inquiries"}
        sub={
          requests.data && !requests.data.ready
            ? "Arrives with the next Pixora server update"
            : waiting > 0
              ? `${waiting} booking ${waiting === 1 ? "request is" : "requests are"} waiting for your answer`
              : "Booking requests and contact form leads"
        }
        tone={waiting > 0 ? "pick" : undefined}
        n={waiting > 0 ? "!" : undefined}
        onPress={() => nav.navigate("Inquiries")}
        right={<Icon name="chevron" size={20} />}
      />

      <WeekStrip
        anchor={anchor}
        selected={selected}
        marks={marks}
        onSelect={(key) => setSelected(key)}
        onWeek={(delta) => {
          const next = addDays(anchor, delta * 7);
          setAnchor(next);
          setSelected(ymd(addDays(new Date(`${selected}T12:00:00`), delta * 7)));
        }}
      />
      {selected !== ymd(new Date()) ? (
        <Button kind="text" label="Back to today" style={{ alignSelf: "center" }} onPress={() => { setAnchor(new Date()); setSelected(ymd(new Date())); }} />
      ) : null}

      {week.loading && !week.data ? <Loading label="Loading sessions" /> : null}
      {week.error ? <ErrorNote message={week.error} onRetry={week.reload} /> : null}
      {week.data && !week.data.ready ? <NotYet title="Your calendar shows here soon" sub="Sessions arrive with the next Pixora server update. You can already book a new session from here." /> : null}
      {week.data?.ready && today.length === 0 ? (
        <Empty title={`Nothing booked on ${dateStamp(new Date(`${selected}T12:00:00`)).split(",")[0]}`} sub="Tap New to book a session on this day." action="Book this day" onAction={() => nav.navigate("NewBooking", { date: selected })} />
      ) : null}
      {today.map((b, i) => (
        <Row
          key={b.id}
          n={i + 1}
          title={b.clientName ? `${b.clientName} · ${b.sessionTypeName || b.title}` : b.title}
          sub={`${time(b.startsAt)} to ${time(b.endsAt)}${b.location ? ` · ${b.location}` : ""}`}
          last={i === today.length - 1}
          tone={b.status === "PENDING" ? "pick" : undefined}
          onPress={() => nav.navigate("BookingDetail", { id: b.id, booking: b })}
          right={<Pill label={bookingStatusLabel(b.status)} tone={b.status === "PENDING" ? "pick" : b.status === "CANCELLED" ? "muted" : "ink"} />}
        />
      ))}
      {week.data?.ready && all.length > 0 ? (
        <View style={{ paddingHorizontal: space.xl, paddingTop: space.md }}>
          <Mono>{`${all.filter((b) => b.status !== "CANCELLED").length} SESSIONS THIS WEEK`}</Mono>
        </View>
      ) : null}
    </Screen>
  );
}
