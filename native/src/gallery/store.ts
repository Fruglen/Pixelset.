// One gallery visit's state, shared by the gallery grid, the photo viewer,
// favorites and downloads, so a heart in the viewer shows on the grid at once.
// Plain TypeScript with no React Native imports, so it runs in unit tests.
import { ApiError } from "../api/http";
import {
  gateReason,
  type DownloadsInfo,
  type FavoriteList,
  type GalleryApi,
  type GalleryInfo,
  type GalleryPhoto,
  type GallerySet,
  type GateReason,
} from "../api/gallery";
import { activeList, favoriteFromPhoto, inList, setInList } from "./logic";

export const PAGE = 60; // a multiple of the three grid columns

export type Feed = {
  photos: GalleryPhoto[];
  nextCursor: string | null;
  status: "loading" | "ready" | "more" | "refreshing" | "error";
  error: string | null;
};

export type FavStatus = "idle" | "loading" | "ready" | "needs-email" | "needs-verify" | "off" | "error";

export type GalleryState = {
  slug: string;
  status: "idle" | "loading" | "ready" | "gate" | "missing" | "error";
  /** `tried` is true once the visitor's own answer was turned down (show the server's words). */
  gate: { reason: GateReason; message: string; tried: boolean } | null;
  error: string | null;
  gallery: GalleryInfo | null;
  sets: GallerySet[];
  activeSet: string | null;
  feeds: Record<string, Feed>;
  fav: { status: FavStatus; lists: FavoriteList[]; error: string | null; busy: string[] };
  downloads: { status: "idle" | "loading" | "ready" | "error"; info: DownloadsInfo | null; error: string | null };
  /** The visitor typed the gallery password in this app (a browser won't have it). */
  usedPassword: boolean;
  /** A download PIN that worked this visit, so it isn't asked again. */
  pin: string;
};

export type Need = "email" | "verify";
export type ToggleOutcome = { ok: true; on: boolean } | { ok: false; need: Need } | { ok: false; error: string };

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

function initial(slug: string): GalleryState {
  return {
    slug,
    status: "idle",
    gate: null,
    error: null,
    gallery: null,
    sets: [],
    activeSet: null,
    feeds: {},
    fav: { status: "idle", lists: [], error: null, busy: [] },
    downloads: { status: "idle", info: null, error: null },
    usedPassword: false,
    pin: "",
  };
}

export class GalleryStore {
  private state: GalleryState;
  private listeners = new Set<() => void>();

  constructor(private api: GalleryApi, slug: string) {
    this.state = initial(slug);
  }

  get = (): GalleryState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<GalleryState> | ((s: GalleryState) => Partial<GalleryState>)) {
    const p = typeof patch === "function" ? patch(this.state) : patch;
    this.state = { ...this.state, ...p };
    this.listeners.forEach((fn) => fn());
  }

  private setFeed(setId: string, patch: Partial<Feed>) {
    this.set((s) => {
      const old: Feed = s.feeds[setId] ?? { photos: [], nextCursor: null, status: "loading", error: null };
      return { feeds: { ...s.feeds, [setId]: { ...old, ...patch } } };
    });
  }

  private setFav(patch: Partial<GalleryState["fav"]>) {
    this.set((s) => ({ fav: { ...s.fav, ...patch } }));
  }

  /** Turn a gate error into the screen the visitor needs. Returns true if handled. */
  private gateFrom(e: unknown, tried = false): boolean {
    const reason = gateReason(e);
    if (reason === "password" || reason === "email" || reason === "prerelease" || reason === "expired") {
      this.set({ status: "gate", gate: { reason, message: message(e), tried } });
      return true;
    }
    return false;
  }

  /** Open the gallery: details and sets first, then the first set's photos. */
  async open(o: { password?: string; soft?: boolean } = {}): Promise<"ok" | GateReason | "missing" | "error"> {
    // A password try keeps its own screen up (the button shows it's busy).
    const wasGate = this.state.status === "gate";
    if (!o.soft && !o.password) this.set({ status: "loading", error: null });
    try {
      const page = await this.api.read(this.state.slug, { limit: 1, password: o.password });
      const keep = this.state.activeSet && page.sets.some((x) => x.id === this.state.activeSet) ? this.state.activeSet : page.sets[0]?.id ?? null;
      this.set((s) => ({
        status: "ready",
        gate: null,
        error: null,
        gallery: page.gallery,
        sets: page.sets,
        activeSet: keep,
        usedPassword: s.usedPassword || !!o.password,
      }));
      if (keep) await this.loadSet(keep, { refresh: true });
      if (page.gallery.favoritesEnabled && page.gallery.signedInAs) this.loadFavorites().catch(() => undefined);
      else this.setFav({ status: page.gallery.favoritesEnabled ? "needs-email" : "off", lists: [] });
      return "ok";
    } catch (e) {
      if (this.gateFrom(e, !!o.password)) return this.state.gate!.reason;
      // Too many tries (429) or no connection while the password screen is up: keep it up, with the server's words.
      if (o.password && wasGate && this.state.gate) {
        this.set({ gate: { ...this.state.gate, message: message(e), tried: true } });
        return "error";
      }
      if (e instanceof ApiError && e.status === 404) {
        this.set({ status: "missing", error: message(e) });
        return "missing";
      }
      // A wrong password keeps the password screen up with the server's words (see gateFrom).
      if (o.soft && this.state.status === "ready") this.set({ error: message(e) });
      else this.set({ status: "error", error: message(e) });
      return "error";
    }
  }

  selectSet(setId: string) {
    if (!this.state.sets.some((x) => x.id === setId)) return;
    this.set({ activeSet: setId });
    const f = this.state.feeds[setId];
    if (!f || f.status === "error") this.loadSet(setId).catch(() => undefined);
  }

  /** First page of a set; `refresh` keeps the old photos on screen while it loads. */
  async loadSet(setId: string, o: { refresh?: boolean } = {}) {
    const had = this.state.feeds[setId];
    this.setFeed(setId, { status: had?.photos.length && o.refresh ? "refreshing" : "loading", error: null });
    try {
      const page = await this.api.read(this.state.slug, { setId, limit: PAGE });
      this.set({ gallery: page.gallery });
      this.setFeed(setId, { photos: page.photos, nextCursor: page.nextCursor, status: "ready", error: null });
    } catch (e) {
      if (this.gateFrom(e)) return;
      this.setFeed(setId, { status: "error", error: message(e) });
    }
  }

  /** Next page of a set, when there is one and nothing else is loading. */
  async loadMore(setId: string) {
    const f = this.state.feeds[setId];
    if (!f || !f.nextCursor || f.status !== "ready") return;
    this.setFeed(setId, { status: "more", error: null });
    try {
      const page = await this.api.read(this.state.slug, { setId, limit: PAGE, cursor: f.nextCursor });
      const seen = new Set(f.photos.map((p) => p.id));
      this.setFeed(setId, { photos: [...f.photos, ...page.photos.filter((p) => !seen.has(p.id))], nextCursor: page.nextCursor, status: "ready" });
    } catch (e) {
      if (this.gateFrom(e)) return;
      // The photographer changed the set under us: start the set again.
      if (e instanceof ApiError && e.status === 400) return this.loadSet(setId);
      this.setFeed(setId, { status: "error", error: message(e) });
    }
  }

  /** Pull to refresh: gallery details, the open set and the visitor's favorites. */
  async refresh() {
    await this.open({ soft: true });
  }

  // ---------- Favorites ----------

  async loadFavorites(): Promise<FavStatus> {
    const g = this.state.gallery;
    if (g && !g.favoritesEnabled) {
      this.setFav({ status: "off", lists: [] });
      return "off";
    }
    if (g && !g.signedInAs) {
      this.setFav({ status: "needs-email" });
      return "needs-email";
    }
    this.setFav({ status: "loading", error: null });
    try {
      const r = await this.api.favorites(this.state.slug);
      this.setFav({ status: "ready", lists: r.lists, error: null });
      return "ready";
    } catch (e) {
      const reason = gateReason(e);
      if (reason === "email") return this.favNeeds("needs-email");
      if (reason === "verify") return this.favNeeds("needs-verify");
      if (e instanceof ApiError && e.status === 403 && !reason) {
        this.setFav({ status: "off", lists: [], error: message(e) });
        return "off";
      }
      if (this.gateFrom(e)) return "error";
      this.setFav({ status: "error", error: message(e) });
      return "error";
    }
  }

  private favNeeds(status: "needs-email" | "needs-verify"): FavStatus {
    this.setFav({ status, error: null });
    return status;
  }

  /** Name and email. Returns "verify" when the server wants an emailed code first. */
  async identify(email: string, name: string): Promise<"ok" | "verify"> {
    const r = await this.api.identify(this.state.slug, email, name);
    const clean = email.trim().toLowerCase();
    this.set((s) => ({
      gallery: s.gallery ? { ...s.gallery, signedInAs: clean } : s.gallery,
      downloads: s.downloads.info ? { ...s.downloads, info: { ...s.downloads.info, signedInAs: clean } } : s.downloads,
    }));
    if (r.needsVerification) {
      this.favNeeds("needs-verify");
      return "verify";
    }
    // Before the gallery has loaded (the email gate) there is nothing to read yet.
    if (this.state.gallery?.favoritesEnabled) await this.loadFavorites();
    return "ok";
  }

  /** Email a code. Returns false when the server says no code is needed after all. */
  async requestCode(): Promise<boolean> {
    const r = await this.api.requestCode(this.state.slug);
    if (!r.required) await this.loadFavorites();
    return r.required;
  }

  async confirmCode(code: string) {
    await this.api.confirmCode(this.state.slug, code);
    await this.loadFavorites();
  }

  /** Heart or un-heart a photo in the visitor's active list, making the list if needed. */
  async toggle(photo: GalleryPhoto): Promise<ToggleOutcome> {
    const g = this.state.gallery;
    if (!g?.favoritesEnabled) return { ok: false, error: "Favorites are turned off for this gallery." };
    if (!g.signedInAs) return { ok: false, need: "email" };
    if (this.state.fav.busy.includes(photo.id)) return { ok: false, error: "One moment…" };
    let status = this.state.fav.status;
    if (status === "idle" || status === "error") status = await this.loadFavorites();
    if (status === "needs-email") return { ok: false, need: "email" };
    if (status === "needs-verify") return { ok: false, need: "verify" };
    if (status !== "ready") return { ok: false, error: this.state.fav.error ?? "Favorites aren't available right now." };

    this.setFav({ busy: [...this.state.fav.busy, photo.id] });
    const done = () => this.setFav({ busy: this.state.fav.busy.filter((id) => id !== photo.id) });
    let list = activeList(this.state.fav.lists);
    try {
      if (!list) {
        const made = await this.api.createList(this.state.slug);
        const existing = this.state.fav.lists.find((l) => l.id === made.id);
        list = existing ?? { id: made.id, name: made.name, instructions: made.instructions, selectionLimit: made.selectionLimit, submittedAt: null, shared: false, photos: [] };
        if (!existing) this.setFav({ lists: [...this.state.fav.lists, list] });
      }
      return await this.toggleIn(list.id, photo, done);
    } catch (e) {
      done();
      return this.favError(e);
    }
  }

  /** Take a photo out of (or back into) a given list, as on the Favorites screen. */
  async toggleInList(listId: string, photo: GalleryPhoto | { id: string; filename: string | null; thumbUrl: string | null }) {
    if (this.state.fav.busy.includes(photo.id)) return { ok: false, error: "One moment…" } as ToggleOutcome;
    this.setFav({ busy: [...this.state.fav.busy, photo.id] });
    const done = () => this.setFav({ busy: this.state.fav.busy.filter((id) => id !== photo.id) });
    try {
      return await this.toggleIn(listId, photo, done);
    } catch (e) {
      done();
      return this.favError(e);
    }
  }

  private async toggleIn(listId: string, photo: GalleryPhoto | { id: string; filename: string | null; thumbUrl: string | null }, done: () => void): Promise<ToggleOutcome> {
    const fav = "setId" in photo ? favoriteFromPhoto(photo) : { id: photo.id, filename: photo.filename, note: "", thumbUrl: photo.thumbUrl };
    const was = inList(this.state.fav.lists, listId, photo.id);
    // Show the change at once; put it back if the server says no.
    this.setFav({ lists: setInList(this.state.fav.lists, listId, fav, !was) });
    try {
      const r = await this.api.toggle(listId, photo.id);
      this.setFav({ lists: setInList(this.state.fav.lists, listId, fav, r.favorited) });
      done();
      return { ok: true, on: r.favorited };
    } catch (e) {
      this.setFav({ lists: setInList(this.state.fav.lists, listId, fav, was) });
      done();
      return this.favError(e);
    }
  }

  private favError(e: unknown): ToggleOutcome {
    const reason = gateReason(e);
    if (reason === "email") {
      this.favNeeds("needs-email");
      return { ok: false, need: "email" };
    }
    if (reason === "verify") {
      this.favNeeds("needs-verify");
      return { ok: false, need: "verify" };
    }
    return { ok: false, error: message(e) };
  }

  // ---------- Downloads ----------

  async loadDownloads(): Promise<DownloadsInfo | null> {
    this.set((s) => ({ downloads: { ...s.downloads, status: "loading", error: null } }));
    try {
      const info = await this.api.downloads(this.state.slug);
      this.set({ downloads: { status: "ready", info, error: null } });
      return info;
    } catch (e) {
      if (this.gateFrom(e)) return null;
      this.set((s) => ({ downloads: { ...s.downloads, status: "error", error: message(e) } }));
      return null;
    }
  }

  rememberPin(pin: string) {
    this.set({ pin });
  }
}

const stores = new Map<string, GalleryStore>();

/** One store per gallery for the life of the app. */
export function storeFor(api: GalleryApi, slug: string): GalleryStore {
  let s = stores.get(slug);
  if (!s) {
    s = new GalleryStore(api, slug);
    stores.set(slug, s);
  }
  return s;
}

/** Forget a gallery's state (after it's removed from this phone). */
export function dropStore(slug: string) {
  stores.delete(slug);
}
