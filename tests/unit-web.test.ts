// Website batch 2 checks. No database needed.
// Run: node --import tsx --test tests/unit-web.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES, LANDING_PAGES, templateById } from "../src/lib/templates";
import { BLOCK_DEFS, blockDef, parseFreeElements, type Block, type FreeElement } from "../src/lib/blocks";
import { HEADER_STYLES } from "../src/lib/website";
import {
  parseSiteOptions, parsePageOptions, buildNavTree, canBeParent, canRemoveBadge, safeAssetUrl, FOOTER_LAYOUTS, childHref,
} from "../src/lib/site-options";
import { robotsTxt, siteHeadMetadata } from "../src/lib/site-meta";
import { parseCustomCode, reactAttrs } from "../src/lib/custom-code";
import { taxonomySlug, cleanCategory, parseTags, collectTaxonomy, postMatches } from "../src/lib/blog-taxonomy";
import { photoUrlsInBlocks, sitePhotoCount, photoCapExceeded } from "../src/lib/site-photo-cap";
import { layersTopFirst, moveLayer, layerLabel, visibleElements } from "../src/lib/flex-layers";
import { parseFormFields, validateAnswers, safeRedirect, messagesToCsv } from "../src/lib/contact-fields";
import { cleanBioSlug, bioSlugError, safeLinkUrl, parseBioLinks, parseSocials } from "../src/lib/bio-links";
import { shortenText, friendlierText, formalText, starterDraft } from "../src/lib/writing-fallback";
import { suggestTitle, suggestDescription, suggestForPage, clip } from "../src/lib/seo-suggest";
import { auditSite } from "../src/lib/seo-audit";
import { isBot, referrerHost, cleanPath, visitorHash, deviceFor, summarize, dayKey } from "../src/lib/site-analytics";
import { removedBlocks } from "../src/lib/site-trash";
import { cleanDraftName } from "../src/lib/site-drafts";
import { SUBSCRIBER_SOURCES } from "../src/lib/subscribers";

const blk = (type: string, props: Record<string, unknown> = {}, id = Math.random().toString(36).slice(2)): Block => ({ id, type, props });

// ---------------------------------------------------------------- W05 / W14 / W18

test("W05: five new portfolio templates with their own names", () => {
  const ids = ["monolith", "driftwood", "saltglass", "fieldnotes", "nightjar"];
  for (const id of ids) {
    const t = templateById(id);
    assert.ok(t, `${id} exists`);
    assert.equal(t!.family, "portfolio");
    const pages = t!.pages();
    assert.ok(pages.some((p) => p.type === "HOME"));
    const kids = pages.filter((p) => p.parentSlug === "portfolio");
    assert.equal(kids.length, 3, `${id} has three category sub-pages`);
    assert.ok(pages.find((p) => p.type === "PORTFOLIO")!.blocks.some((b) => b.type === "subpageCards"));
  }
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length, "template ids are unique");
  for (const banned of ["ventura", "lyon", "rio", "daytona", "belmont"]) {
    assert.ok(!TEMPLATES.some((t) => t.id === banned || t.name.toLowerCase() === banned), `${banned} not used`);
  }
  assert.ok(ids.some((id) => templateById(id)!.headerStyle === "sidebar"), "at least one uses the sidebar header");
  assert.ok(HEADER_STYLES.some((h) => h.id === "sidebar"));
});

test("templates only use registered block types with known props", () => {
  for (const t of TEMPLATES) {
    for (const p of t.pages()) {
      for (const b of p.blocks) assert.ok(blockDef(b.type), `${t.id}/${p.slug}: ${b.type} is a block`);
    }
  }
  for (const l of LANDING_PAGES) for (const b of l.blocks()) assert.ok(blockDef(b.type), `${l.id}: ${b.type}`);
});

test("W14/W21: seven or more landing templates, all hiding the site header and footer", () => {
  const nonLinks = LANDING_PAGES.filter((l) => l.id !== "links");
  assert.ok(nonLinks.length >= 7, `has ${nonLinks.length}`);
  for (const l of LANDING_PAGES) assert.equal(l.hideChrome, true, `${l.id} hides chrome`);
  for (const id of ["minis", "printsale", "openhouse"]) assert.ok(LANDING_PAGES.some((l) => l.id === id));
});

// ---------------------------------------------------------------- site options

test("W20/W22/W27/W50/W52/W53/W58/W66: site options parse with safe defaults", () => {
  const d = parseSiteOptions("");
  assert.equal(d.headerSticky, false);
  assert.equal(d.footerLayout, "centered");
  assert.ok(FOOTER_LAYOUTS.length >= 3);
  const o = parseSiteOptions(JSON.stringify({ headerSticky: true, menuHeight: "tall", footerLayout: "columns", faviconUrl: "javascript:alert(1)", shareImageUrl: "/uploads/x.jpg", hideFromSearch: true, rightClickProtect: true, headerCode: "<script>1</script>" }));
  assert.equal(o.headerSticky, true);
  assert.equal(o.menuHeight, "tall");
  assert.equal(o.footerLayout, "columns");
  assert.equal(o.faviconUrl, "", "unsafe favicon dropped");
  assert.equal(o.shareImageUrl, "/uploads/x.jpg");
  assert.equal(o.headerCode, "<script>1</script>", "custom code kept as is");
  assert.equal(parseSiteOptions({ footerLayout: "nope" }).footerLayout, "centered");
  assert.equal(safeAssetUrl("https://cdn.example.com/a.png"), "https://cdn.example.com/a.png");
  assert.equal(safeAssetUrl("//evil.example/a.png"), "");
  assert.equal(canRemoveBadge("free"), false);
  assert.equal(canRemoveBadge("plus"), true);
  assert.equal(canRemoveBadge("pro"), true);
});

test("W21: per page options", () => {
  const p = parsePageOptions('{"hideHeader":true,"noindex":1,"shareImageUrl":"data:x"}');
  assert.equal(p.hideHeader, true);
  assert.equal(p.hideFooter, false);
  assert.equal(p.noindex, false, "only real booleans count");
  assert.equal(p.shareImageUrl, "");
});

test("W17/W18: nav tree nests one level of sub-pages", () => {
  const pages = [
    { id: "h", title: "Home", slug: "", visible: true, type: "HOME" },
    { id: "p", title: "Portfolio", slug: "portfolio", visible: true, type: "PORTFOLIO" },
    { id: "w", title: "Weddings", slug: "weddings", visible: true, parentId: "p" },
    { id: "f", title: "Families", slug: "families", visible: true, parentId: "p" },
    { id: "x", title: "Hidden", slug: "hidden", visible: false, parentId: "p" },
    { id: "a", title: "About", slug: "about", visible: true },
  ];
  const tree = buildNavTree(pages);
  assert.deepEqual(tree.map((n) => n.title), ["Home", "Portfolio", "About"]);
  const port = tree.find((n) => n.slug === "portfolio")!;
  assert.deepEqual(port.children.map((c) => c.href), ["portfolio/weddings", "portfolio/families"]);
  assert.equal(childHref("portfolio", "weddings"), "portfolio/weddings");
  assert.equal(canBeParent({ slug: "", type: "HOME" }), false);
  assert.equal(canBeParent({ slug: "blog", type: "BLOG" }), false);
  assert.equal(canBeParent({ slug: "weddings", type: "CUSTOM", parentId: "p" }), false);
  assert.equal(canBeParent({ slug: "portfolio", type: "PORTFOLIO" }), true);
});

test("W52: robots.txt and robots meta", () => {
  assert.equal(robotsTxt({ hideFromSearch: true, sitemapUrl: "https://x/s.xml", hiddenPaths: [] }), "User-agent: *\nDisallow: /\n");
  const open = robotsTxt({ hideFromSearch: false, sitemapUrl: "https://x/sitemap.xml", hiddenPaths: ["/thanks"] });
  assert.match(open, /Disallow: \/thanks/);
  assert.match(open, /Sitemap: https:\/\/x\/sitemap.xml/);
  const meta = siteHeadMetadata({ website: { siteOptions: JSON.stringify({ hideFromSearch: true }) }, title: "T", origin: "https://a.test" });
  assert.equal((meta.robots as { index: boolean }).index, false);
  const page = siteHeadMetadata({
    website: { siteOptions: JSON.stringify({ shareImageUrl: "/uploads/site.jpg", faviconUrl: "/uploads/fav.png" }) },
    page: { options: JSON.stringify({ shareImageUrl: "https://cdn.test/page.jpg" }) },
    title: "T",
    origin: "https://a.test",
  });
  assert.equal(page.robots, undefined);
  const og = JSON.stringify(page.openGraph);
  assert.match(og, /cdn\.test\/page\.jpg/, "page sharing image wins");
  assert.match(JSON.stringify(page.icons), /fav\.png/);
});

test("W58: custom code is split into tags that React can render", () => {
  const nodes = parseCustomCode('<meta name="x" content="1"><script async src="https://a.test/t.js"></script><style>.a{}</style><div class="b">hi</div>');
  assert.deepEqual(nodes.map((n) => n.type), ["meta", "script", "style", "html"]);
  assert.deepEqual(reactAttrs({ class: "b", onclick: "x", async: true }), { className: "b", async: true });
});

// ---------------------------------------------------------------- W01

test("W01: photo cap counts distinct real photos and blocks only additions over the cap", () => {
  const blocks = [
    blk("galleryGrid", { images: [{ url: "/uploads/a.jpg", alt: "" }, { url: "/uploads/b.jpg", alt: "" }, { url: "/api/placeholder?x", alt: "" }] }),
    blk("freeform", { elements: [{ id: "e", kind: "image", x: 0, y: 0, w: 10, h: 10, url: "/uploads/a.jpg" }, { id: "f", kind: "image", x: 0, y: 0, w: 10, h: 10, url: "/uploads/c.jpg" }] }),
  ];
  assert.deepEqual(Array.from(photoUrlsInBlocks(blocks)).sort(), ["/uploads/a.jpg", "/uploads/b.jpg", "/uploads/c.jpg"]);
  const pages = [{ id: "1", blocks: JSON.stringify(blocks) }, { id: "2", blocks: JSON.stringify([blk("imageText", { image: "/uploads/d.jpg" })]) }];
  assert.equal(sitePhotoCount(pages), 4);
  assert.equal(sitePhotoCount(pages, { pageId: "2", blocks: [] }), 3);
  assert.equal(photoCapExceeded(100, 101, 100), true);
  assert.equal(photoCapExceeded(120, 119, 100), false, "an over cap site can still remove photos");
  assert.equal(photoCapExceeded(5, 500, Infinity), false);
});

// ---------------------------------------------------------------- W10

test("W10: layers list top first, reorder, hide and lock", () => {
  const els: FreeElement[] = parseFreeElements([
    { id: "a", kind: "shape", x: 0, y: 0, w: 10, h: 10, z: 0 },
    { id: "b", kind: "text", x: 0, y: 0, w: 10, h: 10, z: 2, text: "Hello there" },
    { id: "c", kind: "image", x: 0, y: 0, w: 10, h: 10, z: 1, hidden: true, locked: true },
  ]);
  assert.deepEqual(layersTopFirst(els).map((e) => e.id), ["b", "c", "a"]);
  assert.deepEqual(layersTopFirst(moveLayer(els, "a", "up")).map((e) => e.id), ["b", "a", "c"]);
  assert.deepEqual(layersTopFirst(moveLayer(els, "a", "front")).map((e) => e.id), ["a", "b", "c"]);
  assert.deepEqual(layersTopFirst(moveLayer(els, "b", "back")).map((e) => e.id), ["c", "a", "b"]);
  assert.equal(els[2].hidden, true);
  assert.equal(els[2].locked, true);
  assert.deepEqual(visibleElements(els).map((e) => e.id), ["a", "b"]);
  assert.equal(layerLabel(els[1]), "Text: Hello there");
  assert.equal(layerLabel({ ...els[0], name: "Backdrop" }), "Backdrop");
  assert.equal(parseFreeElements([{ id: "f", kind: "form", x: 0, y: 0, w: 10, h: 10, optInLabel: "Join" }])[0].optInLabel, "Join");
});

// ---------------------------------------------------------------- W12

test("W12: FAQ and testimonials offer layout options", () => {
  const faq = blockDef("faq")!;
  assert.deepEqual(faq.fields.find((f) => f.key === "layout")!.options!.map((o) => o.value), ["accordion", "columns", "list"]);
  const t = blockDef("testimonials")!;
  assert.deepEqual(t.fields.find((f) => f.key === "layout")!.options!.map((o) => o.value), ["grid", "carousel", "stacked"]);
  assert.ok(BLOCK_DEFS.some((d) => d.type === "subpageCards"));
});

// ---------------------------------------------------------------- W15 / W65

test("W15: draft names are tidied", () => {
  assert.equal(cleanDraftName("  Spring   refresh  "), "Spring refresh");
  assert.equal(cleanDraftName("x".repeat(100)).length, 60);
});

test("W65: removed blocks are found with their position", () => {
  const a = blk("text", {}, "a");
  const b = blk("text", {}, "b");
  const c = blk("text", {}, "c");
  assert.deepEqual(removedBlocks([a, b, c], [a, c]).map((r) => [r.block.id, r.index]), [["b", 1]]);
  assert.deepEqual(removedBlocks([a], [a]), []);
});

// ---------------------------------------------------------------- W36 / W37

test("W36: contact form questions are validated against the block", () => {
  const defs = parseFormFields([
    { label: "Wedding date", type: "date", required: true },
    { label: "Package", type: "select", options: "Half day\nFull day" },
    { label: "Venue booked", type: "checkbox" },
    { label: "", type: "text" },
  ]);
  assert.deepEqual(defs.map((d) => d.key), ["f0", "f1", "f2"]);
  assert.equal(validateAnswers(defs, {}).ok, false);
  const bad = validateAnswers(defs, { f0: "2027-06-01", f1: "Weekend" });
  assert.equal(bad.ok, false);
  const ok = validateAnswers(defs, { f0: "2027-06-01", f1: "Full day", f2: true, f9: "sneaky" });
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual(ok.answers, [{ label: "Wedding date", value: "2027-06-01" }, { label: "Package", value: "Full day" }, { label: "Venue booked", value: "Yes" }]);
  assert.equal(safeRedirect("/thank-you"), "/thank-you");
  assert.equal(safeRedirect("https://example.com/x"), "https://example.com/x");
  assert.equal(safeRedirect("//evil.test"), "");
  assert.equal(safeRedirect("javascript:alert(1)"), "");
});

test("W36: CSV export has the extra questions as columns and neutralises formulas", () => {
  const csv = messagesToCsv([
    { createdAt: new Date("2026-12-01T10:00:00Z"), kind: "CONTACT", name: "Ana", email: "a@x.test", phone: "", subject: "Hi", body: "=SUM(A1)", meta: "", fields: JSON.stringify([{ label: "Wedding date", value: "2027-06-01" }]), optIn: true },
  ]);
  const [head, row] = csv.trim().split("\r\n");
  assert.match(head, /"Mailing list","Wedding date"/);
  assert.match(row, /"'=SUM\(A1\)"/);
  assert.match(row, /"Yes","2027-06-01"/);
});

test("W37: website sign ups have their own subscriber source", () => {
  assert.ok((SUBSCRIBER_SOURCES as readonly string[]).includes("WEBSITE"));
  const c = blockDef("contactForm")!;
  assert.ok(c.fields.some((f) => f.key === "optIn"));
  assert.equal(c.defaults.optIn, false, "never opted in by default");
});

// ---------------------------------------------------------------- W39

test("W39: link page addresses and links are cleaned", () => {
  assert.equal(cleanBioSlug(" Ana's Studio!! "), "ana-s-studio");
  assert.ok(bioSlugError("ab"));
  assert.ok(bioSlugError("admin"));
  assert.equal(bioSlugError("ana-studio"), null);
  assert.equal(safeLinkUrl("example.com/book"), "https://example.com/book");
  assert.equal(safeLinkUrl("http://example.com"), "https://example.com");
  assert.equal(safeLinkUrl("me@studio.test"), "mailto:me@studio.test");
  assert.equal(safeLinkUrl("javascript:alert(1)"), "");
  assert.deepEqual(parseBioLinks([{ label: "Book", url: "example.com" }, { label: "", url: "https://x.test" }, { label: "Bad", url: "ftp://x" }]), [{ label: "Book", url: "https://example.com" }]);
  assert.deepEqual(parseSocials({ instagram: "@ana.photo", email: "nope", tiktok: "https://www.tiktok.com/@ana" }), { instagram: "https://instagram.com/ana.photo", tiktok: "https://www.tiktok.com/@ana" });
});

// ---------------------------------------------------------------- W41

test("W41: categories and tags", () => {
  assert.equal(taxonomySlug("Weddings & Elopements"), "weddings-elopements");
  assert.equal(cleanCategory("Family,\nNewborn"), "Family Newborn");
  assert.deepEqual(parseTags("barn, Barn , autumn,, golden hour"), ["barn", "autumn", "golden hour"]);
  const tax = collectTaxonomy([{ category: "Weddings", tags: "barn, autumn" }, { category: "Weddings", tags: "autumn" }, { category: "", tags: "" }]);
  assert.deepEqual(tax.categories, [{ name: "Weddings", slug: "weddings", count: 2 }]);
  assert.equal(tax.tags.find((t) => t.slug === "autumn")!.count, 2);
  assert.equal(postMatches({ category: "Weddings", tags: "barn" }, "tag", "barn"), true);
  assert.equal(postMatches({ category: "Weddings", tags: "barn" }, "category", "families"), false);
});

// ---------------------------------------------------------------- W43 / W46 / W44

test("W43: rule based writing help never invents content", () => {
  const long = "We photograph weddings across the coast. Every gallery is edited by hand. We deliver within three weeks. Ask about albums.";
  const short = shortenText(long);
  assert.ok(short.length < long.length && long.startsWith(short.replace(/\s+$/, "").slice(0, 20)));
  assert.equal(friendlierText("We are happy. Please contact us. I do not mind."), "We're happy. Get in touch with us. I don't mind.");
  assert.equal(formalText("We're thrilled! Don't wait."), "We are thrilled. Do not wait.");
  assert.match(starterDraft("Anna and Tom's barn wedding"), /\[.*\]/);
  assert.match(starterDraft("Mini sessions", "page"), /## How to book/);
});

test("W46: meta suggestions come from the page's own words", () => {
  assert.equal(suggestTitle("About", "Ana Studio"), "About | Ana Studio");
  assert.equal(suggestTitle("Home", "Ana Studio", true), "Ana Studio, photography");
  assert.ok(clip("word ".repeat(80), 155).length <= 155);
  const s = suggestForPage({ title: "Weddings", type: "CUSTOM", blocks: JSON.stringify([blk("heading", { heading: "Weddings", intro: "Relaxed wedding photography for couples who want to enjoy their day." })]) }, "Ana Studio");
  assert.match(s.description, /Relaxed wedding photography/);
  assert.equal(suggestDescription([], "Fallback text"), "Fallback text");
});

test("W44: SEO check finds issues and links to the fix", () => {
  const r = auditSite({
    website: { siteOptions: JSON.stringify({ hideFromSearch: true }), logoText: "Ana", published: true, publishedAt: null },
    pages: [
      { id: "p1", title: "Home", slug: "", type: "HOME", seoTitle: "", seoDescription: "", blocks: JSON.stringify([blk("imageText", { image: "/uploads/a.jpg", imageAlt: "" })]), options: "{}" },
      { id: "p2", title: "Thanks", slug: "thanks", type: "CUSTOM", seoTitle: "", seoDescription: "", blocks: "[]", options: JSON.stringify({ noindex: true }) },
    ],
    posts: [{ id: "b1", title: "Post", status: "PUBLISHED", seoDescription: "", excerpt: "", coverUrl: "/uploads/c.jpg", coverAlt: "", body: "" }],
  });
  const ids = r.issues.map((i) => i.id);
  for (const id of ["site-hidden", "not-published", "no-share-image", "desc-missing-p1", "alt-p1", "noindex-p2", "post-desc-b1", "post-alt-b1"]) assert.ok(ids.includes(id), id);
  assert.equal(r.issues[0].level, "error");
  assert.ok(r.issues.every((i) => i.fixHref.startsWith("/website")));
  assert.ok(r.score < 70);
});

// ---------------------------------------------------------------- W55

test("W55: analytics stays private and adds up", () => {
  assert.equal(isBot("Mozilla/5.0 (compatible; Googlebot/2.1)"), true);
  assert.equal(isBot(""), true);
  assert.equal(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), false);
  assert.equal(referrerHost("https://www.instagram.com/p/abc?x=1", ["ana.mypixora.com"]), "instagram.com");
  assert.equal(referrerHost("https://ana.mypixora.com/about", ["ana.mypixora.com"]), "");
  assert.equal(referrerHost("not a url", []), "");
  assert.equal(cleanPath("/about/?utm=1#x"), "/about");
  assert.equal(deviceFor(390, ""), "mobile");
  assert.equal(deviceFor(undefined, "iPad"), "tablet");
  const h1 = visitorHash("s", "w", "2026-12-11", "1.2.3.4", "ua");
  assert.equal(h1.length, 32);
  assert.notEqual(h1, visitorHash("s", "w", "2026-12-12", "1.2.3.4", "ua"), "hash rotates daily");
  assert.ok(!h1.includes("1.2.3.4"));
  const today = new Date("2026-12-11T12:00:00Z");
  const r = summarize(
    [
      { day: "2026-12-11", path: "/", referrer: "instagram.com", visitor: "v1", device: "mobile" },
      { day: "2026-12-11", path: "/about", referrer: "", visitor: "v1", device: "mobile" },
      { day: "2026-12-10", path: "/", referrer: "", visitor: "v2", device: "desktop" },
      { day: "2026-11-01", path: "/old", referrer: "", visitor: "v3", device: "desktop" },
    ],
    7,
    today
  );
  assert.equal(r.series.length, 7);
  assert.equal(r.series[6].day, dayKey(today));
  assert.equal(r.views, 3);
  assert.equal(r.visitors, 2);
  assert.deepEqual(r.topPages[0], { path: "/", views: 2, visitors: 2 });
  assert.deepEqual(r.referrers, [{ host: "instagram.com", visitors: 1 }]);
});

test("W17: nav links are built by a plain helper that server pages can call", async () => {
  const { navHref } = await import("../src/lib/site-options");
  assert.equal(navHref("/site/demo", ""), "/site/demo");
  assert.equal(navHref("", ""), "/");
  assert.equal(navHref("/site/demo", "portfolio/weddings"), "/site/demo/portfolio/weddings");
  assert.equal(navHref("/site/demo", "#contact"), "/site/demo/#contact");
});

test("W43: the starter outline uses a short brief cut on a whole word", () => {
  const long = "We believe that every photograph deserves to be printed and kept on a shelf for many many years to come. Prints last.";
  const out = starterDraft(long);
  const first = out.split("\n")[0];
  assert.ok(!first.includes("Prints last"), first);
  assert.match(first, /\b(years|many|come|shelf|for|a|on|kept|and)\.\]$/);
  assert.equal(starterDraft("Smith wedding.").split("\n")[0], "[Open with the moment that sums up Smith wedding.]");
});
