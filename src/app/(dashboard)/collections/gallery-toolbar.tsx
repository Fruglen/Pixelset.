"use client";

// Run 3 wave A: Pixieset Client Gallery page header — title, search, "Sort by",
// grid/list toggles and the primary action.
export function GalleryToolbar({
  title,
  search,
  onSearch,
  searchPlaceholder,
  sort,
  onSort,
  sortOptions,
  view,
  onView,
  action,
}: {
  title: string;
  search: string;
  onSearch: (v: string) => void;
  searchPlaceholder: string;
  sort: string;
  onSort: (v: string) => void;
  sortOptions: { id: string; label: string }[];
  view: "grid" | "list";
  onView: (v: "grid" | "list") => void;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
      <h1 className="text-2xl font-semibold text-neutral-900">{title}</h1>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <svg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input className="input !pl-9 !w-44 sm:!w-56 !py-2" value={search} placeholder={searchPlaceholder} onChange={(e) => onSearch(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-neutral-500">
          Sort by
          <select className="input !w-auto !py-2 text-neutral-900" value={sort} onChange={(e) => onSort(e.target.value)}>
            {sortOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <div className="flex border border-neutral-200 rounded">
          {(["grid", "list"] as const).map((v) => (
            <button
              key={v}
              onClick={() => onView(v)}
              aria-label={v === "grid" ? "Grid view" : "List view"}
              className={`h-9 w-9 grid place-items-center ${view === v ? "text-neutral-900 bg-neutral-100" : "text-neutral-400 hover:text-neutral-700"}`}
            >
              {v === "grid" ? (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
                  <rect x="3" y="3" width="7" height="7" />
                  <rect x="14" y="3" width="7" height="7" />
                  <rect x="3" y="14" width="7" height="7" />
                  <rect x="14" y="14" width="7" height="7" />
                </svg>
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
                  <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                </svg>
              )}
            </button>
          ))}
        </div>
        {action}
      </div>
    </div>
  );
}
