import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { applyScheduledSends, clientIp, logStudioMessage } from "@/lib/studio";
import { absoluteUrl, deliveryNote, sendMail } from "@/lib/mailer";
import { notify } from "@/lib/notify";
import { sendStudioEmail } from "@/lib/studio-flow";
import { parseContractFields, parseFieldValues, signingState, validateFieldValues } from "@/lib/contract-docs";

function cleanSignature(v: unknown): string {
  if (typeof v !== "string" || !v) return "";
  if (!v.startsWith("data:image/png;base64,") || v.length > 400_000) return "";
  return v;
}

async function sendSignedCopy(c: { userId: string; title: string; token: string }, to: string, name: string) {
  if (!to) return;
  await sendStudioEmail(
    c.userId,
    { email: to, name },
    `Your signed copy: ${c.title}`,
    `Hi ${name},\n\nThank you for signing "${c.title}". You can view and print the signed agreement at any time here:\n\n${absoluteUrl(`/sign/${c.token}`)}\n`,
    "Signed contract copy"
  );
}

// Signed notice to the photographer's account email (real send when Resend is
// connected; the inbox log entry is kept either way).
async function notifyOwnerSigned(userId: string, title: string, signerName: string, fully: boolean, waitingOnYou = false) {
  const owner = await db.user.findUnique({ where: { id: userId } });
  if (!owner) return { sent: false } as const;
  return sendMail({
    userId,
    to: owner.email,
    subject: fully ? `Contract fully signed: ${title}` : waitingOnYou ? `Ready for your signature: ${title}` : `Contract signed (1 of 2): ${title}`,
    text: `${signerName} just signed "${title}".${fully ? "" : waitingOnYou ? " It now needs your countersignature, open it in Studio Manager under Contracts to sign." : " The second signer still needs to sign."}

You can review the signature record in Studio Manager under Contracts.`,
  });
}

// Public e-sign endpoint: typed signature + timestamp + IP / user-agent capture.
export async function POST(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  await applyScheduledSends(undefined, params.token);
  const contract = await db.contract.findUnique({
    where: { token: params.token },
    include: { contact: true },
  });
  if (!contract) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (contract.status === "DRAFT") return NextResponse.json({ error: "This contract is not open for signing yet." }, { status: 400 });
  if (contract.expiresAt && contract.expiresAt.getTime() < Date.now() && contract.status !== "SIGNED") {
    return NextResponse.json({ error: "This contract has expired." }, { status: 400 });
  }

  const body = await req.json();
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return NextResponse.json({ error: "Type your full name to sign." }, { status: 400 });
  if (body.agree !== true) return NextResponse.json({ error: "You must agree to the terms to sign." }, { status: 400 });

  const signatureImage = cleanSignature(body.signatureImage);
  const ip = clientIp(req.headers);
  const userAgent = req.headers.get("user-agent") ?? "";
  const now = new Date();

  if (!contract.signedAt) {
    // M59: the client's fill-in fields are checked here; required ones block the signature.
    const fields = parseContractFields(contract.fieldsJson);
    const filled = validateFieldValues(fields, "CLIENT", body.fieldValues, parseFieldValues(contract.fieldValues));
    if (!filled.ok) {
      const msg = body.fieldValues === undefined ? `${filled.error}. Open the full agreement to fill it in: ${absoluteUrl(`/sign/${contract.token}`)}` : filled.error;
      return NextResponse.json({ error: msg, fieldId: filled.fieldId }, { status: 400 });
    }
    // M58: fully signed only when every required signer (second signer, your countersignature) has signed.
    const after = signingState({ ...contract, signedAt: now });
    const complete = after.complete;
    const waitingOnYou = !complete && after.waitingOn.includes("BUSINESS") && !after.waitingOn.includes("SECOND");
    await db.contract.update({
      where: { id: contract.id },
      data: {
        signerName: name,
        signedAt: now,
        signerIp: ip,
        signerUserAgent: userAgent,
        signatureImage,
        fieldValues: JSON.stringify(filled.values),
        ...(complete ? { status: "SIGNED" } : {}),
      },
    });
    const notice = await notifyOwnerSigned(contract.userId, contract.title, name, complete, waitingOnYou);
    const waitingNote = after.waitingOn
      .map((w) => (w === "SECOND" ? `Awaiting second signer ${contract.secondSignerEmail}` : w === "BUSINESS" ? "Awaiting your countersignature" : ""))
      .filter(Boolean)
      .join(" · ");
    await logStudioMessage(contract.userId, {
      kind: "CONTRACT",
      name,
      email: contract.contact?.email ?? "",
      subject: complete ? `Contract signed: ${contract.title}` : waitingOnYou ? `Ready for your signature: ${contract.title}` : `Contract signed (1 of 2): ${contract.title}`,
      body: `${name} signed “${contract.title}”, ${now.toLocaleString("en-US")} · IP ${ip}`,
      meta: [waitingNote, deliveryNote(notice)].filter(Boolean).join(" · "),
    });
    await notify(
      contract.userId,
      "CONTRACT_SIGNED",
      `${name} signed ${contract.title}`,
      complete ? "Fully signed" : waitingOnYou ? "Needs your countersignature" : "Awaiting the second signer",
      `/studio/contracts/${contract.id}`
    );
    if (complete) await sendSignedCopy(contract, contract.contact?.email ?? "", name);
    return NextResponse.json({ ok: true, complete });
  }

  // Second signature
  if (contract.secondSignerEmail && !contract.secondSignedAt) {
    const after = signingState({ ...contract, secondSignedAt: now });
    const complete = after.complete;
    await db.contract.update({
      where: { id: contract.id },
      data: {
        secondSignerName: name,
        secondSignedAt: now,
        secondSignerIp: ip,
        secondSignerUserAgent: userAgent,
        secondSignatureImage: signatureImage,
        ...(complete ? { status: "SIGNED" } : {}),
      },
    });
    const notice = await notifyOwnerSigned(contract.userId, contract.title, name, complete, !complete);
    await logStudioMessage(contract.userId, {
      kind: "CONTRACT",
      name,
      email: contract.secondSignerEmail,
      subject: complete ? `Contract fully signed: ${contract.title}` : `Ready for your signature: ${contract.title}`,
      body: `${name} added the second signature on “${contract.title}”, ${now.toLocaleString("en-US")} · IP ${ip}`,
      meta: [complete ? "" : "Awaiting your countersignature", deliveryNote(notice)].filter(Boolean).join(" · "),
    });
    await notify(
      contract.userId,
      "CONTRACT_SIGNED",
      complete ? `${contract.title} is fully signed` : `${name} signed ${contract.title}`,
      complete ? `Second signature by ${name}` : "Needs your countersignature",
      `/studio/contracts/${contract.id}`
    );
    if (complete) {
      await sendSignedCopy(contract, contract.contact?.email ?? "", contract.signerName);
      await sendSignedCopy(contract, contract.secondSignerEmail, name);
    }
    return NextResponse.json({ ok: true, complete });
  }

  return NextResponse.json({ error: "This contract is already signed." }, { status: 400 });
}
