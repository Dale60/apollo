/* /api/ideas — Hermes Astros keyword-ideas engine.
   GET → { ideas } newest-first. POST { keywordId? } mines 4 fresh content
   angles from one keyword (or the whole watchlist) via Claude, with a
   templated offline fallback so the module works without an API key.
   PATCH { id, status } moves an idea between new / queued / done. */

import { NextResponse } from "next/server";
import { mutateDb, readDb, uid, now, pushActivity, pushUsage, setAgentStatus } from "@/lib/store";
import { generateText, DEFAULT_MODEL } from "@/lib/anthropic";
import type { Idea } from "@/lib/types";

export const dynamic = "force-dynamic";

const SYSTEM =
  "You are Hermes Astros, a keyword strategist for a solo content operator running a " +
  "local-first Agent OS. You mine watched keywords for fresh, specific, high-click content " +
  "angles. You respond with strict JSON only — no prose, no markdown fences, no commentary.";

function buildPrompt(term: string): string {
  return [
    `Watched keyword(s): "${term}".`,
    "",
    "Generate exactly 4 content ideas tailored to the keyword(s) above. Titles must be",
    'punchy and specific — favor head-to-head comparisons ("X vs Y"), concrete numbers,',
    "contrarian takes, and firsthand experiments. Each angle is one sentence on why the",
    "idea will perform for this keyword.",
    "",
    "Respond with STRICT JSON only, exactly this shape:",
    '[{"title": "...", "angle": "..."}, {"title": "...", "angle": "..."}, {"title": "...", "angle": "..."}, {"title": "...", "angle": "..."}]',
    "",
    "Exactly 4 objects. No text before or after the JSON array.",
  ].join("\n");
}

/** Tolerant JSON extractor: grab first "[" … last "]" and parse defensively. */
function extractIdeas(text: string): { title: string; angle: string }[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end <= start) return [];
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is { title: string; angle: string } =>
          typeof x === "object" &&
          x !== null &&
          typeof (x as Record<string, unknown>).title === "string" &&
          typeof (x as Record<string, unknown>).angle === "string"
      )
      .map((x) => ({
        title: x.title.trim().slice(0, 200),
        angle: x.angle.trim().slice(0, 400),
      }))
      .filter((x) => x.title.length > 0)
      .slice(0, 8);
  } catch {
    return [];
  }
}

/** Templated ideas used offline (and as a last resort if parsing fails). */
function fallbackIdeas(terms: string[]): { title: string; angle: string }[] {
  const k = (i: number) => terms[i % terms.length];
  return [
    {
      title: `${k(0)} vs the old way: what actually changed`,
      angle: `Comparison framing catches searchers who are already deciding — show the honest before/after for "${k(0)}".`,
    },
    {
      title: `The 10-minute ${k(1)} setup nobody shows you`,
      angle: `Most "${k(1)}" guides are bloated; promising a stopwatch-fast setup and delivering it earns clicks and trust.`,
    },
    {
      title: `Why ${k(2)} fails for most people (and the fix)`,
      angle: `Contrarian takes stand out in a sea of hype — name the common "${k(2)}" failure mode, then hand over the fix.`,
    },
    {
      title: `I ran ${k(3)} for 7 days — here's the data`,
      angle: `Firsthand experiments with real numbers are the most defensible "${k(3)}" content; nobody can copy your data.`,
    },
  ];
}

/** GET /api/ideas → { ideas } (newest first) */
export async function GET() {
  const db = await readDb();
  const ideas = [...db.ideas].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return NextResponse.json({ ideas });
}

/** POST /api/ideas { keywordId? } → { ideas: Idea[], offline } */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const keywordId = typeof body.keywordId === "string" ? body.keywordId.trim() : "";

  // Resolve target keyword(s) and mark Astros busy.
  const prep = await mutateDb((db) => {
    let terms: string[];
    if (keywordId) {
      const kw = db.keywords.find((k) => k.id === keywordId);
      if (!kw) return { error: "keyword not found" as const, status: 404 };
      terms = [kw.term];
    } else {
      terms = db.keywords.map((k) => k.term);
    }
    if (terms.length === 0) {
      return { error: "add a keyword to the watchlist first" as const, status: 400 };
    }
    setAgentStatus(db, "astros", "busy");
    return { terms, model: db.settings.model || DEFAULT_MODEL };
  });

  if ("error" in prep) {
    return NextResponse.json({ error: prep.error }, { status: prep.status });
  }

  const term = prep.terms.join(", ");
  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let offline = true;

  try {
    const result = await generateText({
      system: SYSTEM,
      prompt: buildPrompt(term),
      model: prep.model,
      maxTokens: 1400,
      offlineFallback: () => JSON.stringify(fallbackIdeas(prep.terms)),
    });
    text = result.text;
    inputTokens = result.inputTokens;
    outputTokens = result.outputTokens;
    offline = result.offline;
  } catch (err) {
    const msg = err instanceof Error && err.message ? err.message : "idea generation failed";
    await mutateDb((db) => {
      setAgentStatus(db, "astros", "error");
      pushActivity(db, `Hermes Astros scan failed: ${msg.slice(0, 80)}`, "astros");
    });
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  let parsed = extractIdeas(text);
  if (parsed.length === 0) parsed = fallbackIdeas(prep.terms);

  const t = now();
  const newIdeas: Idea[] = parsed.map((p) => ({
    id: uid(),
    keyword: term,
    title: p.title,
    angle: p.angle,
    createdAt: t,
    status: "new",
  }));

  await mutateDb((db) => {
    db.ideas.unshift(...newIdeas);
    db.ideas = db.ideas.slice(0, 200);
    if (!offline) pushUsage(db, "astros", inputTokens, outputTokens, "Astros ideas");
    setAgentStatus(db, "astros", offline ? "idle" : "online");
    pushActivity(
      db,
      `Hermes Astros mined ${newIdeas.length} ideas from "${term}"${offline ? " (offline templates)" : ""}`,
      "astros"
    );
  });

  return NextResponse.json({ ideas: newIdeas, offline });
}

/** PATCH /api/ideas { id, status } → { idea } */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === "string" ? body.id : "";
  const status = typeof body.status === "string" ? body.status : "";
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }
  if (!["new", "queued", "done"].includes(status)) {
    return NextResponse.json(
      { error: 'status must be "new", "queued" or "done"' },
      { status: 400 }
    );
  }
  const idea = await mutateDb((db) => {
    const it = db.ideas.find((x) => x.id === id);
    if (!it) return null;
    it.status = status as Idea["status"];
    return { ...it };
  });
  if (!idea) {
    return NextResponse.json({ error: "idea not found" }, { status: 404 });
  }
  return NextResponse.json({ idea });
}
