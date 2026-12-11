import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { brandFor, brandVars } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";
import { db } from "@/lib/db";
import { parseQuestionFields } from "@/lib/form-fields";
import { PublicQuestionnaireForm } from "./public-questionnaire-form";

export const dynamic = "force-dynamic";

async function load(token: string) {
  const link = await db.questionnaireLink.findUnique({ where: { token } });
  if (!link) return null;
  const q = await db.questionnaire.findFirst({ where: { id: link.questionnaireId, userId: link.userId } });
  const user = await db.user.findUnique({ where: { id: link.userId } });
  return q && user ? { link, q, user } : null;
}

export async function generateMetadata(props: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const params = await props.params;
  const d = await load(params.token);
  return { title: d ? `${d.link.title || d.q.name}, ${d.user.businessName || d.user.name}` : "Questionnaire" };
}

// M54: public questionnaire link, one link that collects many submissions.
export default async function PublicQuestionnaireLinkPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const d = await load(params.token);
  if (!d) notFound();
  const { link, q, user } = d;
  const brand = await brandFor(user.id);
  const business = user.businessName || user.name;
  return (
    <div className="min-h-screen bg-neutral-50 text-ink py-10 px-4 branded" style={brandVars(brand)}>
      <div className="max-w-xl mx-auto">
        <div className="mb-3">
          <BrandMark brand={brand} />
        </div>
        <h1 className="font-display text-2xl text-center mb-8">{link.title || q.name}</h1>
        {link.active ? (
          <PublicQuestionnaireForm token={params.token} fields={parseQuestionFields(q.fields)} feedback={q.kind === "FEEDBACK"} business={business} />
        ) : (
          <p className="card p-6 text-center text-sm text-neutral-600">
            This questionnaire is closed right now. Contact {business} if you still want to send your answers.
          </p>
        )}
        <p className="text-center text-xs text-neutral-400 mt-8">{business} · powered by Pixora</p>
      </div>
    </div>
  );
}
