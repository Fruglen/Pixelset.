import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { SMART_FIELDS, getStudioProfile } from "@/lib/studio";
import { parseContractFields } from "@/lib/contract-docs";
import { parseCustomVariables } from "@/lib/contract-vars";
import { TemplateEditor } from "./template-editor";

export const dynamic = "force-dynamic";

export default async function TemplateEditPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const template = await db.contractTemplate.findFirst({ where: { id: params.id, userId: user.id } });
  if (!template) notFound();

  const profile = await getStudioProfile(user.id);

  return (
    <TemplateEditor
      template={{
        id: template.id,
        name: template.name,
        body: template.body,
        brandLogoUrl: template.brandLogoUrl,
        brandColor: template.brandColor,
        headerImageUrl: template.headerImageUrl,
        requireBusinessSignature: template.requireBusinessSignature,
        fields: parseContractFields(template.fieldsJson),
      }}
      smartFields={SMART_FIELDS}
      customVariables={parseCustomVariables(profile.customVariablesJson)}
    />
  );
}
