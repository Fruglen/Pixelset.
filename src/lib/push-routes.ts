import { NextRequest, NextResponse } from "next/server";
import { db } from "./db";
import { getCurrentUser } from "./auth";
import { userFromBearer, tokenUnauthorized } from "./api-token";
import { parseRegister, publicDevice, pushToUser, registerDevice, vapidKeys } from "./push";
import { apnsConfigured, fcmAccount } from "./native-push";

// D12: shared handlers for /api/push/* (signed-in browser) and /api/v1/push/* (native apps with an API token).

type Who = { id: string; teamOwnerId?: string | null };

async function whoFor(req: NextRequest, mode: "session" | "token"): Promise<Who | null> {
  if (mode === "token") return userFromBearer(req);
  return (await userFromBearer(req)) ?? (await getCurrentUser());
}

function unauthorized(mode: "session" | "token") {
  return mode === "token" ? tokenUnauthorized() : NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/** Alerts follow the studio account: a team member's login already resolves to the owner. */
function ownerId(u: Who) {
  return u.teamOwnerId || u.id;
}

export function serverReady() {
  return { web: true, ios: apnsConfigured(), android: !!fcmAccount() };
}

export async function listDevices(req: NextRequest, mode: "session" | "token") {
  const user = await whoFor(req, mode);
  if (!user) return unauthorized(mode);
  const devices = await db.pushDevice.findMany({ where: { userId: ownerId(user) }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ devices: devices.map(publicDevice), ready: serverReady() });
}

export async function addDevice(req: NextRequest, mode: "session" | "token") {
  const user = await whoFor(req, mode);
  if (!user) return unauthorized(mode);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = parseRegister(body && typeof body === "object" ? body : {}, req.headers.get("user-agent") || "");
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  // An app or browser checking in again keeps the name it was given, unless it sends a new one.
  const device = await registerDevice(ownerId(user), parsed, { keepLabel: !(typeof body.label === "string" && body.label.trim()) });
  return NextResponse.json({ ok: true, device: publicDevice(device), ready: serverReady() });
}

export async function removeDevice(req: NextRequest, mode: "session" | "token") {
  const user = await whoFor(req, mode);
  if (!user) return unauthorized(mode);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === "string" ? body.id : req.nextUrl.searchParams.get("id") || "";
  const endpoint = typeof body.endpoint === "string" ? body.endpoint : typeof body.token === "string" ? body.token : "";
  if (!id && !endpoint) return NextResponse.json({ error: "Send the device id, or the endpoint or token to remove." }, { status: 400 });
  const where = id ? { id, userId: ownerId(user) } : { endpoint: endpoint.trim(), userId: ownerId(user) };
  const { count } = await db.pushDevice.deleteMany({ where });
  // Removing a device a second time is not an error: the phone may have signed out twice.
  return NextResponse.json({ ok: true, removed: count });
}

export async function sendTest(req: NextRequest, mode: "session" | "token") {
  const user = await whoFor(req, mode);
  if (!user) return unauthorized(mode);
  const results = await pushToUser(
    ownerId(user),
    { kind: "SYSTEM", title: "Pixora alerts are on", body: "This is a test alert. New bookings, payments and messages will show up like this.", href: "/dashboard", tag: "pixora-test" },
    { force: true }
  );
  if (results.length === 0) return NextResponse.json({ ok: false, sent: 0, results, error: "No devices are set up for alerts yet." }, { status: 409 });
  return NextResponse.json({ ok: results.some((r) => r.ok), sent: results.filter((r) => r.ok).length, results });
}

export async function publicKey() {
  const keys = await vapidKeys();
  return NextResponse.json({ publicKey: keys.publicKey }, { headers: { "Cache-Control": "no-store" } });
}
