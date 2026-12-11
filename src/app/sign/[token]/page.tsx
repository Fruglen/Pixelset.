import { notFound } from "next/navigation";
import { brandFor } from "@/lib/brand";
import { documentTheme, docVars } from "@/lib/doc-theme";
import { DocThemeHead } from "@/components/doc-theme-head";
import { BrandMark } from "@/components/brand-mark";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { applyScheduledSends } from "@/lib/studio";
import { contractDisplayStatus, initialFieldValues, parseContractFields, parseFieldValues, signingState } from "@/lib/contract-docs";
import { ContractFillProvider, LiveContractDocument } from "@/components/contract-document";
import { PrintButton } from "./print-button";
import { formatDateTime } from "@/lib/utils";
import { SignForm } from "./sign-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Sign agreement" };

export default async function SignPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  await applyScheduledSends(undefined, params.token);
  const contract = await db.contract.findUnique({
    where: { token: params.token },
    include: { user: true },
  });
  if (!contract || contract.status === "DRAFT") notFound();
  const derived = contractDisplayStatus(contract);
  const business = contract.user.businessName || contract.user.name;
  const state = signingState(contract);

  const needsFirst = !contract.signedAt;
  const needsSecond = !!contract.signedAt && !!contract.secondSignerEmail && !contract.secondSignedAt;
  // M59: fill-in fields; the first client signer fills the CLIENT ones.
  const fields = parseContractFields(contract.fieldsJson);
  const saved = parseFieldValues(contract.fieldValues);
  const canSign = derived !== "EXPIRED" && derived !== "SIGNED" && (needsFirst || needsSecond);
  const myFields = canSign && needsFirst ? fields.filter((f) => f.signer === "CLIENT") : [];
  const startValues = canSign && needsFirst ? { ...saved, ...initialFieldValues(myFields, saved) } : saved;

  // Phase 5B platform: the contract's own branding wins; otherwise the account brand applies.
  const brand = await brandFor(contract.userId);
  // Fix batch 2026-11-20: site palette + font theme for the document
  const theme = await documentTheme(contract.userId);
  const accent = /^#[0-9a-fA-F]{6}$/.test(contract.brandColor) ? contract.brandColor : theme.accent;
  const logoUrl = contract.brandLogoUrl || brand.logoUrl;

  return (
    <div className="min-h-screen bg-neutral-50 text-ink py-10 px-4 branded doc-themed print-area" style={docVars(theme)} data-doc-palette={theme.paletteId} data-doc-font={theme.fontThemeId}>
      <DocThemeHead theme={theme} />
      <ContractFillProvider initial={startValues}>
      <div className="max-w-2xl mx-auto">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt={`${business} logo`} className="mx-auto max-h-16 max-w-[220px] object-contain mb-3" />
        ) : null}
        <p className="text-center text-xs uppercase tracking-[0.25em] text-neutral-400 mb-2" style={accent ? { color: accent } : undefined}>
          {business}
        </p>
        <h1 className="font-display text-2xl text-center mb-8">{contract.title}</h1>

        {/* PDF-style document */}
        <div className="bg-white border border-neutral-200 shadow-sm rounded-sm overflow-hidden" style={accent ? { borderTop: `4px solid ${accent}` } : undefined}>
          {contract.headerImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={contract.headerImageUrl} alt="" className="w-full h-40 sm:h-52 object-cover" />
          ) : null}
          <div className="px-6 sm:px-10 py-12">
          <LiveContractDocument
            body={contract.body}
            fields={fields}
            activeSigner={myFields.length ? "CLIENT" : null}
            businessName={business}
            className="text-sm leading-relaxed text-neutral-800"
          />

          <div className="mt-12 pt-6 border-t border-neutral-200 grid sm:grid-cols-2 gap-8 text-sm">
            <div>
              <p className="text-xs uppercase tracking-wide text-neutral-400 mb-2">Client signature</p>
              {contract.signedAt ? (
                <>
                  {contract.signatureImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={contract.signatureImage} alt={`Signature of ${contract.signerName}`} className="h-16 max-w-full object-contain" />
                  ) : (
                    <p className="font-display italic text-2xl">{contract.signerName}</p>
                  )}
                  {contract.signatureImage ? <p className="text-sm">{contract.signerName}</p> : null}
                  <p className="text-xs text-neutral-500 mt-1">
                    Signed {formatDateTime(contract.signedAt)}
                    <br />
                    IP {contract.signerIp}
                    <br />
                    <span className="break-all">{contract.signerUserAgent.slice(0, 80)}</span>
                  </p>
                </>
              ) : (
                <p className="text-neutral-400 italic border-b border-neutral-300 pb-6">Awaiting signature</p>
              )}
            </div>
            {contract.secondSignerEmail ? (
              <div>
                <p className="text-xs uppercase tracking-wide text-neutral-400 mb-2">
                  Second signer ({contract.secondSignerEmail})
                </p>
                {contract.secondSignedAt ? (
                  <>
                    {contract.secondSignatureImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={contract.secondSignatureImage} alt={`Signature of ${contract.secondSignerName}`} className="h-16 max-w-full object-contain" />
                    ) : (
                      <p className="font-display italic text-2xl">{contract.secondSignerName}</p>
                    )}
                    {contract.secondSignatureImage ? <p className="text-sm">{contract.secondSignerName}</p> : null}
                    <p className="text-xs text-neutral-500 mt-1">
                      Signed {formatDateTime(contract.secondSignedAt)}
                      <br />
                      IP {contract.secondSignerIp}
                      <br />
                      <span className="break-all">{contract.secondSignerUserAgent.slice(0, 80)}</span>
                    </p>
                  </>
                ) : (
                  <p className="text-neutral-400 italic border-b border-neutral-300 pb-6">Awaiting signature</p>
                )}
              </div>
            ) : null}
            {state.businessNeeded || state.businessSigned ? (
              <div>
                <p className="text-xs uppercase tracking-wide text-neutral-400 mb-2">{business}</p>
                {contract.businessSignedAt ? (
                  <>
                    {contract.businessSignatureImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={contract.businessSignatureImage} alt={`Signature of ${contract.businessSignerName}`} className="h-16 max-w-full object-contain" />
                    ) : (
                      <p className="font-display italic text-2xl">{contract.businessSignerName}</p>
                    )}
                    {contract.businessSignatureImage ? <p className="text-sm">{contract.businessSignerName}</p> : null}
                    <p className="text-xs text-neutral-500 mt-1">Signed for {business}, {formatDateTime(contract.businessSignedAt)}</p>
                  </>
                ) : (
                  <p className="text-neutral-400 italic border-b border-neutral-300 pb-6">Awaiting {business}&apos;s signature</p>
                )}
              </div>
            ) : null}
          </div>
          </div>
        </div>

        <div className="mt-8">
          {derived === "EXPIRED" ? (
            <p className="text-center text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-4 py-3">
              This agreement expired{contract.expiresAt ? ` on ${formatDateTime(contract.expiresAt)}` : ""} and can no
              longer be signed. Contact {business} for a new copy.
            </p>
          ) : derived === "SIGNED" ? (
            <div className="text-center space-y-3 no-print">
              <p className="text-sm text-ok-700 bg-ok-50 border border-ok-200 rounded-md px-4 py-3">
                This agreement is fully signed. Keep this page link as your copy, a signed copy email is sent to each signer when email is connected.
              </p>
              <PrintButton />
            </div>
          ) : canSign ? (
            <SignForm
              accent={accent}
              token={params.token}
              secondSigner={needsSecond}
              expiresAt={contract.expiresAt ? formatDateTime(contract.expiresAt) : ""}
              fields={myFields}
            />
          ) : derived === "AWAITING_BUSINESS" ? (
            <div className="text-center space-y-3 no-print">
              <p className="text-sm text-blue-800 bg-blue-50 border border-blue-200 rounded-md px-4 py-3">
                Thank you, your signature is recorded. {business} countersigns next, and you&apos;ll get the fully signed copy by email.
              </p>
              <PrintButton />
            </div>
          ) : null}
        </div>
      </div>
      </ContractFillProvider>
    </div>
  );
}
