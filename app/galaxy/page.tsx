"use client";

/* Memory Galaxy — the Obsidian-style vault rendered as a living star map.
   Left: the canvas galaxy. Right: selected-note detail, "Log today" quick
   capture (work / lesson), and a searchable note index. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Spinner,
  Panel,
  PanelHeader,
  PageHeader,
  Badge,
  Button,
  TextInput,
  EmptyState,
  Stat,
  renderMarkdown,
  timeAgo,
} from "@/components/ui";
import type { MemoryNote } from "@/lib/types";
import GalaxyCanvas, { KIND_COLOR } from "./GalaxyCanvas";

const KIND_TONE: Record<MemoryNote["kind"], "accent" | "sky" | "violet" | "amber"> = {
  system: "accent",
  chat: "sky",
  memory: "violet",
  lesson: "amber",
};

const LEGEND: { kind: MemoryNote["kind"]; label: string }[] = [
  { kind: "system", label: "system" },
  { kind: "chat", label: "chat" },
  { kind: "memory", label: "memory" },
  { kind: "lesson", label: "lesson" },
];

type CaptureTab = "work" | "lesson";


function GalaxySkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-3" aria-hidden>
      <div className="panel h-[540px] animate-pulse lg:col-span-2" />
      <div className="space-y-4">
        <div className="panel h-44 animate-pulse" />
        <div className="panel h-64 animate-pulse" />
        <div className="panel h-56 animate-pulse" />
      </div>
    </div>
  );
}

export default function GalaxyPage() {
  const [notes, setNotes] = useState<MemoryNote[] | null>(null); // null = first load
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  // "Log today" capture
  const [tab, setTab] = useState<CaptureTab>("work");
  const [title, setTitle] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Delete
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/vault", { cache: "no-store" });
      if (!res.ok) throw new Error(`vault ${res.status}`);
      const json = (await res.json()) as { notes: MemoryNote[] };
      if (!aliveRef.current) return;
      setNotes(json.notes);
      setError(null);
    } catch {
      if (!aliveRef.current) return;
      setError("Could not reach the memory vault.");
      setNotes((n) => n ?? []);
    }
  }, []);

  useEffect(() => {
    // Microtask defer keeps the effect body free of synchronous setState.
    void Promise.resolve().then(load);
  }, [load]);

  const slugSet = useMemo(() => new Set((notes ?? []).map((n) => n.slug)), [notes]);

  const linkCount = useMemo(
    () =>
      (notes ?? []).reduce(
        (acc, n) => acc + n.links.filter((l) => slugSet.has(l)).length,
        0
      ),
    [notes, slugSet]
  );

  const lessonCount = useMemo(
    () => (notes ?? []).filter((n) => n.kind === "lesson").length,
    [notes]
  );

  const selectedNote = useMemo(
    () => (selected ? (notes ?? []).find((n) => n.slug === selected) ?? null : null),
    [notes, selected]
  );

  // Parsed once per selection — typing in the capture/search inputs re-renders
  // this component and must not re-run the markdown parser.
  const selectedHtml = useMemo(
    () => (selectedNote ? renderMarkdown(selectedNote.body) : ""),
    [selectedNote]
  );

  const filtered = useMemo(() => {
    const list = notes ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.slug.includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [notes, search]);

  const select = useCallback((slug: string | null) => {
    setSelected(slug);
    setDeleteError(null);
  }, []);

  async function saveCapture() {
    const t = title.trim();
    if (!t || saving) return;
    setSaving(true);
    setSaveError(null);
    const payload =
      tab === "lesson"
        ? { title: t, body: bodyText.trim() || t, kind: "lesson", linkTo: ["agent-os"] }
        : {
            title: t,
            body: bodyText.trim() || t,
            kind: "memory",
            tags: ["work"],
            linkTo: ["agent-os"],
          };
    try {
      const res = await fetch("/api/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`vault ${res.status}`);
      const json = (await res.json()) as { note: MemoryNote };
      if (!aliveRef.current) return;
      setTitle("");
      setBodyText("");
      await load();
      if (aliveRef.current) setSelected(json.note.slug);
    } catch {
      if (aliveRef.current) setSaveError("Save failed — the vault did not accept the note.");
    } finally {
      if (aliveRef.current) setSaving(false);
    }
  }

  async function deleteSelected() {
    if (!selectedNote || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/vault/${encodeURIComponent(selectedNote.slug)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error || `delete ${res.status}`);
      }
      if (!aliveRef.current) return;
      setSelected(null);
      await load();
    } catch (e) {
      if (aliveRef.current) {
        setDeleteError(e instanceof Error && e.message ? e.message : "Delete failed.");
      }
    } finally {
      if (aliveRef.current) setDeleting(false);
    }
  }

  const statChips = (
    <div className="flex items-end gap-8">
      <Stat label="stars" value={notes ? notes.length : "—"} accent />
      <Stat label="links" value={notes ? linkCount : "—"} />
      <Stat label="lessons" value={notes ? lessonCount : "—"} />
    </div>
  );

  return (
    <div>
      <PageHeader
        kicker="MEMORY"
        title="Memory Galaxy"
        sub="Every star is a memory. Today's lessons make tomorrow's system smarter."
        right={statChips}
      />

      {error ? (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-xs text-rose">
          <span className="flex-1">{error}</span>
          <button
            onClick={() => void load()}
            className="font-mono uppercase tracking-wider underline underline-offset-2 hover:text-ink"
          >
            retry
          </button>
        </div>
      ) : null}

      {notes === null ? (
        <GalaxySkeleton />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {/* ── Star map ─────────────────────────────────────────────── */}
          <div className="lg:col-span-2">
            <Panel>
              <PanelHeader
                title="Star map"
                sub="Click a star to open its memory — lines are wiki links"
              />
              <div className="h-[480px]">
                {notes.length === 0 ? (
                  <EmptyState
                    icon="✦"
                    title="The galaxy is dark"
                    hint="Log today's work or a lesson to ignite the first star."
                  />
                ) : (
                  <GalaxyCanvas notes={notes} selected={selected} onSelect={select} />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line px-4 py-2.5">
                {LEGEND.map((l) => (
                  <span key={l.kind} className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: KIND_COLOR[l.kind] }}
                    />
                    <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                      {l.label}
                    </span>
                  </span>
                ))}
              </div>
            </Panel>
          </div>

          {/* ── Right column ─────────────────────────────────────────── */}
          <div className="space-y-4">
            {/* Selected note */}
            <Panel>
              <PanelHeader
                title="Memory detail"
                right={
                  selectedNote ? <Badge tone={KIND_TONE[selectedNote.kind]}>{selectedNote.kind}</Badge> : undefined
                }
              />
              {selectedNote ? (
                <div className="p-4">
                  <h3 className="text-base font-semibold leading-snug text-ink">
                    {selectedNote.title}
                  </h3>
                  <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                    logged {timeAgo(selectedNote.createdAt)} · {selectedNote.slug}
                  </p>
                  {selectedNote.tags.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {selectedNote.tags.map((t) => (
                        <Badge key={t}>#{t}</Badge>
                      ))}
                    </div>
                  ) : null}
                  <div
                    className="prose-os mt-3 max-h-60 overflow-y-auto text-sm"
                    dangerouslySetInnerHTML={{ __html: selectedHtml }}
                  />
                  {selectedNote.links.length > 0 ? (
                    <div className="mt-4">
                      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                        constellation links
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {selectedNote.links.map((l) =>
                          slugSet.has(l) ? (
                            <button
                              key={l}
                              onClick={() => select(l)}
                              className="rounded-full border border-accent/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-accent transition-colors hover:bg-accent/10"
                            >
                              [[{l}]]
                            </button>
                          ) : (
                            <span
                              key={l}
                              title="linked note does not exist yet"
                              className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-faint"
                            >
                              [[{l}]]
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  ) : null}
                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
                    {selectedNote.slug === "agent-os" ? (
                      <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                        root star — permanent
                      </span>
                    ) : (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={deleteSelected}
                        disabled={deleting}
                      >
                        {deleting ? (
                          <>
                            <Spinner />
                            Deleting…
                          </>
                        ) : (
                          "Delete memory"
                        )}
                      </Button>
                    )}
                    <button
                      onClick={() => select(null)}
                      className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint underline-offset-2 hover:text-ink hover:underline"
                    >
                      deselect
                    </button>
                  </div>
                  {deleteError ? (
                    <p className="mt-2 text-[11px] text-rose">{deleteError}</p>
                  ) : null}
                </div>
              ) : (
                <EmptyState
                  icon="✦"
                  title="No star selected"
                  hint="Click a star on the map or pick a note from the index below."
                />
              )}
            </Panel>

            {/* Log today */}
            <Panel>
              <PanelHeader
                title="Log today"
                sub="Feed the galaxy — today's notes become tomorrow's context"
              />
              <div className="space-y-3 p-4">
                <div className="flex gap-1.5">
                  {(["work", "lesson"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => {
                        setTab(t);
                        setSaveError(null);
                      }}
                      className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
                        tab === t
                          ? "border-accent/50 bg-accent/10 text-accent"
                          : "border-line text-ink-dim hover:border-line-bright hover:text-ink"
                      }`}
                    >
                      {t === "work" ? "Today's work" : "Today's lesson"}
                    </button>
                  ))}
                </div>
                <TextInput
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    tab === "work" ? "What did you ship today?" : "What did you learn today?"
                  }
                  maxLength={120}
                />
                <textarea
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  rows={4}
                  placeholder={
                    tab === "work"
                      ? "Details, decisions, follow-ups… markdown and [[wiki links]] welcome."
                      : "What happened, why it matters, what changes tomorrow…"
                  }
                  className="w-full resize-y rounded-lg border border-line bg-inset px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-accent/50 focus:outline-none"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                    links to [[agent-os]] · journal: {tab}
                  </span>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={saveCapture}
                    disabled={saving || !title.trim()}
                  >
                    {saving ? (
                      <>
                        <Spinner />
                        Saving…
                      </>
                    ) : (
                      "Save star"
                    )}
                  </Button>
                </div>
                {saveError ? <p className="text-[11px] text-rose">{saveError}</p> : null}
              </div>
            </Panel>

            {/* Note index */}
            <Panel>
              <PanelHeader
                title="Note index"
                sub={
                  notes.length === 0
                    ? "No notes yet"
                    : `${filtered.length} of ${notes.length} note${notes.length === 1 ? "" : "s"}`
                }
              />
              <div className="p-3">
                <TextInput
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search titles, tags, slugs…"
                />
                {notes.length === 0 ? (
                  <p className="px-1 pb-1 pt-3 text-xs text-ink-faint">
                    The index fills up as you log memories.
                  </p>
                ) : filtered.length === 0 ? (
                  <p className="px-1 pb-1 pt-3 text-xs text-ink-faint">
                    No notes match “{search.trim()}”.
                  </p>
                ) : (
                  <ul className="mt-2 max-h-64 space-y-0.5 overflow-y-auto pr-0.5">
                    {filtered.map((n) => (
                      <li key={n.slug}>
                        <button
                          onClick={() => select(n.slug)}
                          className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                            selected === n.slug
                              ? "border-accent/40 bg-accent/5"
                              : "border-transparent hover:border-line hover:bg-inset"
                          }`}
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: KIND_COLOR[n.kind] }}
                            title={n.kind}
                          />
                          <span className="min-w-0 flex-1 truncate text-xs text-ink">
                            {n.title}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-ink-faint">
                            {timeAgo(n.createdAt)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
