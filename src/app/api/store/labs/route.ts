import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { getStoreProfile } from "@/lib/store";
import { publicAccount, readLabAccounts, sealLabAccounts, vaultReady } from "@/lib/labs/accounts";
import { isLabId, labInfo } from "@/lib/labs/catalog";
import { validEmail } from "@/lib/labs/email";
import { labStatusRows } from "@/lib/labs/index";
import { PRODIGI_SHIPPING } from "@/lib/labs/prodigi";
import { WHCC_PACKAGING, WHCC_PRIORITIES, whccBase, whccHeaders } from "@/lib/labs/whcc";
import type { LabAccount } from "@/lib/labs/types";

// Store build (labs builder), Dec 11: the photographer's lab connections.
// Sign-ins are sealed with the server key (secret-vault) and never sent back
// to the browser; the browser only learns whether a key is saved.

async function load() {
  const user = await getCurrentUser();
  if (!user) return null;
  const profile = await getStoreProfile(user.id);
  return { user, profile, accounts: readLabAccounts(profile.labAccounts) };
}

export async function GET() {
  const ctx = await load();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({
    vaultReady: vaultReady(),
    defaultLab: ctx.profile.labName,
    labs: labStatusRows(ctx.accounts).map((r) => ({ ...r, account: publicAccount(ctx.accounts[r.id]) })),
  });
}

const s = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function PATCH(req: NextRequest) {
  const ctx = await load();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (typeof body.defaultLab === "string" && isLabId(body.defaultLab)) {
    await db.storeProfile.update({ where: { id: ctx.profile.id }, data: { labName: labInfo(body.defaultLab).name } });
    if (!body.lab) return NextResponse.json({ ok: true });
  }

  if (!isLabId(body.lab)) return NextResponse.json({ error: "Choose a lab" }, { status: 400 });
  const id = body.lab;
  const info = labInfo(id);
  const accounts = { ...ctx.accounts };

  if (body.remove === true) {
    delete accounts[id];
  } else {
    const prev: LabAccount = accounts[id] ?? {};
    const next: LabAccount = { ...prev, savedAt: new Date().toISOString() };
    if (info.kind === "api") {
      const key = s(body.apiKey, 400);
      if (key) {
        next.apiKey = key;
        delete next.checkedAt;
        delete next.checkNote;
      }
      if (!next.apiKey) return NextResponse.json({ error: `Paste your ${info.name} API key` }, { status: 400 });
      if (body.mode === "live" || body.mode === "test") next.mode = body.mode;
      next.mode ??= "test";
      const shipping = s(body.shipping, 60);
      if (id === "whcc") {
        next.shipping = WHCC_PRIORITIES.some((p) => p.id === shipping) ? shipping : "dropship_lowest_cost";
        const pkg = s(body.packagingId, 40);
        next.packagingId = WHCC_PACKAGING.some((p) => p.id === pkg) ? pkg : "";
        const r = (body.returnAddress ?? {}) as Record<string, unknown>;
        const ret = { name: s(r.name, 80), addr1: s(r.addr1, 120), addr2: s(r.addr2, 120), city: s(r.city, 80), state: s(r.state, 2).toUpperCase(), zip: s(r.zip, 10), phone: s(r.phone, 20) };
        const any = Object.values(ret).some(Boolean);
        if (any && !(ret.name && ret.addr1 && ret.city && ret.state && ret.zip)) {
          return NextResponse.json({ error: "Fill in name, street, city, state and ZIP for the return address, or leave it all empty" }, { status: 400 });
        }
        next.returnAddress = any ? ret : undefined;
      }
      if (id === "prodigi") {
        next.shipping = (PRODIGI_SHIPPING as readonly string[]).includes(shipping) ? shipping : "Budget";
        const insert = s(body.insertUrl, 500);
        if (insert && !insert.startsWith("https://")) return NextResponse.json({ error: "The insert image must be a public https link" }, { status: 400 });
        next.insertUrl = insert;
      }
    } else {
      const email = s(body.orderEmail, 200);
      if (!validEmail(email)) return NextResponse.json({ error: `Type the email address ${info.name} takes orders at` }, { status: 400 });
      next.orderEmail = email;
      next.accountNumber = s(body.accountNumber, 60);
    }
    accounts[id] = next;
  }

  const sealed = sealLabAccounts(accounts);
  if (sealed === null) {
    return NextResponse.json(
      { error: "Lab sign-ins can't be stored safely yet: the server has no secret key (GALLERY_SECRET_KEY or SESSION_SECRET, 12+ characters)." },
      { status: 503 }
    );
  }
  await db.storeProfile.update({ where: { id: ctx.profile.id }, data: { labAccounts: sealed } });
  return NextResponse.json({ ok: true });
}

/** Check a WHCC key with a read-only catalog call (no order is made). */
export async function POST(req: NextRequest) {
  const ctx = await load();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.lab !== "whcc") return NextResponse.json({ error: "Only WHCC connections can be checked from here" }, { status: 400 });
  const account = ctx.accounts.whcc;
  if (!account?.apiKey) return NextResponse.json({ error: "Save your WHCC API key first" }, { status: 400 });
  let note = "";
  let ok = false;
  try {
    const res = await fetch(`${whccBase(account)}/v1/catalog/products?limit=1`, { headers: whccHeaders(account.apiKey) });
    ok = res.ok;
    note = ok
      ? `WHCC accepted the key (${account.mode === "live" ? "live" : "test"})`
      : res.status === 401 || res.status === 403
        ? `WHCC refused the key (${res.status}). Check it, and that a ${account.mode === "live" ? "live" : "test"} key was chosen.`
        : `WHCC answered ${res.status}`;
  } catch (e) {
    note = `WHCC could not be reached: ${e instanceof Error ? e.message : String(e)}`;
  }
  const accounts = { ...ctx.accounts, whcc: { ...account, checkedAt: new Date().toISOString(), checkNote: note } };
  const sealed = sealLabAccounts(accounts);
  if (sealed) await db.storeProfile.update({ where: { id: ctx.profile.id }, data: { labAccounts: sealed } });
  return NextResponse.json({ ok, note });
}
