import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logStudioMessage } from "@/lib/studio";
import { upsertContact } from "@/lib/contact-sync";
import { notify } from "@/lib/notify";
import { answersAsText, parseQuestionFields, validateAnswers } from "@/lib/form-fields";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// M54: public questionnaire link. Anyone with the link can submit, as many
// times as needed (one submission per person). Each submission creates or
// updates the Contact, is stored as a QuestionnaireResponse (the same place
// sent questionnaires and booking answers go, so it shows under the
// questionnaire's Responses), lands in the Studio inbox and notifies the
// photographer.
//
// Abuse guard: every submission attempt from one IP to one link counts
// against the shared limiter (10 per 15 minutes), successful or not. The
// check and the record run with no await in between, so a parallel burst
// cannot slip past the counter.
export async function POST(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const key = rateLimitKey("questionnaire-link", req.headers, params.token);
  const wait = retryAfterSeconds(key);
  if (wait > 0) return tooManyAttempts(wait);
  recordFailure(key);

  const link = await db.questionnaireLink.findUnique({ where: { token: params.token } });
  if (!link || !link.active) return NextResponse.json({ error: "This questionnaire is not accepting answers right now." }, { status: 404 });
  const q = await db.questionnaire.findFirst({ where: { id: link.questionnaireId, userId: link.userId } });
  if (!q) return NextResponse.json({ error: "This questionnaire is not accepting answers right now." }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  if (typeof body.website === "string" && body.website) return NextResponse.json({ ok: true }); // honeypot
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 200) : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 200) : "";
  const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 50) : "";
  if (!name) return NextResponse.json({ error: "Enter your name", fieldId: "__name" }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email", fieldId: "__email" }, { status: 400 });

  const fields = parseQuestionFields(q.fields);
  const check = validateAnswers(fields, body.answers);
  if (!check.ok) return NextResponse.json({ error: check.error, fieldId: check.fieldId }, { status: 400 });

  const contact = await upsertContact(link.userId, email, name, "WEBSITE_FORM", { phone, tag: "questionnaire" });
  await db.questionnaireResponse.create({
    data: {
      questionnaireId: q.id,
      contactId: contact?.id ?? null,
      respondentName: name,
      respondentEmail: email,
      answers: JSON.stringify({ ...check.answers, __via: "link" }),
      testimonial: q.kind === "FEEDBACK" && body.testimonial === true,
    },
  });
  await db.questionnaireLink.update({ where: { id: link.id }, data: { submissions: { increment: 1 } } });
  const title = link.title || q.name;
  await notify(link.userId, "QUESTIONNAIRE_COMPLETED", `${name} answered ${title}`, "Public link", `/studio/questionnaires/${q.id}`);
  await logStudioMessage(link.userId, {
    kind: "QUESTIONNAIRE",
    name,
    email,
    subject: `Questionnaire answered: ${title}`,
    body: answersAsText(fields, check.answers) || "(no answers)",
    meta: [phone ? `Phone ${phone}` : "", "Public questionnaire link"].filter(Boolean).join(" · "),
    read: false,
  });
  return NextResponse.json({ ok: true });
}
