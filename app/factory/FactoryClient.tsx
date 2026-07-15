"use client";

/* Content Factory client — composer on top, library below.
   POST /api/content/generate to run the factory, GET /api/content for the
   library, PATCH/POST/DELETE /api/content for publish / log-to-vault /
   delete. Export .md happens fully client-side via a Blob download. */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Spinner,
  Panel,
  PanelHeader,
  PageHeader,
  StatusDot,
  Badge,
  Button,
  TextInput,
  EmptyState,
  renderMarkdown,
  timeAgo,
} from "@/components/ui";
import type { ContentItem, ContentKind } from "@/lib/types";

const KIND_ORDER: ContentKind[] = ["blog", "social", "video-script", "research"];

const KIND_META: Record<
  ContentKind,
  { segment: string; badge: string; tone: "accent" | "sky" | "violet" | "amber" }
> = {
  blog: { segment: "BLOG", badge: "blog", tone: "accent" },
  social: { segment: "SOCIAL", badge: "social", tone: "sky" },
  "video-script": { segment: "SCRIPT", badge: "script", tone: "violet" },
  research: { segment: "RESEARCH", badge: "research", tone: "amber" },
};

function normalizeKind(k: string): ContentKind {
  return (KIND_ORDER as string[]).includes(k) ? (k as ContentKind) : "blog";
}

function slugifyFilename(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "content"
  );
}


function LibrarySkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-5" aria-hidden>
      <div className="space-y-3 lg:col-span-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="panel h-20 animate-pulse" />
        ))}
      </div>
      <div className="panel h-72 animate-pulse lg:col-span-3" />
    </div>
  );
}

type Acting = "publish" | "vault" | "delete" | null;

export default function FactoryClient({
  initialTopic,
  initialKind,
}: {
  initialTopic: string;
  initialKind: string;
}) {
  const prefilled = initialTopic.trim().length > 0;

  // Composer
  const [topic, setTopic] = useState(initialTopic.trim());
  const [kind, setKind] = useState<ContentKind>(normalizeKind(initialKind));
  const [context, setContext] = useState("");
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  // Library
  const [items, setItems] = useState<ContentItem[] | null>(null); // null = loading
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [acting, setActing] = useState<Acting>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/content", { cache: "no-store" });
      if (!res.ok) throw new Error(`content ${res.status}`);
      const json = (await res.json()) as { content: ContentItem[] };
      if (aliveRef.current) setItems(json.content);
    } catch {
      if (aliveRef.current) {
        setItems((prev) => prev ?? []);
        setLoadError("Could not load the content library.");
      }
    }
  }, []);

  useEffect(() => {
    // Microtask defer keeps the effect body free of synchronous setState.
    void Promise.resolve().then(load);
  }, [load]);

  const selected =
    items && items.length > 0 ? (items.find((c) => c.id === selectedId) ?? items[0]) : null;

  // Reset per-item feedback whenever the selection changes (render-time
  // derived-state reset — see react.dev "You Might Not Need an Effect").
  const selectedIdActual = selected?.id ?? null;
  const [prevSelectedId, setPrevSelectedId] = useState<string | null>(selectedIdActual);
  if (prevSelectedId !== selectedIdActual) {
    setPrevSelectedId(selectedIdActual);
    setNotice(null);
    setConfirmDelete(false);
  }

  async function run() {
    const t = topic.trim();
    if (!t || running) return;
    setRunning(true);
    setRunError(null);
    try {
      const res = await fetch("/api/content/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, topic: t, context: context.trim() || undefined }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        item?: ContentItem;
        offline?: boolean;
        error?: string;
      };
      if (!res.ok || !json.item) {
        throw new Error(json.error || `The factory jammed (HTTP ${res.status}).`);
      }
      if (!aliveRef.current) return;
      const item = json.item;
      setItems((prev) => [item, ...(prev ?? [])]);
      setSelectedId(item.id);
      setOffline(Boolean(json.offline));
    } catch (err) {
      if (aliveRef.current) {
        setRunError(err instanceof Error ? err.message : "The factory jammed — try again.");
      }
    } finally {
      if (aliveRef.current) setRunning(false);
    }
  }

  async function publish(item: ContentItem) {
    if (acting) return;
    setActing("publish");
    setNotice(null);
    try {
      const res = await fetch("/api/content", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, status: "published" }),
      });
      if (!res.ok) throw new Error();
      const json = (await res.json()) as { item: ContentItem };
      if (!aliveRef.current) return;
      setItems((prev) => (prev ?? []).map((c) => (c.id === item.id ? json.item : c)));
      setNotice({ tone: "ok", text: "Published — marked live in the library." });
    } catch {
      if (aliveRef.current) setNotice({ tone: "err", text: "Publish failed — try again." });
    } finally {
      if (aliveRef.current) setActing(null);
    }
  }

  async function logToVault(item: ContentItem) {
    if (acting) return;
    setActing("vault");
    setNotice(null);
    try {
      const res = await fetch("/api/content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, action: "log-to-vault" }),
      });
      if (!res.ok) throw new Error();
      const json = (await res.json()) as { note: { slug: string } };
      if (!aliveRef.current) return;
      setNotice({ tone: "ok", text: `Logged to vault → ${json.note.slug}.md` });
    } catch {
      if (aliveRef.current) {
        setNotice({ tone: "err", text: "Vault write failed — try again." });
      }
    } finally {
      if (aliveRef.current) setActing(null);
    }
  }

  function exportMd(item: ContentItem) {
    const text = item.body.trimStart().startsWith("#")
      ? item.body
      : `# ${item.title}\n\n${item.body}`;
    const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slugifyFilename(item.title)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNotice({ tone: "ok", text: `Exported ${slugifyFilename(item.title)}.md` });
  }

  async function remove(item: ContentItem) {
    if (acting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setActing("delete");
    setNotice(null);
    try {
      const res = await fetch(`/api/content?id=${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error();
      if (!aliveRef.current) return;
      setItems((prev) => (prev ?? []).filter((c) => c.id !== item.id));
      setSelectedId(null);
      setConfirmDelete(false);
    } catch {
      if (aliveRef.current) {
        setNotice({ tone: "err", text: "Delete failed — try again." });
        setConfirmDelete(false);
      }
    } finally {
      if (aliveRef.current) setActing(null);
    }
  }

  const publishedCount = items?.filter((c) => c.status === "published").length ?? 0;

  return (
    <div>
      <PageHeader
        kicker="EXECUTION"
        title="Content Factory"
        sub="One topic in — finished content out."
        right={
          offline ? <Badge tone="amber">offline mode — template drafts</Badge> : undefined
        }
      />

      {/* ── Composer ── */}
      <Panel className="mb-6">
        <PanelHeader
          title="Composer"
          sub="Feed the machine one topic. It handles the rest."
          right={prefilled ? <Badge tone="sky">queued from Oracle/Astros</Badge> : undefined}
        />
        <div className="space-y-4 p-4">
          <div>
            <label
              htmlFor="factory-topic"
              className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint"
            >
              topic
            </label>
            <TextInput
              id="factory-topic"
              autoFocus={prefilled}
              value={topic}
              placeholder="e.g. local-first AI agents for solo creators"
              onChange={(e) => setTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void run();
              }}
            />
          </div>

          <div>
            <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
              output kind
            </p>
            <div className="flex overflow-hidden rounded-lg border border-line">
              {KIND_ORDER.map((k, i) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  aria-pressed={kind === k}
                  className={`flex-1 px-2 py-2 font-mono text-[11px] uppercase tracking-[0.18em] transition-colors ${
                    kind === k
                      ? "bg-accent/15 text-accent"
                      : "text-ink-dim hover:bg-raised hover:text-ink"
                  } ${i < KIND_ORDER.length - 1 ? "border-r border-line" : ""}`}
                >
                  {KIND_META[k].segment}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="factory-context"
              className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint"
            >
              context <span className="normal-case tracking-normal">(optional)</span>
            </label>
            <textarea
              id="factory-context"
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="Angle, audience, source signal — anything the factory should know."
              rows={3}
              className="w-full resize-y rounded-lg border border-line bg-inset px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-accent/50 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={() => void run()} disabled={running || !topic.trim()}>
              {running ? (
                <>
                  <StatusDot status="online" />
                  Factory running…
                </>
              ) : (
                "Run the factory"
              )}
            </Button>
            {runError ? <span className="text-xs text-rose">{runError}</span> : null}
          </div>
        </div>
      </Panel>

      {/* ── Library ── */}
      {loadError ? (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-xs text-rose">
          <span className="flex-1">{loadError}</span>
          <button
            onClick={() => {
              setLoadError(null);
              void load();
            }}
            className="font-mono uppercase tracking-wider underline underline-offset-2 hover:text-ink"
          >
            retry
          </button>
        </div>
      ) : null}

      {items === null ? (
        <LibrarySkeleton />
      ) : items.length === 0 ? (
        <Panel>
          <EmptyState
            icon="◈"
            title="The factory floor is empty"
            hint="Run the factory on a topic above — or send one over from Oracle or Astros — and finished drafts will stack up here."
          />
        </Panel>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-5">
          {/* List */}
          <Panel className="lg:col-span-2">
            <PanelHeader
              title="Library"
              sub={`${items.length} piece${items.length === 1 ? "" : "s"} · ${publishedCount} published`}
            />
            <ul className="max-h-[70vh] overflow-y-auto">
              {items.map((item) => {
                const active = selected?.id === item.id;
                const meta = KIND_META[item.kind];
                return (
                  <li key={item.id} className="border-b border-line last:border-b-0">
                    <button
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full border-l-2 px-4 py-3 text-left transition-colors ${
                        active
                          ? "border-l-accent bg-accent/5"
                          : "border-l-transparent hover:bg-raised"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Badge tone={meta.tone}>{meta.badge}</Badge>
                        <Badge tone={item.status === "published" ? "accent" : "dim"}>
                          {item.status}
                        </Badge>
                        <span className="ml-auto shrink-0 font-mono text-[10px] uppercase tracking-wider text-ink-faint">
                          {timeAgo(item.createdAt)}
                        </span>
                      </div>
                      <p
                        className={`mt-1.5 truncate text-sm font-medium ${
                          active ? "text-ink" : "text-ink-dim"
                        }`}
                      >
                        {item.title}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Panel>

          {/* Preview */}
          <Panel className="lg:col-span-3">
            <PanelHeader
              title="Preview"
              sub={selected ? selected.title : undefined}
              right={
                selected ? (
                  <Badge tone={selected.status === "published" ? "accent" : "dim"}>
                    {selected.status}
                  </Badge>
                ) : undefined
              }
            />
            {selected ? (
              <>
                <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
                  {selected.status !== "published" ? (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={acting !== null}
                      onClick={() => void publish(selected)}
                    >
                      {acting === "publish" ? (
                        <>
                          <Spinner />
                          Publishing…
                        </>
                      ) : (
                        "Publish"
                      )}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    disabled={acting !== null}
                    onClick={() => void logToVault(selected)}
                  >
                    {acting === "vault" ? (
                      <>
                        <Spinner />
                        Logging…
                      </>
                    ) : (
                      "Log to vault"
                    )}
                  </Button>
                  <Button size="sm" disabled={acting !== null} onClick={() => exportMd(selected)}>
                    Export .md
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    className="ml-auto"
                    disabled={acting === "publish" || acting === "vault"}
                    onClick={() => void remove(selected)}
                  >
                    {acting === "delete" ? (
                      <>
                        <Spinner />
                        Deleting…
                      </>
                    ) : confirmDelete ? (
                      "Confirm delete"
                    ) : (
                      "Delete"
                    )}
                  </Button>
                </div>

                {notice ? (
                  <p
                    className={`border-b border-line px-4 py-2 font-mono text-[11px] ${
                      notice.tone === "ok" ? "text-accent" : "text-rose"
                    }`}
                  >
                    {notice.text}
                  </p>
                ) : null}

                <div className="border-b border-line px-4 py-2">
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                    topic · {selected.topic} · drafted {timeAgo(selected.createdAt)}
                  </span>
                </div>

                <div
                  className="prose-os max-h-[65vh] overflow-y-auto px-5 py-4"
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(selected.body) }}
                />
              </>
            ) : (
              <EmptyState
                icon="◳"
                title="Nothing selected"
                hint="Pick a piece from the library to preview it here."
              />
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
