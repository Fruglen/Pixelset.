import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { clientIp, logStudioMessage } from "@/lib/studio";
import { absoluteUrl } from "@/lib/mailer";
import { notify } from "@/lib/notify";
import { sendStudioEmail } from "@/lib/studio-flow";
import { parseContractFields, parseFieldValues, signingState, validateFieldValues } from "@/lib/contract-docs";

// M58: the photographer's own countersignature, made by the signed-in
// photographer from Studio Manager (typed or drawn, like the client). The
// contract is fully signed only once every required signer has signed.

function cleanSignature(v: unknown): string {
  if (typeof v !== "string" || !v) return "";
  if (!v.startsWith("data:image/png;base64,") || v.length > 400_000) return "";
  return v;
}

async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  const contract = await db.contract.findFirst({ where: { id, userId: user.id }, include: { contact: true } });
  return contract ? { user, contract } : null;
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await own(params.id);
  if (!ctx) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("send_documents");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const { contract, user } = ctx;
  if (contract.businessSignedAt) return NextResponse.json({ error: "You already signed this contract." }, { status: 400 });

  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 200) : "";
  if (!name) return NextResponse.json({ error: "Type your full name to sign." }, { status: 400 });
  if (body.agree !== true) return NextResponse.json({ error: "Confirm that you agree to sign on behalf of the business." }, { status: 400 });

  // M59: your fill-in fields must be complete before your signature is accepted.
  const fields = parseContractFields(contract.fieldsJson);
  const check = validateFieldValues(fields, "BUSINESS", body.fieldValues, parseFieldValues(contract.fieldValues));
  if (!check.ok) return NextResponse.json({ error: check.error, fieldId: check.fieldId }, { status: 400 });

  const now = new Date();
  const after = signingState({ ...contract, requireBusinessSignature: true, businessSignedAt: now });
  const complete = after.complete && contract.status !== "DRAFT";
  await db.contract.update({
    where: { id: contract.id },
    data: {
      requireBusinessSignature: true,
      businessSignerName: name,
      businessSignatureImage: cleanSignature(body.signatureImage),
      businessSignedAt: now,
      fieldValues: JSON.stringify(check.values),
      ...(complete ? { status: "SIGNED" } : {}),
    },
  });

  const ip = clientIp(req.headers);
  await logStudioMessage(user.id, {
    kind: "CONTRACT",
    name,
    email: user.email,
    subject: complete ? `Contract fully signed: ${contract.title}` : `You countersigned: ${contract.title}`,
    body: `${name} signed “${contract.title}” for the business, ${now.toLocaleString("en-US")} · IP ${ip}`,
    meta: complete ? "All signatures collected" : after.waitingOn.includes("CLIENT") ? "Waiting for the client" : "Waiting for the second signer",
    read: true,
  });
  if (complete) {
    await notify(user.id, "CONTRACT_SIGNED", `${contract.title} is fully signed`, "Your countersignature completed it", `/studio/contracts/${contract.id}`);
    const copy = async (email: string, who: string) => {
      if (!email) return;
      await sendStudioEmail(
        user.id,
        { email, name: who },
        `Your signed copy: ${contract.title}`,
        `Hi ${who || "there"},\n\n"${contract.title}" is now signed by everyone. You can view and print the signed agreement at any time here:\n\n${absoluteUrl(`/sign/${contract.token}`)}\n`,
        "Signed contract copy"
      );
    };
    await copy(contract.contact?.email ?? "", contract.signerName || contract.contact?.name || "");
    if (contract.secondSignerEmail) await copy(contract.secondSignerEmail, contract.secondSignerName);
  }
  return NextResponse.json({ ok: true, complete });
}

// Take your signature back, only while the client has not signed yet.
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await own(params.id);
  if (!ctx) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("send_documents");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const { contract } = ctx;
  if (!contract.businessSignedAt) return NextResponse.json({ ok: true });
  if (contract.signedAt || contract.status === "SIGNED") {
    return NextResponse.json({ error: "The client has already signed, your signature can no longer be removed." }, { status: 400 });
  }
  await db.contract.update({
    where: { id: contract.id },
    data: { businessSignerName: "", businessSignatureImage: "", businessSignedAt: null },
  });
  return NextResponse.json({ ok: true });
}
