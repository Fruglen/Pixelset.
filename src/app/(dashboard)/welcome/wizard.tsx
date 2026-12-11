"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UPLOAD_LIMITS_TEXT, clientLimitError, uploadOne } from "@/lib/upload-client";
import { CheckIcon, CreditCardIcon, GalleryIcon, HeartIcon, SettingsIcon } from "@/components/icons";

// GLE-150: one first-run flow in two phases.
//   tour  - six skippable screens explaining Pixora, the last one saves the
//           photographer's details (PATCH /api/account).
//   setup - the original first gallery + add photos steps (unchanged behaviour).
//   done  - shown only when setup is skipped before a gallery exists.

type Phase = "tour" | "setup" | "done";

const TOUR_LENGTH = 6;
const fieldLabel = "block text-sm font-medium text-neutral-700 mb-1";
const tall = "min-h-11"; // 44px touch target

export default function WelcomeWizard({
  name: initialName,
  businessName: initialBusiness,
  timezone: initialTz,
  timezones,
}: {
  name: string;
  businessName: string;
  timezone: string;
  timezones: string[];
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const [phase, setPhase] = useState<Phase>("tour");
  const [tourStep, setTourStep] = useState(0);
  const [step, setStep] = useState(1); // setup: 1 first gallery, 2 add photos
  const [shown, setShown] = useState(true);
  const [name, setName] = useState(initialName);
  const [businessName, setBusinessName] = useState(initialBusiness);
  const [timezone, setTimezone] = useState(initialTz);
  const [galleryName, setGalleryName] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [created, setCreated] = useState<{ id: string; slug: string; setId: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploaded, setUploaded] = useState(0);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);

  const firstName = (name.trim() || initialName).split(" ")[0];

  // Opacity-only fade between screens. motion-safe: keeps it off under
  // prefers-reduced-motion, matching .page-enter in globals.css.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setShown(false);
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    // The gallery name field autofocuses itself; every other screen moves focus to its heading.
    if (!(phase === "setup" && step === 1)) headingRef.current?.focus();
    return () => cancelAnimationFrame(id);
  }, [phase, tourStep, step]);

  function goTour(n: number) {
    setError("");
    setTourStep(n);
  }

  function startSetup() {
    setError("");
    setPhase("setup");
    setStep(1);
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, businessName, timezone, watermarkText: businessName || undefined }),
    });
    setBusy(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Could not save");
      return;
    }
    router.refresh();
    startSetup();
  }

  async function createGallery(e: React.FormEvent) {
    e.preventDefault();
    if (!galleryName.trim()) return;
    setBusy(true);
    setError("");
    const res = await fetch("/api/collections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: galleryName.trim(), eventDate: eventDate || null }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBusy(false);
      setError(d.error || "Could not create the gallery");
      return;
    }
    setBusy(false);
    // GLE-123: a default preset may generate secrets, shown only this once.
    const secrets = [
      d.generated?.password ? `Gallery password: ${d.generated.password}` : "",
      d.generated?.pin ? `Download PIN: ${d.generated.pin}` : "",
    ].filter(Boolean);
    if (secrets.length) alert(`${secrets.join("\n")}\n\nCopy these now. They cannot be shown again.`);
    setCreated({ id: d.id, slug: d.slug, setId: d.setId ?? "" });
    setStep(2);
  }

  async function upload(files: FileList | File[] | null) {
    if (!files || !created?.setId) return;
    const list = Array.from(files);
    setBusy(true);
    for (const f of list) {
      const pre = clientLimitError(f);
      const err = pre ?? (await uploadOne(created.id, created.setId, f, () => {}));
      if (err) setUploadErrors((x) => [...x, err]);
      else setUploaded((n) => n + 1);
    }
    setBusy(false);
  }

  async function markOnboarded() {
    await fetch("/api/account", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ onboarded: true }) });
  }

  async function finish() {
    await markOnboarded();
    router.push(created ? `/collections/${created.id}` : "/collections");
    router.refresh();
  }

  async function skipSetup() {
    if (created) return finish();
    setPhase("done");
    await markOnboarded();
  }

  const fade = `motion-safe:transition-opacity motion-safe:duration-200 ${shown ? "opacity-100" : "opacity-0"}`;
  const heading = "font-display text-2xl sm:text-3xl outline-none";

  return (
    <div className="max-w-xl mx-auto">
      {phase === "tour" && (
        <>
          <TourProgress step={tourStep} />
          <div className={`card p-6 ${fade}`}>
            {tourStep === 0 && (
              <div className="space-y-5">
                <div>
                  <p className="text-sm text-neutral-500">Pixora</p>
                  <h1 ref={headingRef} tabIndex={-1} className={`${heading} mt-1`}>
                    Welcome, {firstName}
                  </h1>
                  <p className="text-sm text-neutral-600 mt-2">
                    Deliver galleries and films, collect deposits and send contracts from one place. This tour takes about a minute.
                  </p>
                </div>
                <ul className="divide-y divide-neutral-100 border-y border-neutral-100 text-sm">
                  <TourRow icon={<GalleryIcon className="h-4 w-4" />}>Galleries that keep every photo&rsquo;s shape</TourRow>
                  <TourRow icon={<HeartIcon className="h-4 w-4" />}>Clients watch, comment and pick favorites</TourRow>
                  <TourRow icon={<CreditCardIcon className="h-4 w-4" />}>Deposits you confirm before the contract goes out</TourRow>
                  <TourRow icon={<SettingsIcon className="h-4 w-4" />}>Your name, colours and language</TourRow>
                </ul>
                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                  <button className={`btn-secondary ${tall}`} onClick={startSetup}>
                    Skip the tour
                  </button>
                  <button className={`btn-primary ${tall}`} onClick={() => goTour(1)}>
                    Show me around
                  </button>
                </div>
              </div>
            )}

            {tourStep === 1 && (
              <TourScreen
                headingRef={headingRef}
                title="Every photo keeps its shape"
                body="Portraits stay portrait and landscapes stay landscape. Clients can also play the gallery on their TV by typing a six-character pairing code."
                visual={
                  <div className="flex items-end gap-3">
                    <div className="h-24 w-16 rounded-md bg-neutral-200" aria-hidden="true" />
                    <div className="h-16 w-24 rounded-md bg-neutral-200" aria-hidden="true" />
                    <div className="ml-auto flex flex-col items-center gap-1" aria-hidden="true">
                      <div className="flex h-16 w-28 items-center justify-center rounded-md border-2 border-neutral-800">
                        <span className="font-mono text-xs text-neutral-800">K7M4QR</span>
                      </div>
                      <div className="h-1 w-8 rounded-full bg-neutral-300" />
                    </div>
                  </div>
                }
                onBack={() => goTour(0)}
                onNext={() => goTour(2)}
                onSkip={startSetup}
              />
            )}

            {tourStep === 2 && (
              <TourScreen
                headingRef={headingRef}
                title="Clients watch and react"
                body="Label videos as Trailer, Highlights, Ceremony or Wedding Film. Play All runs them back to back. Comments pin to the exact timecode, and favorites come back to you with Lightroom-ready filenames."
                visual={
                  <div className="divide-y divide-neutral-100 rounded-md border border-neutral-200 text-xs" aria-hidden="true">
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="font-medium text-neutral-800">Play All</span>
                      <span className="text-neutral-500">2 films</span>
                    </div>
                    <PlaylistRow label="Trailer" length="1:48" />
                    <PlaylistRow label="Ceremony" length="22:10" />
                    <div className="flex items-start gap-2 px-3 py-2">
                      <span className="font-mono text-neutral-800">01:42</span>
                      <span className="text-neutral-600">Can we use this moment for the album cover?</span>
                    </div>
                  </div>
                }
                onBack={() => goTour(1)}
                onNext={() => goTour(3)}
                onSkip={startSetup}
              />
            )}

            {tourStep === 3 && (
              <TourScreen
                headingRef={headingRef}
                title="Get paid without chasing"
                body="Clients pay the deposit by Zelle, Cash App or Venmo to the details you save. Nothing is marked paid until you confirm it, and the contract goes out for signing only after that. You set the deposit percentage for each session."
                visual={
                  <ol className="space-y-2 text-xs" aria-hidden="true">
                    <DepositRow done label="Deposit 30% sent by Zelle" />
                    <DepositRow done label="You confirm the payment" />
                    <DepositRow label="Contract sent for signing" />
                  </ol>
                }
                onBack={() => goTour(2)}
                onNext={() => goTour(4)}
                onSkip={startSetup}
              />
            )}

            {tourStep === 4 && (
              <TourScreen
                headingRef={headingRef}
                title="Make it yours"
                body="Your studio name, logo and brand colour appear on galleries, contracts and emails. Your timezone sets when galleries expire. The dashboard is available in English, Spanish and Portuguese."
                visual={
                  <div className="rounded-md border border-neutral-200 text-xs" aria-hidden="true">
                    <div className="flex items-center gap-2 border-b border-neutral-100 px-3 py-2">
                      <span className="h-5 w-5 rounded-full bg-neutral-800" />
                      <span className="font-medium text-neutral-800">{businessName.trim() || "Your studio"}</span>
                      <span className="ml-auto h-3 w-8 rounded-full bg-neutral-400" />
                    </div>
                    <div className="flex gap-3 px-3 py-2 text-neutral-500">
                      <span className="text-neutral-800">English</span>
                      <span>Español</span>
                      <span>Português</span>
                    </div>
                  </div>
                }
                onBack={() => goTour(3)}
                onNext={() => goTour(5)}
                onSkip={startSetup}
              />
            )}

            {tourStep === 5 && (
              <form onSubmit={saveDetails} className="space-y-4">
                <div>
                  <h2 ref={headingRef} tabIndex={-1} className={heading}>
                    Your details
                  </h2>
                  <p className="text-sm text-neutral-600 mt-2">Your studio name is shown on galleries and used as your watermark text.</p>
                </div>
                <div>
                  <label className={fieldLabel} htmlFor="wz-name">
                    Your name
                  </label>
                  <input id="wz-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
                </div>
                <div>
                  <label className={fieldLabel} htmlFor="wz-business">
                    Studio or business name
                  </label>
                  <input id="wz-business" className="input" value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Studio name" autoComplete="organization" />
                </div>
                <div>
                  <label className={fieldLabel} htmlFor="wz-tz">
                    Timezone
                  </label>
                  <select id="wz-tz" className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                    {timezones.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </div>
                {error && <p className="text-sm text-red-600">{error}</p>}
                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                  <button type="button" className={`btn-secondary ${tall}`} onClick={() => goTour(4)}>
                    Back
                  </button>
                  <button className={`btn-primary ${tall}`} disabled={busy}>
                    {busy ? "Saving…" : "Save and continue"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </>
      )}

      {phase === "setup" && (
        <>
          <h1 ref={headingRef} tabIndex={-1} className={`${heading} mb-1`}>
            Set up your first gallery
          </h1>
          <p className="text-sm text-neutral-500 mb-5">Your free account is ready, no card needed.</p>
          <ol className="flex gap-5 mb-5 text-sm">
            {["First gallery", "Add photos"].map((label, i) => (
              <li key={label} className={`flex items-center gap-2 ${step === i + 1 ? "text-neutral-900 font-medium" : "text-neutral-400"}`}>
                <span className={`h-5 w-5 rounded-full flex items-center justify-center border text-xs ${step > i + 1 ? "bg-neutral-900 text-white border-neutral-900" : "border-current"}`}>
                  {step > i + 1 ? <CheckIcon className="h-3 w-3" /> : i + 1}
                </span>
                {label}
              </li>
            ))}
          </ol>

          {step === 1 && (
            <form onSubmit={createGallery} className={`card p-6 space-y-4 ${fade}`}>
              <div>
                <label className={fieldLabel} htmlFor="wz-gallery">
                  Gallery name
                </label>
                <input id="wz-gallery" className="input" value={galleryName} onChange={(e) => setGalleryName(e.target.value)} placeholder="e.g. Emma and James Wedding" autoFocus required />
              </div>
              <div>
                <label className={fieldLabel} htmlFor="wz-date">
                  Event date (optional)
                </label>
                <input id="wz-date" className="input" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
              </div>
              {error && <p className="text-sm text-red-600">{error}</p>}
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                <button type="button" className={`btn-secondary ${tall}`} onClick={skipSetup} disabled={busy}>
                  Skip setup
                </button>
                <button className={`btn-primary ${tall}`} disabled={busy}>
                  {busy ? "Creating…" : "Create gallery"}
                </button>
              </div>
            </form>
          )}

          {step === 2 && created && (
            <div className={`card p-6 space-y-4 ${fade}`}>
              <p className="text-sm">
                Gallery created at <span className="font-mono">/g/{created.slug}</span>. Add a few photos now, or do it later from the Photos tab.
              </p>
              <input ref={fileRef} type="file" multiple accept="image/*" className="hidden" onChange={(e) => upload(e.target.files)} />
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  upload(e.dataTransfer.files);
                }}
                className={`rounded-lg border-2 border-dashed p-8 text-center cursor-pointer ${drag ? "border-neutral-900 bg-neutral-100" : "border-neutral-300"}`}
              >
                <p className="text-sm font-medium">{busy ? "Uploading…" : "Drag photos here or click to choose"}</p>
                <p className="text-xs text-neutral-400 mt-1">{UPLOAD_LIMITS_TEXT}</p>
              </div>
              {uploaded > 0 && <p className="text-sm text-ok-600">{uploaded} photo{uploaded === 1 ? "" : "s"} uploaded.</p>}
              {uploadErrors.map((e) => (
                <p key={e} className="text-xs text-red-600">
                  {e}
                </p>
              ))}
              <div className="flex justify-end">
                <button className={`btn-primary ${tall}`} onClick={finish} disabled={busy}>
                  {uploaded > 0 ? "Open my gallery" : "Finish, open my gallery"}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {phase === "done" && (
        <div className={`card p-6 space-y-4 ${fade}`}>
          <h1 ref={headingRef} tabIndex={-1} className={heading}>
            Your account is ready
          </h1>
          <p className="text-sm text-neutral-600">Create a gallery when you have photos to share, and find this tour again in the Help centre.</p>
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <Link href="/dashboard" className={`btn-secondary ${tall}`}>
              Go to the dashboard
            </Link>
            <Link href="/collections?new=1" className={`btn-primary ${tall}`}>
              Create your first gallery
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function TourProgress({ step }: { step: number }) {
  return (
    <div className="flex items-center justify-between mb-4">
      <p className="text-sm text-neutral-500" aria-live="polite">
        Step {step + 1} of {TOUR_LENGTH}
      </p>
      <div className="flex gap-1.5" aria-hidden="true">
        {Array.from({ length: TOUR_LENGTH }, (_, i) => (
          <span key={i} className={`h-1.5 w-1.5 rounded-full ${i <= step ? "bg-neutral-800" : "bg-neutral-300"}`} />
        ))}
      </div>
    </div>
  );
}

function TourRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 py-2.5 text-neutral-700">
      <span className="flex h-4 w-4 shrink-0 text-neutral-500">{icon}</span>
      {children}
    </li>
  );
}

function TourScreen({
  headingRef,
  title,
  body,
  visual,
  onBack,
  onNext,
  onSkip,
}: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  title: string;
  body: string;
  visual: ReactNode;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h2 ref={headingRef} tabIndex={-1} className="font-display text-2xl sm:text-3xl outline-none">
          {title}
        </h2>
        <p className="text-sm text-neutral-600 mt-2">{body}</p>
      </div>
      <div className="rounded-lg bg-neutral-50 p-4">{visual}</div>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button className={`text-sm text-neutral-500 underline ${tall}`} onClick={onSkip}>
          Skip the tour
        </button>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <button className={`btn-secondary ${tall}`} onClick={onBack}>
            Back
          </button>
          <button className={`btn-primary ${tall}`} onClick={onNext}>
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

function PlaylistRow({ label, length }: { label: string; length: string }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <span className="h-6 w-10 shrink-0 rounded-sm bg-neutral-200" />
      <span className="rounded-sm border border-neutral-200 px-1.5 py-0.5 text-neutral-600">{label}</span>
      <span className="ml-auto font-mono text-neutral-500">{length}</span>
    </div>
  );
}

function DepositRow({ label, done = false }: { label: string; done?: boolean }) {
  return (
    <li className="flex items-center gap-3">
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${done ? "border-neutral-800 bg-neutral-800 text-white" : "border-neutral-300"}`}>
        {done ? <CheckIcon className="h-3 w-3" /> : null}
      </span>
      <span className={done ? "text-neutral-800" : "text-neutral-500"}>{label}</span>
    </li>
  );
}
