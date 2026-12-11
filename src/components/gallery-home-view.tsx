// GLE-214: the gallery homepage layout (cover, recent galleries, about,
// contact, footer). Pure presentational, so the public /gh page and the
// Homepage editor's live preview render exactly the same thing.

export type HomeCollection = { id: string; slug: string; name: string; dateLabel: string; cover: string; tags?: string[] };

export type HomeViewData = {
  businessName: string;
  title: string;
  logoUrl: string;
  collections: HomeCollection[];
  about: string;
  contact: { email: string; phone: string; address: string };
  year: number;
  // Gallery build 2026-12-11 (G88, G99)
  tags?: string[];
  activeTag?: string;
  folders?: { name: string; slug: string; count: number; locked: boolean }[];
};

export function GalleryHomeView({ data, linkBase = "/g/", interactive = true }: { data: HomeViewData; linkBase?: string; interactive?: boolean }) {
  const featured = data.collections[0];
  const recent = data.collections;
  const name = data.businessName || data.title || "Client Galleries";
  const href = (c: HomeCollection) => (interactive ? `${linkBase}${c.slug}` : undefined);
  const hasContact = data.contact.email || data.contact.phone || data.contact.address;
  return (
    <div className="bg-white text-neutral-900">
      <header className="px-6 py-6 flex items-center justify-center border-b border-neutral-100">
        {data.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.logoUrl} alt={name} className="max-h-12 max-w-[200px] object-contain" />
        ) : (
          <p className="text-sm font-semibold tracking-[0.3em] uppercase">{name}</p>
        )}
      </header>

      <section className="relative h-[420px] bg-neutral-200 overflow-hidden">
        {featured?.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={featured.cover} alt={featured.name} className="absolute inset-0 w-full h-full object-cover" />
        ) : null}
        <div className="absolute inset-0 bg-black/30" />
        <div className="relative h-full flex flex-col items-center justify-center text-center text-white px-6">
          <p className="text-xs tracking-[0.3em] uppercase opacity-90">{data.title || name}</p>
          <h1 className="text-3xl sm:text-4xl font-light tracking-wide uppercase mt-3">{featured ? featured.name : name}</h1>
          {featured?.dateLabel ? <p className="text-sm mt-2 opacity-90">{featured.dateLabel}</p> : null}
          {featured ? (
            <a href={href(featured)} className="mt-6 border border-white px-6 py-2 text-xs tracking-[0.25em] uppercase hover:bg-white hover:text-neutral-900 transition-colors">
              View Gallery
            </a>
          ) : null}
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-6 py-14">
        <h2 className="text-center text-xs tracking-[0.3em] uppercase text-neutral-500 mb-8">Recent Galleries</h2>
        {data.tags && data.tags.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-2 mb-8" data-testid="home-tags">
            <a href={interactive ? "?" : undefined} className={`px-4 py-2.5 rounded-full text-xs tracking-wide border ${!data.activeTag ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-200 text-neutral-600"}`}>
              All
            </a>
            {data.tags.map((t) => (
              <a
                key={t}
                href={interactive ? `?tag=${encodeURIComponent(t)}` : undefined}
                className={`px-4 py-2.5 rounded-full text-xs tracking-wide border ${data.activeTag === t ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-200 text-neutral-600"}`}
              >
                {t}
              </a>
            ))}
          </div>
        ) : null}
        {recent.length === 0 ? (
          <p className="text-center text-sm text-neutral-500">No galleries to show yet.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {recent.map((c) => (
              <a key={c.id} href={href(c)} className="group block">
                <div className="aspect-[4/3] bg-neutral-100 overflow-hidden">
                  {c.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.cover} alt={c.name} className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform" />
                  ) : null}
                </div>
                <p className="mt-3 text-sm tracking-wide uppercase">{c.name}</p>
                {c.dateLabel ? <p className="text-xs text-neutral-500">{c.dateLabel}</p> : null}
              </a>
            ))}
          </div>
        )}
      </section>

      {data.folders && data.folders.length > 0 ? (
        <section className="max-w-5xl mx-auto px-6 pb-14" data-testid="home-folders">
          <h2 className="text-center text-xs tracking-[0.3em] uppercase text-neutral-500 mb-8">Folders</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.folders.map((f) => (
              <a key={f.slug} href={interactive ? `/folder/${f.slug}` : undefined} className="block border border-neutral-200 rounded-lg px-5 py-4 hover:border-neutral-400">
                <p className="text-sm tracking-wide uppercase">{f.name}</p>
                <p className="text-xs text-neutral-500 mt-1">
                  {f.count} {f.count === 1 ? "gallery" : "galleries"}
                  {f.locked ? " · password needed" : ""}
                </p>
              </a>
            ))}
          </div>
        </section>
      ) : null}

      {data.about ? (
        <section className="bg-neutral-50 px-6 py-14">
          <div className="max-w-2xl mx-auto text-center">
            <h2 className="text-xs tracking-[0.3em] uppercase text-neutral-500 mb-5">About</h2>
            <p className="text-sm leading-relaxed text-neutral-700 whitespace-pre-line">{data.about}</p>
          </div>
        </section>
      ) : null}

      {hasContact ? (
        <section className="px-6 py-14">
          <div className="max-w-2xl mx-auto text-center">
            <h2 className="text-xs tracking-[0.3em] uppercase text-neutral-500 mb-5">Contact</h2>
            <div className="text-sm text-neutral-700 space-y-1">
              {data.contact.email ? <p>{data.contact.email}</p> : null}
              {data.contact.phone ? <p>{data.contact.phone}</p> : null}
              {data.contact.address ? <p className="whitespace-pre-line">{data.contact.address}</p> : null}
            </div>
          </div>
        </section>
      ) : null}

      <footer className="border-t border-neutral-100 px-6 py-6 text-center text-xs text-neutral-500">
        © {data.year} {name}
      </footer>
    </div>
  );
}
