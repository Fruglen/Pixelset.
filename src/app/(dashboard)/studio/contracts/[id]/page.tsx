import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { SMART_FIELDS, applyScheduledSends, getStudioProfile } from "@/lib/studio";
import { contractDisplayStatus, parseContractFields, parseFieldValues } from "@/lib/contract-docs";
import { parseCustomVariables } from "@/lib/contract-vars";
import { ContractEditor } from "./contract-editor";

export const dynamic = "force-dynamic";

export default async function ContractEditPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  await applyScheduledSends(user.id);

  const contract = await db.contract.findFirst({
    where: { id: params.id, userId: user.id },
    include: { contact: true, template: true, booking: true },
  });
  if (!contract) notFound();

  const [contacts, profile] = await Promise.all([
    db.contact.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } }),
    getStudioProfile(user.id),
  ]);

  return (
    <ContractEditor
      contract={{
        id: contract.id,
        title: contract.title,
        body: contract.body,
        status: contract.status,
        derived: contractDisplayStatus(contract),
        token: contract.token,
        contactId: contract.contactId ?? "",
        contactName: contract.contact?.name ?? "",
        templateName: contract.template?.name ?? "",
        bookingTitle: contract.booking?.title ?? "",
        expiresAt: contract.expiresAt ? contract.expiresAt.toISOString().slice(0, 10) : "",
        scheduledSendAt: contract.scheduledSendAt
          ? new Date(contract.scheduledSendAt.getTime() - contract.scheduledSendAt.getTimezoneOffset() * 60000)
              .toISOString()
              .slice(0, 16)
          : "",
        secondSignerEmail: contract.secondSignerEmail,
        signerName: contract.signerName,
        signedAt: contract.signedAt?.toISOString() ?? "",
        signerIp: contract.signerIp,
        signerUserAgent: contract.signerUserAgent,
        secondSignerName: contract.secondSignerName,
        secondSignedAt: contract.secondSignedAt?.toISOString() ?? "",
        secondSignerIp: contract.secondSignerIp,
        secondSignerUserAgent: contract.secondSignerUserAgent,
        sentAt: contract.sentAt?.toISOString() ?? "",
        brandLogoUrl: contract.brandLogoUrl,
        brandColor: contract.brandColor,
        headerImageUrl: contract.headerImageUrl,
        signatureImage: contract.signatureImage,
        secondSignatureImage: contract.secondSignatureImage,
        requireBusinessSignature: contract.requireBusinessSignature,
        businessSignerName: contract.businessSignerName,
        businessSignatureImage: contract.businessSignatureImage,
        businessSignedAt: contract.businessSignedAt?.toISOString() ?? "",
        fields: parseContractFields(contract.fieldsJson),
        fieldValues: parseFieldValues(contract.fieldValues),
      }}
      businessName={user.businessName || user.name}
      signerDefaultName={user.name}
      smartFields={SMART_FIELDS}
      customVariables={parseCustomVariables(profile.customVariablesJson)}
      contacts={contacts.map((c) => ({ id: c.id, name: c.name }))}
    />
  );
}
