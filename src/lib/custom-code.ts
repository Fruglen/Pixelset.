// Website batch 2 (W58): custom header and footer code. Only the site owner
// can save it (see /api/website PATCH), and it is rendered on the public site
// only, never in the dashboard. The code is not sanitised: it is split into
// the pieces React can place (meta, link, style, script, plain HTML) so
// scripts really run, including after in-site navigation.

export type CodeNode =
  | { type: "script"; attrs: Record<string, string | true>; content: string }
  | { type: "style"; attrs: Record<string, string | true>; content: string }
  | { type: "noscript"; content: string }
  | { type: "meta" | "link"; attrs: Record<string, string | true> }
  | { type: "html"; content: string };

export function parseAttrs(raw: string): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  const re = /([a-zA-Z_:@][-a-zA-Z0-9_:.@]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase();
    if (name === "/") continue;
    const value = m[2] ?? m[3] ?? m[4];
    out[name] = value === undefined ? true : value;
  }
  return out;
}

export function parseCustomCode(code: string): CodeNode[] {
  const nodes: CodeNode[] = [];
  const src = (code || "").replace(/<!--[\s\S]*?-->/g, "");
  const re = /<(script|style|noscript)\b([^>]*)>([\s\S]*?)<\/\1\s*>|<(meta|link)\b([^>]*?)\/?>/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  const pushHtml = (html: string) => {
    if (html.trim()) nodes.push({ type: "html", content: html.trim() });
  };
  while ((m = re.exec(src))) {
    pushHtml(src.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      if (tag === "noscript") nodes.push({ type: "noscript", content: m[3] });
      else nodes.push({ type: tag as "script" | "style", attrs: parseAttrs(m[2] || ""), content: m[3] });
    } else {
      nodes.push({ type: m[4].toLowerCase() as "meta" | "link", attrs: parseAttrs(m[5] || "") });
    }
  }
  pushHtml(src.slice(last));
  return nodes;
}

const REACT_NAMES: Record<string, string> = {
  class: "className",
  "http-equiv": "httpEquiv",
  charset: "charSet",
  crossorigin: "crossOrigin",
  referrerpolicy: "referrerPolicy",
  nomodule: "noModule",
  hreflang: "hrefLang",
  itemprop: "itemProp",
  fetchpriority: "fetchPriority",
};

/** HTML attribute names to React prop names (data-*, aria-* pass through). */
export function reactAttrs(attrs: Record<string, string | true>): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (/^on/i.test(k)) continue; // inline event handlers cannot be set from React props
    out[REACT_NAMES[k] ?? k] = v === true ? true : v;
  }
  return out;
}
