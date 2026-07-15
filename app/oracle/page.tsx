"use client";

/* Hermes Oracle — trending AI signals with one-click content drafting.
   GET /api/news on mount (auto-consult if the vault is empty), POST to
   refresh, and per-card POST /api/content/generate to draft in the Factory. */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Spinner,
  Panel,
  PageHeader,
  Badge,
  Button,
  EmptyState,
  Stat,
  timeAgo,
} from "@/components/ui";
import type { NewsItem } from "@/lib/types";

interface NewsPayload {
  news: NewsItem[];
  fetchedAt: string | null;
  live: boolean;
}

type DraftKind = "blog" | "social";

const CONSULT_ERR = "The Oracle did not answer — the refresh failed. Try consulting again.";
const LOAD_ERR = "Could not reach the Oracle backend.";


function OracleSkeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      <div className="panel h-16 animate-pulse" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="panel h-24 animate-pulse" />
      ))}
    </div>
  );
}

export default function OraclePage() {
  const [news, setNews] = useState<NewsItem[] | null>(null); // null = first load
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [consulting, setConsulting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafting, setDrafting] = useState<Record<string, DraftKind>>({});
  const [drafted, setDrafted] = useState<Record<string, boolean>>({});
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const consult = useCallback(async () => {
    setConsulting(true);
    setError(null);
    try {
      const res = await fetch("/api/news", { method: "POST" });
      if (!res.ok) throw new Error(`news ${res.status}`);
      const json = (await res.json()) as NewsPayload;
      if (!aliveRef.current) return;
      setNews(json.news);
      setFetchedAt(json.fetchedAt);
      setLive(json.live);
      setDrafted({});
      setDraftErrors({});
    } catch {
      if (aliveRef.current) setError(CONSULT_ERR);
    } finally {
      if (aliveRef.current) setConsulting(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/news", { cache: "no-store" });
        if (!res.ok) throw new Error(`news ${res.status}`);
        const json = (await res.json()) as NewsPayload;
        if (cancelled || !aliveRef.current) return;
        setNews(json.news);
        setFetchedAt(json.fetchedAt);
        setLive(json.live);
        // First ever visit: nothing stored yet, pull signals automatically.
        if (json.news.length === 0 && !json.fetchedAt) void consult();
      } catch {
        if (!cancelled && aliveRef.current) {
          setNews([]);
          setError(LOAD_ERR);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [consult]);

  async function draft(item: NewsItem, kind: DraftKind) {
    if (drafting[item.id]) return;
    setDrafting((d) => ({ ...d, [item.id]: kind }));
    setDraftErrors((e) => {
      const next = { ...e };
      delete next[item.id];
      return next;
    });
    try {
      const res = await fetch("/api/content/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          topic: item.title,
          context: `Trending signal from ${item.source}`,
        }),
      });
      if (!res.ok) throw new Error(`generate ${res.status}`);
      if (aliveRef.current) setDrafted((d) => ({ ...d, [item.id]: true }));
    } catch {
      if (aliveRef.current) {
        setDraftErrors((e) => ({ ...e, [item.id]: "Draft failed — Factory unreachable." }));
      }
    } finally {
      if (aliveRef.current) {
        setDrafting((d) => {
          const next = { ...d };
          delete next[item.id];
          return next;
        });
      }
    }
  }

  const showCachedBadge = !live && !!news && news.length > 0;
  const draftedCount = Object.keys(drafted).length;
  const topPoints = news && news.length > 0 ? Math.max(...news.map((n) => n.points)) : 0;

  const header = (
    <PageHeader
      kicker="signals"
      title="Hermes Oracle"
      sub="The fleet's ear to the ground — trending AI signals pulled in so you stay ahead of every drop."
      right={
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-2">
            {showCachedBadge ? <Badge tone="amber">cached feed — offline</Badge> : null}
            <Button variant="primary" onClick={consult} disabled={consulting}>
              {consulting ? (
                <>
                  <Spinner />
                  Consulting…
                </>
              ) : (
                "Consult the Oracle"
              )}
            </Button>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
            last consulted {timeAgo(fetchedAt)}
          </span>
        </div>
      }
    />
  );

  return (
    <div>
      {header}

      {error ? (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-xs text-rose">
          <span className="flex-1">{error}</span>
          <button
            onClick={consult}
            className="font-mono uppercase tracking-wider underline underline-offset-2 hover:text-ink"
          >
            retry
          </button>
        </div>
      ) : null}

      {news === null ? (
        <OracleSkeleton />
      ) : news.length === 0 ? (
        <Panel>
          <EmptyState
            icon="◍"
            title={consulting ? "Consulting the Oracle…" : "No signals on the wire"}
            hint={
              consulting
                ? "Pulling the freshest AI stories from the feed."
                : "Consult the Oracle to pull the latest trending AI stories."
            }
          />
          {!consulting ? (
            <div className="flex justify-center pb-8">
              <Button variant="primary" onClick={consult}>
                Consult the Oracle
              </Button>
            </div>
          ) : null}
        </Panel>
      ) : (
        <div className="space-y-4">
          <Panel>
            <div className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-4">
              <Stat label="signals" value={news.length} accent />
              <Stat label="top signal" value={`${topPoints} pts`} />
              <Stat label="feed" value={live ? "live" : "cached"} />
              <Stat label="drafted now" value={draftedCount} />
            </div>
          </Panel>

          <ol className="space-y-3">
            {news.map((item, i) => {
              const busy = drafting[item.id];
              const done = drafted[item.id];
              const cardErr = draftErrors[item.id];
              return (
                <li key={item.id}>
                  <Panel className="panel-hover">
                    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:gap-4">
                      <span className="pt-0.5 font-mono text-sm tabular-nums text-ink-faint">
                        {String(i + 1).padStart(2, "0")}
                      </span>

                      <div className="min-w-0 flex-1">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sm font-medium leading-snug text-ink transition-colors hover:text-accent"
                        >
                          {item.title}
                          <span className="ml-1.5 inline-block text-ink-faint" aria-hidden>
                            ↗
                          </span>
                        </a>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Badge tone={item.source === "cached signal" ? "amber" : "sky"}>
                            {item.source}
                          </Badge>
                          <Badge>▲ {item.points}</Badge>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
                        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                          → draft content
                        </span>
                        {done ? (
                          <Link
                            href="/factory"
                            className="font-mono text-xs text-accent underline underline-offset-2 hover:text-ink"
                          >
                            Drafted ✓ — open Factory
                          </Link>
                        ) : (
                          <div className="flex gap-1.5">
                            <Button size="sm" disabled={!!busy} onClick={() => draft(item, "blog")}>
                              {busy === "blog" ? (
                                <>
                                  <Spinner />
                                  Drafting…
                                </>
                              ) : (
                                "Blog post"
                              )}
                            </Button>
                            <Button
                              size="sm"
                              disabled={!!busy}
                              onClick={() => draft(item, "social")}
                            >
                              {busy === "social" ? (
                                <>
                                  <Spinner />
                                  Drafting…
                                </>
                              ) : (
                                "Social drafts"
                              )}
                            </Button>
                          </div>
                        )}
                        {cardErr ? <span className="text-[11px] text-rose">{cardErr}</span> : null}
                      </div>
                    </div>
                  </Panel>
                </li>
              );
            })}
          </ol>

          <p className="pb-2 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
            {live ? "source · hn.algolia.com" : "source · cached evergreen signals"} · ranked by
            feed order
          </p>
        </div>
      )}
    </div>
  );
}
