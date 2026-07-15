import { NextResponse } from "next/server";
import { mutateDb, now, pushActivity, readDb, setAgentStatus } from "@/lib/store";
import type { NewsItem } from "@/lib/types";

export const dynamic = "force-dynamic";

const FEED_URL =
  "https://hn.algolia.com/api/v1/search?query=AI&tags=story&hitsPerPage=14";

interface AlgoliaHit {
  objectID: string;
  title?: string | null;
  url?: string | null;
  points?: number | null;
}

function hostOf(url: string | null | undefined): string {
  if (!url) return "news.ycombinator.com";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "news.ycombinator.com";
  }
}

/** The fallback batch is marked with this source so GET can tell cached from live. */
const CACHED_SOURCE = "cached signal";

/* Evergreen AI-ecosystem headlines so the Oracle still speaks when the feed
   is unreachable. Points 0, source "cached signal". */
function cachedSignals(): NewsItem[] {
  const t = now();
  const rows: Array<[string, string]> = [
    [
      "Anthropic ships a Claude model update tuned for long-horizon agent work",
      "https://www.anthropic.com/news",
    ],
    [
      "Open-source agent framework reaches 1.0 with first-class MCP support",
      "https://news.ycombinator.com",
    ],
    [
      "Show HN: Local-first memory vault for LLM agents with wiki-style links",
      "https://news.ycombinator.com",
    ],
    [
      "Benchmark deep dive: where tool-using agents still fail in production",
      "https://news.ycombinator.com",
    ],
    [
      "Model Context Protocol adoption accelerates across editors and CLI tools",
      "https://www.anthropic.com/news",
    ],
    [
      "Small open-weight models close the gap for on-device inference",
      "https://news.ycombinator.com",
    ],
    [
      "Voice agents move past demos: latency, barge-in and error recovery",
      "https://news.ycombinator.com",
    ],
    [
      "Claude Code and the rise of terminal-native coding agents",
      "https://www.anthropic.com/news",
    ],
  ];
  return rows.map(([title, url], i) => ({
    id: `cached-${i + 1}`,
    title,
    url,
    source: CACHED_SOURCE,
    points: 0,
    fetchedAt: t,
  }));
}

/** GET /api/news → { news, fetchedAt, live } */
export async function GET() {
  const db = await readDb();
  const live =
    db.news.length > 0 && !db.news.some((n) => n.source === CACHED_SOURCE);
  return NextResponse.json({ news: db.news, fetchedAt: db.newsFetchedAt, live });
}

/** POST /api/news → refresh signals from HN Algolia (cached fallback offline). */
export async function POST() {
  let news: NewsItem[];
  let live = false;

  try {
    const res = await fetch(FEED_URL, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`feed responded ${res.status}`);
    const data = (await res.json()) as { hits?: AlgoliaHit[] };
    const t = now();
    news = (Array.isArray(data.hits) ? data.hits : [])
      .filter(
        (h) =>
          h &&
          h.objectID &&
          typeof h.title === "string" &&
          h.title.trim().length > 0
      )
      .map((h) => ({
        id: String(h.objectID),
        title: (h.title as string).trim(),
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        source: hostOf(h.url),
        points: typeof h.points === "number" ? h.points : 0,
        fetchedAt: t,
      }));
    if (news.length === 0) throw new Error("feed returned no usable stories");
    live = true;
  } catch {
    news = cachedSignals();
    live = false;
  }

  try {
    const result = await mutateDb((db) => {
      db.news = news;
      db.newsFetchedAt = now();
      setAgentStatus(db, "oracle", "online");
      pushActivity(
        db,
        live
          ? `Oracle pulled ${news.length} fresh signals`
          : `Oracle fell back to ${news.length} cached signals (feed unreachable)`,
        "oracle"
      );
      return { news: db.news, fetchedAt: db.newsFetchedAt };
    });
    return NextResponse.json({ ...result, live });
  } catch {
    return NextResponse.json(
      { error: "failed to persist signals" },
      { status: 500 }
    );
  }
}
