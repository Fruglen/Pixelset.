// Website batch 2 (W43): plain, rule based writing helpers used when the
// Gemini key is not connected. They never invent facts: they only trim,
// change contractions and punctuation, or lay out a starter outline with
// clearly marked places for the photographer to fill in.

import { localPolish } from "./text-polish";

function sentences(text: string): string[] {
  return (text.replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

/** Keep the opening sentences up to about half the length (at least one). */
export function shortenText(text: string): string {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const target = Math.max(40, Math.round(text.trim().length / 2));
  const out: string[] = [];
  let used = 0;
  for (const p of paras) {
    const kept: string[] = [];
    for (const s of sentences(p)) {
      if (used > 0 && used + s.length > target) break;
      kept.push(s);
      used += s.length + 1;
    }
    if (kept.length) out.push(kept.join(" "));
    if (used >= target) break;
  }
  const result = out.join("\n\n");
  return result.length < text.trim().length ? result : text.trim();
}

const CONTRACTIONS: [RegExp, string][] = [
  [/\bI am\b/g, "I'm"],
  [/\bwe are\b/gi, "we're"],
  [/\byou are\b/gi, "you're"],
  [/\bthey are\b/gi, "they're"],
  [/\bit is\b/gi, "it's"],
  [/\bthat is\b/gi, "that's"],
  [/\bdo not\b/gi, "don't"],
  [/\bdoes not\b/gi, "doesn't"],
  [/\bcannot\b/gi, "can't"],
  [/\bwill not\b/gi, "won't"],
  [/\bI will\b/g, "I'll"],
  [/\bwe will\b/gi, "we'll"],
  [/\byou will\b/gi, "you'll"],
  [/\bI would\b/g, "I'd"],
];

function keepCase(original: string, replacement: string): string {
  return original[0] === original[0].toUpperCase() ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
}

export function friendlierText(text: string): string {
  let t = localPolish(text);
  for (const [re, to] of CONTRACTIONS) t = t.replace(re, (m) => keepCase(m, to));
  return t
    .replace(/\bPlease contact\b/g, "Get in touch with")
    .replace(/\bplease contact\b/g, "get in touch with")
    .replace(/\bpurchase\b/g, "buy")
    .replace(/\bassist\b/g, "help");
}

export function formalText(text: string): string {
  let t = localPolish(text);
  const back: [RegExp, string][] = [
    [/\bI'm\b/g, "I am"], [/\bwe're\b/gi, "we are"], [/\byou're\b/gi, "you are"], [/\bthey're\b/gi, "they are"],
    [/\bit's\b/gi, "it is"], [/\bthat's\b/gi, "that is"], [/\bdon't\b/gi, "do not"], [/\bdoesn't\b/gi, "does not"],
    [/\bcan't\b/gi, "cannot"], [/\bwon't\b/gi, "will not"], [/\bI'll\b/g, "I will"], [/\bwe'll\b/gi, "we will"],
    [/\byou'll\b/gi, "you will"], [/\bI'd\b/g, "I would"],
  ];
  for (const [re, to] of back) t = t.replace(re, (m) => keepCase(m, to));
  return t.replace(/!+/g, ".").replace(/\bguys\b/gi, "everyone").replace(/\bawesome\b/gi, "excellent");
}

/** A starter outline for a post or page about a topic. Square brackets mark
 *  what the photographer fills in; nothing factual is made up. */
export function starterDraft(topic: string, kind: "blog" | "page" = "blog"): string {
  // Keep the brief short and cut on a word, so the outline reads cleanly.
  const flat = topic.replace(/\s+/g, " ").trim();
  const firstSentence = flat.split(/(?<=[.!?])\s/)[0] ?? flat;
  const short = firstSentence.length > 80 ? firstSentence.slice(0, 80).replace(/\s+\S*$/, "") : firstSentence;
  const t = short.replace(/[.!?,;:]+$/, "").trim() || "this session";
  if (kind === "page") {
    return [
      `${t}`,
      "",
      `[One or two sentences on who this is for and what it feels like.]`,
      "",
      "## What is included",
      "[Time, number of photos, delivery, anything to know.]",
      "",
      "## How to book",
      "[The first step, for example: send the form below and I will reply with dates.]",
    ].join("\n");
  }
  return [
    `[Open with the moment that sums up ${t}.]`,
    "",
    "## The story",
    `[Who, where and what made ${t} special. Two or three short paragraphs.]`,
    "",
    "## Favourite frames",
    "[Point to two or three photographs and why you love them.]",
    "",
    "> [A line from the couple, family or client.]",
    "",
    "## Planning something similar?",
    "[A friendly line with how to get in touch.]",
  ].join("\n");
}
