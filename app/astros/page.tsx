"use client";

/* Hermes Astros — keyword ideas engine.
   Left: the watched-keyword list (chips; click one to mine just that term).
   Right: the ideas feed with per-idea hand-offs into the Content Factory. */

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  PageHeader,
  Panel,
  PanelHeader,
  Badge,
  Button,
  TextInput,
  EmptyState,
  StatusDot,
  timeAgo,
} from "@/components/ui";
import type { Idea, Keyword } from "@/lib/types";

const STATUS_TONE: Record<Idea["status"], "accent" | "amber" | "dim"> = {
  new: "accent",
  queued: "amber",
  done: "dim",
};

function factoryHref(title: string, kind: "video-script" | "blog"): string {
  return `/factory?topic=${encodeURIComponent(title)}&kind=${kind}`;
}

export default function AstrosPage() {
  // Watchlist
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [kwLoading, setKwLoading] = useState(true);
  const [kwError, setKwError] = useState<string | null>(null);
  const [newTerm, setNewTerm] = useState("");
  const [addingKw, setAddingKw] = useState(false);

  // Ideas feed
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [ideasLoading, setIdeasLoading] = useState(true);
  const [ideasError, setIdeasError] = useState<string | null>(null);
  const [freshIds, setFreshIds] = useState<string[]>([]);

  // Engine state
  const [scanning, setScanning] = useState<string | null>(null); // "all" | keywordId
  const [busyIdea, setBusyIdea] = useState<string | null>(null);
  const [live, setLive] = useState<boolean | null>(null);

  // UX
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "err" } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* ── bootstrap ─────────────────────────────────────────────────────── */

  useEffect(() => {
    let cancelled = false;

    loadKeywords(() => cancelled);
    loadIdeas(() => cancelled);

    (async () => {
      try {
        const res = await fetch("/api/settings");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!cancelled) setLive(Boolean(data.hasKey));
      } catch {
        // badge stays hidden until the first scan reports live/offline
      }
    })();

    return () => {
      cancelled = true;
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  async function loadKeywords(isCancelled: () => boolean = () => false) {
    setKwLoading(true);
    setKwError(null);
    try {
      const res = await fetch("/api/keywords");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!isCancelled()) setKeywords(data.keywords ?? []);
    } catch {
      if (!isCancelled()) setKwError("Could not load the watchlist");
    } finally {
      if (!isCancelled()) setKwLoading(false);
    }
  }

  async function loadIdeas(isCancelled: () => boolean = () => false) {
    setIdeasLoading(true);
    setIdeasError(null);
    try {
      const res = await fetch("/api/ideas");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!isCancelled()) setIdeas(data.ideas ?? []);
    } catch {
      if (!isCancelled()) setIdeasError("Could not load the ideas feed");
    } finally {
      if (!isCancelled()) setIdeasLoading(false);
    }
  }

  function showToast(text: string, tone: "ok" | "err" = "ok") {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, tone });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }

  /* ── watchlist actions ─────────────────────────────────────────────── */

  async function addKeyword(e: FormEvent) {
    e.preventDefault();
    const term = newTerm.trim();
    if (!term || addingKw) return;
    setAddingKw(true);
    try {
      const res = await fetch("/api/keywords", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        showToast(data?.error || "Already watching that keyword", "err");
        return;
      }
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      setKeywords((prev) => [...prev, data.keyword]);
      setNewTerm("");
      showToast(`Watching "${data.keyword.term}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to add keyword", "err");
    } finally {
      setAddingKw(false);
    }
  }

  async function removeKeyword(id: string) {
    try {
      const res = await fetch(`/api/keywords?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setKeywords((prev) => prev.filter((k) => k.id !== id));
    } catch {
      showToast("Failed to remove keyword", "err");
    }
  }

  /* ── idea engine ───────────────────────────────────────────────────── */

  async function scan(keywordId?: string) {
    if (scanning) return;
    setScanning(keywordId ?? "all");
    try {
      const res = await fetch("/api/ideas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(keywordId ? { keywordId } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      const mined: Idea[] = data.ideas ?? [];
      setIdeas((prev) => [...mined, ...prev]);
      setFreshIds(mined.map((i) => i.id));
      setLive(!data.offline);
      showToast(
        `Mined ${mined.length} ideas${data.offline ? " — offline templates" : ""}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Scan failed", "err");
    } finally {
      setScanning(null);
    }
  }

  async function setStatus(id: string, status: Idea["status"]) {
    if (busyIdea) return;
    setBusyIdea(id);
    try {
      const res = await fetch("/api/ideas", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      setIdeas((prev) => prev.map((i) => (i.id === id ? data.idea : i)));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update idea", "err");
    } finally {
      setBusyIdea(null);
    }
  }

  /* ── render ────────────────────────────────────────────────────────── */

  const newCount = ideas.filter((i) => i.status === "new").length;

  const headerRight = (
    <div className="flex items-center gap-2">
      {live !== null &&
        (live ? (
          <Badge tone="accent">
            <StatusDot status="online" /> live
          </Badge>
        ) : (
          <Badge tone="amber">offline mode</Badge>
        ))}
      <Button
        variant="primary"
        onClick={() => scan()}
        disabled={scanning !== null || keywords.length === 0}
        title={
          keywords.length === 0
            ? "Add a keyword to the watchlist first"
            : "Mine ideas across the whole watchlist"
        }
      >
        {scanning === "all" ? (
          <>
            <StatusDot status="busy" /> Scanning…
          </>
        ) : (
          "Scan for ideas"
        )}
      </Button>
    </div>
  );

  return (
    <div>
      <PageHeader
        kicker="SIGNALS"
        title="Hermes Astros"
        sub="The keyword ideas engine. Astros watches your terms and mines fresh, specific content angles every day — one click hands any idea to the Content Factory."
        right={headerRight}
      />

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* ── Watched keywords ── */}
        <Panel className="self-start">
          <PanelHeader
            title="Watched keywords"
            sub="Click a chip to mine that keyword only"
          />
          <div className="space-y-4 p-4">
            <form onSubmit={addKeyword} className="flex gap-2">
              <TextInput
                value={newTerm}
                onChange={(e) => setNewTerm(e.target.value)}
                placeholder="Watch a keyword…"
                maxLength={80}
                disabled={addingKw}
                aria-label="New keyword"
              />
              <Button
                type="submit"
                variant="primary"
                disabled={addingKw || !newTerm.trim()}
              >
                {addingKw ? "…" : "Add"}
              </Button>
            </form>

            {kwLoading ? (
              <div className="flex flex-wrap gap-2">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="h-7 w-24 animate-pulse rounded-full border border-line bg-inset"
                  />
                ))}
              </div>
            ) : kwError ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2">
                <p className="text-xs text-rose">{kwError}</p>
                <Button size="sm" onClick={() => loadKeywords()}>
                  Retry
                </Button>
              </div>
            ) : keywords.length === 0 ? (
              <EmptyState
                icon="✳"
                title="No keywords watched"
                hint="Add a term above — Astros can only mine what it watches."
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                {keywords.map((k) => (
                  <span
                    key={k.id}
                    className="inline-flex items-center overflow-hidden rounded-full border border-line bg-inset font-mono text-xs"
                  >
                    <button
                      onClick={() => scan(k.id)}
                      disabled={scanning !== null}
                      title={`Mine ideas for "${k.term}"`}
                      className="inline-flex items-center gap-1.5 px-3 py-1 text-ink-dim transition-colors hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {scanning === k.id ? <StatusDot status="busy" /> : null}
                      {k.term}
                    </button>
                    <button
                      onClick={() => removeKeyword(k.id)}
                      disabled={scanning !== null}
                      aria-label={`Stop watching "${k.term}"`}
                      title={`Stop watching "${k.term}"`}
                      className="border-l border-line px-2 py-1 text-ink-faint transition-colors hover:bg-rose/10 hover:text-rose disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
              {keywords.length} term{keywords.length === 1 ? "" : "s"} under watch
            </p>
          </div>
        </Panel>

        {/* ── Ideas feed ── */}
        <Panel>
          <PanelHeader
            title="Ideas feed"
            sub="Newest first — hand any idea straight to the Factory"
            right={
              <div className="flex items-center gap-2">
                {newCount > 0 ? <Badge tone="accent">{newCount} new</Badge> : null}
                <Badge tone="dim">
                  {ideas.length} idea{ideas.length === 1 ? "" : "s"}
                </Badge>
              </div>
            }
          />

          {ideasLoading ? (
            <div className="space-y-3 p-4">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-28 animate-pulse rounded-lg border border-line bg-inset"
                />
              ))}
            </div>
          ) : ideasError ? (
            <div className="p-4">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2">
                <p className="text-sm text-rose">{ideasError}</p>
                <Button size="sm" onClick={() => loadIdeas()}>
                  Retry
                </Button>
              </div>
            </div>
          ) : ideas.length === 0 ? (
            <EmptyState
              icon="✳"
              title="No ideas mined yet"
              hint='Hit "Scan for ideas" to mine the whole watchlist, or click a keyword chip to target one term.'
            />
          ) : (
            <div className="space-y-3 p-4">
              {ideas.map((idea) => (
                <article
                  key={idea.id}
                  className={`rounded-lg border bg-inset p-4 transition-colors ${
                    freshIds.includes(idea.id) ? "border-accent/40" : "border-line"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3
                      className={`text-sm font-semibold ${
                        idea.status === "done" ? "text-ink-faint line-through" : "text-ink"
                      }`}
                    >
                      {idea.title}
                    </h3>
                    <Badge tone={STATUS_TONE[idea.status]}>{idea.status}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-ink-dim">{idea.angle}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge tone="violet">{idea.keyword}</Badge>
                    <span className="font-mono text-[11px] text-ink-faint">
                      {timeAgo(idea.createdAt)}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-2.5">
                    <Link
                      href={factoryHref(idea.title, "video-script")}
                      className="font-mono text-[11px] uppercase tracking-wider text-sky transition-colors hover:underline"
                    >
                      Write script →
                    </Link>
                    <Link
                      href={factoryHref(idea.title, "blog")}
                      className="font-mono text-[11px] uppercase tracking-wider text-accent transition-colors hover:underline"
                    >
                      Draft blog →
                    </Link>
                    <div className="ml-auto flex gap-1.5">
                      {idea.status === "new" ? (
                        <Button
                          size="sm"
                          onClick={() => setStatus(idea.id, "queued")}
                          disabled={busyIdea === idea.id}
                        >
                          Queue
                        </Button>
                      ) : null}
                      {idea.status !== "done" ? (
                        <Button
                          size="sm"
                          onClick={() => setStatus(idea.id, "done")}
                          disabled={busyIdea === idea.id}
                        >
                          Done
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => setStatus(idea.id, "new")}
                          disabled={busyIdea === idea.id}
                        >
                          Reopen
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {toast ? (
        <div
          className={`fixed bottom-6 right-6 z-50 rounded-lg border bg-raised px-4 py-2 text-sm shadow-lg ${
            toast.tone === "ok" ? "border-accent/40 text-accent" : "border-rose/40 text-rose"
          }`}
        >
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
