import Link from "next/link";
import { DeviceCheck } from "../system-check";

export const metadata = { title: "What the editor needs · Pixora Editor" };

// E04: the editor's system requirements, written plainly, with a live check of
// the device the photographer is using right now.

const BROWSERS = [
  { name: "Chrome", note: "Current version on Windows, Mac, ChromeOS and Android. Installs as an app and opens RAW files from your folders." },
  { name: "Edge", note: "Current version on Windows and Mac. Same as Chrome." },
  { name: "Safari", note: "Current version on Mac, iPhone and iPad. Opens HEIC photos straight from your device. Add to Dock or Home Screen to use it as an app." },
  { name: "Firefox", note: "Current version. Everything works in a browser tab; Firefox can't install the editor as an app or open whole folders." },
];

export default function EditorRequirementsPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 pb-16 pt-2 sm:px-0">
      <p className="sheet-label">Pixora Editor</p>
      <h1 className="mt-1 font-display text-[34px] leading-none tracking-[-0.03em]">What the editor needs</h1>
      <p className="mt-3 text-base text-neutral-600">
        The editor runs in your web browser. Your photos are processed on your own computer or phone, so a faster device
        means faster edits and exports. There is nothing to download.
      </p>

      <section className="mt-8">
        <h2 className="font-display text-[22px]">This device</h2>
        <div className="card mt-3 p-4">
          <DeviceCheck showHelpLink={false} />
        </div>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-[22px]">Browsers</h2>
        <p className="mt-1 text-sm text-neutral-600">Use the current version of one of these. Older versions may be slow or miss features.</p>
        <ul className="mt-3 border-t border-neutral-200">
          {BROWSERS.map((b) => (
            <li key={b.name} className="border-b border-neutral-200 py-3">
              <p className="font-bold text-base text-ink">{b.name}</p>
              <p className="text-sm text-neutral-600">{b.note}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-[22px]">Computer</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-base text-ink">
          <li>
            <b>8 GB of memory or more</b> is recommended for full-size editing of 45 MP RAW files. With 4 GB the editor works, but
            big exports take longer.
          </li>
          <li>A processor with 4 or more cores. Exports of many photos use all of them.</li>
          <li>Free disk space for your exports (a full-size JPEG is usually 10 to 30 MB).</li>
          <li>Any screen from a laptop up. A second screen is not needed.</li>
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-[22px]">Phones and tablets</h2>
        <p className="mt-2 text-base text-ink">
          The editor works on phones for culling (picking and rejecting) and quick edits. Use a computer for large batches,
          full-size exports and detailed retouching.
        </p>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-[22px]">Photos you can open</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-base text-ink">
          <li>JPEG and PNG, in every browser.</li>
          <li>
            Camera RAW (Sony ARW, Canon CR2, CR3 and CRW, Nikon NEF, Fujifilm RAF, Olympus ORF, Pentax PEF, Panasonic RW2 and
            RAW, Adobe DNG). The editor works from the full-size preview your camera stores inside each RAW file.
          </li>
          <li>HEIC from iPhone, in Safari. In other browsers, upload them to a gallery or save them as JPEG first.</li>
          <li>TIFF, in Safari.</li>
        </ul>
        <p className="mt-2 text-sm text-neutral-600">
          Photos you open from your device stay on your device. They are not uploaded unless you publish them to a gallery.
        </p>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-[22px]">Install it like an app</h2>
        <p className="mt-2 text-base text-ink">
          In Chrome or Edge, use <b>Install app</b> in the editor. On a Mac with Safari, choose <b>File &gt; Add to Dock</b>. On
          iPhone and iPad, tap <b>Share &gt; Add to Home Screen</b>. The installed editor opens in its own window, can open
          your photo files directly, keeps working without internet for photos already on your device, and updates itself.
        </p>
      </section>

      <p className="mt-10">
        <Link href="/editor" className="btn-primary h-11">
          Back to the editor
        </Link>
      </p>
    </div>
  );
}
