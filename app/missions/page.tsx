"use client";

/* Missions — kanban board for agent teams: Plan → Build → Review → Ship.
   Native HTML5 drag & drop between columns (with ◀ ▶ button fallback),
   optimistic updates with revert on error. */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  PageHeader,
  Badge,
  Button,
  TextInput,
  EmptyState,
  timeAgo,
} from "@/components/ui";
import type { Agent, Mission, MissionStage } from "@/lib/types";

interface BoardPayload {
  missions: Mission[];
  agents: Agent[];
}

const STAGES: {
  key: MissionStage;
  label: string;
  hint: string;
  topBorder: string;
  text: string;
  tone: "sky" | "amber" | "violet" | "accent";
}[] = [
  { key: "plan", label: "Plan", hint: "scoping", topBorder: "border-t-sky", text: "text-sky", tone: "sky" },
  { key: "build", label: "Build", hint: "in progress", topBorder: "border-t-amber", text: "text-amber", tone: "amber" },
  { key: "review", label: "Review", hint: "checking", topBorder: "border-t-violet", text: "text-violet", tone: "violet" },
  { key: "ship", label: "Ship", hint: "done", topBorder: "border-t-accent", text: "text-accent", tone: "accent" },
];

const STAGE_ORDER: MissionStage[] = ["plan", "build", "review", "ship"];

function BoardSkeleton() {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="panel min-h-[440px] animate-pulse" />
      ))}
    </div>
  );
}

export default function MissionsPage() {
  const [missions, setMissions] = useState<Mission[] | null>(null); // null = first load
  const [agents, setAgents] = useState<Agent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [dragOver, setDragOver] = useState<MissionStage | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  // Keep a live snapshot for optimistic-update reverts.
  const missionsRef = useRef<Mission[] | null>(null);
  useEffect(() => {
    missionsRef.current = missions;
  }, [missions]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/missions", { cache: "no-store" });
      if (!res.ok) throw new Error(`missions ${res.status}`);
      const json = (await res.json()) as BoardPayload;
      setMissions(json.missions);
      setAgents(json.agents);
    } catch {
      setError("Could not reach mission control — the board failed to load.");
    }
  }, []);

  useEffect(() => {
    // Microtask defer keeps the effect body free of synchronous setState.
    void Promise.resolve().then(load);
  }, [load]);

  // Close any open card menu on outside click.
  useEffect(() => {
    if (!menuFor) return;
    const onDoc = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el || !el.closest("[data-card-menu]")) setMenuFor(null);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menuFor]);

  /** Optimistically apply a patch, PATCH the API, revert on failure. */
  const patchMission = useCallback(
    async (id: string, patch: Partial<Pick<Mission, "stage" | "agentId" | "title" | "notes">>) => {
      const snapshot = missionsRef.current;
      if (!snapshot) return;
      setError(null);
      setMissions(
        snapshot.map((m) =>
          m.id === id ? { ...m, ...patch, updatedAt: new Date().toISOString() } : m
        )
      );
      try {
        const res = await fetch(`/api/missions/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!res.ok) throw new Error(`patch ${res.status}`);
        const json = (await res.json()) as { mission: Mission };
        setMissions((prev) => prev?.map((m) => (m.id === id ? json.mission : m)) ?? prev);
      } catch {
        // Re-sync from the server rather than restoring the pre-request
        // snapshot — other updates may have succeeded while this one flew.
        await load();
        setError("Update failed — the board was re-synced.");
      }
    },
    [load]
  );

  const deleteMission = useCallback(async (id: string) => {
    const snapshot = missionsRef.current;
    if (!snapshot) return;
    setError(null);
    setMenuFor(null);
    setMissions(snapshot.filter((m) => m.id !== id));
    try {
      const res = await fetch(`/api/missions/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`delete ${res.status}`);
    } catch {
      await load();
      setError("Delete failed — the board was re-synced.");
    }
  }, [load]);

  async function addMission(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t || adding) return;
    setAdding(true);
    setError(null);
    try {
      const res = await fetch("/api/missions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: t }),
      });
      if (!res.ok) throw new Error(`create ${res.status}`);
      const json = (await res.json()) as { mission: Mission };
      setMissions((prev) => [json.mission, ...(prev ?? [])]);
      setTitle("");
    } catch {
      setError("Could not launch the mission — try again.");
    } finally {
      setAdding(false);
    }
  }

  function moveToStage(mission: Mission, stage: MissionStage) {
    if (mission.stage === stage) return;
    void patchMission(mission.id, { stage });
  }

  function onDrop(e: DragEvent<HTMLElement>, stage: MissionStage) {
    e.preventDefault();
    setDragOver(null);
    setDraggingId(null);
    const id = e.dataTransfer.getData("text/plain");
    const mission = missionsRef.current?.find((m) => m.id === id);
    if (mission) moveToStage(mission, stage);
  }

  const agentById = new Map(agents.map((a) => [a.id, a] as const));
  const loading = missions === null && !error;
  const loadFailed = missions === null && !!error;

  return (
    <div>
      <PageHeader
        kicker="EXECUTION"
        title="Missions"
        sub="Drop a task on the board — your agents pick it up."
        right={
          <form onSubmit={addMission} className="flex items-center gap-2">
            <div className="w-56 sm:w-64">
              <TextInput
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="New mission…"
                aria-label="New mission title"
                disabled={adding}
              />
            </div>
            <Button variant="primary" type="submit" disabled={adding || !title.trim()}>
              {adding ? "Launching…" : "Launch"}
            </Button>
          </form>
        }
      />

      {error && missions !== null ? (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-xs text-rose">
          <span className="flex-1">{error}</span>
          <button
            onClick={() => setError(null)}
            className="font-mono uppercase tracking-wider underline underline-offset-2 hover:text-ink"
          >
            dismiss
          </button>
        </div>
      ) : null}

      {loading ? (
        <BoardSkeleton />
      ) : loadFailed ? (
        <div className="panel">
          <EmptyState
            icon="✕"
            title="Mission board offline"
            hint={error ?? "The board could not be loaded."}
          />
          <div className="flex justify-center pb-8">
            <Button
              variant="primary"
              onClick={() => {
                setError(null);
                void load();
              }}
            >
              Retry
            </Button>
          </div>
        </div>
      ) : missions && missions.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="◫"
            title="No missions in flight — add one above"
            hint="New missions land in Plan, then get dragged through Build and Review to Ship."
          />
        </div>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
          {STAGES.map((cfg, stageIdx) => {
            const columnMissions = (missions ?? []).filter((m) => m.stage === cfg.key);
            const isOver = dragOver === cfg.key;
            return (
              <section
                key={cfg.key}
                aria-label={`${cfg.label} column`}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dragOver !== cfg.key) setDragOver(cfg.key);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setDragOver(null);
                  }
                }}
                onDrop={(e) => onDrop(e, cfg.key)}
                className={`flex min-h-[440px] flex-col rounded-xl border border-t-2 transition-colors ${cfg.topBorder} ${
                  isOver ? "border-accent/40 bg-accent/5" : "border-line bg-panel"
                }`}
              >
                <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
                  <div className="flex items-baseline gap-2">
                    <h2 className={`font-mono text-[11px] font-semibold uppercase tracking-[0.22em] ${cfg.text}`}>
                      {cfg.label}
                    </h2>
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint">
                      {cfg.hint}
                    </span>
                  </div>
                  <Badge tone={cfg.tone}>{columnMissions.length}</Badge>
                </header>

                <div className="flex flex-1 flex-col gap-2 p-2">
                  {columnMissions.length === 0 ? (
                    <div
                      className={`flex flex-1 items-center justify-center rounded-lg border border-dashed px-3 py-8 text-center font-mono text-[10px] uppercase tracking-[0.2em] transition-colors ${
                        isOver ? "border-accent/40 text-accent" : "border-line text-ink-faint"
                      }`}
                    >
                      drop a mission here
                    </div>
                  ) : (
                    columnMissions.map((m) => {
                      const agent = m.agentId ? agentById.get(m.agentId) : undefined;
                      const menuOpen = menuFor === m.id;
                      return (
                        <article
                          key={m.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("text/plain", m.id);
                            e.dataTransfer.effectAllowed = "move";
                            setDraggingId(m.id);
                            setMenuFor(null);
                          }}
                          onDragEnd={() => {
                            setDraggingId(null);
                            setDragOver(null);
                          }}
                          className={`group cursor-grab rounded-lg border border-line bg-raised p-3 transition-all active:cursor-grabbing hover:border-line-bright ${
                            draggingId === m.id ? "opacity-40" : ""
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-medium leading-snug text-ink">
                              {m.title}
                            </h3>
                            <button
                              data-card-menu
                              aria-label="Mission menu"
                              aria-expanded={menuOpen}
                              onClick={() => setMenuFor(menuOpen ? null : m.id)}
                              className={`shrink-0 rounded border px-1.5 text-xs leading-5 transition-colors ${
                                menuOpen
                                  ? "border-line-bright text-ink"
                                  : "border-transparent text-ink-faint hover:border-line hover:text-ink"
                              }`}
                            >
                              ⋯
                            </button>
                          </div>

                          {m.notes ? (
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-dim">
                              {m.notes}
                            </p>
                          ) : null}

                          {menuOpen ? (
                            <div
                              data-card-menu
                              className="mt-2 space-y-2 rounded-lg border border-line bg-inset p-2"
                            >
                              <label className="block">
                                <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                                  assign agent
                                </span>
                                <select
                                  value={m.agentId ?? ""}
                                  onChange={(e) =>
                                    void patchMission(m.id, {
                                      agentId: e.target.value || null,
                                    })
                                  }
                                  className="w-full rounded-md border border-line bg-raised px-2 py-1.5 text-xs text-ink focus:border-accent/50 focus:outline-none"
                                >
                                  <option value="">unassigned</option>
                                  {agents.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <Button
                                variant="danger"
                                size="sm"
                                className="w-full justify-center"
                                onClick={() => void deleteMission(m.id)}
                              >
                                Delete mission
                              </Button>
                            </div>
                          ) : null}

                          <div className="mt-3 flex items-center justify-between gap-2">
                            {agent ? (
                              <span className="flex min-w-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-dim">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: agent.color }}
                                  aria-hidden
                                />
                                <span className="truncate">{agent.name}</span>
                              </span>
                            ) : (
                              <span className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">
                                unassigned
                              </span>
                            )}
                            <span className="shrink-0 font-mono text-[10px] text-ink-faint">
                              {timeAgo(m.updatedAt)}
                            </span>
                          </div>

                          <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
                            <button
                              aria-label={
                                stageIdx > 0
                                  ? `Move to ${STAGES[stageIdx - 1].label}`
                                  : "Already in the first stage"
                              }
                              title={stageIdx > 0 ? `◀ ${STAGES[stageIdx - 1].label}` : undefined}
                              disabled={stageIdx === 0}
                              onClick={() => moveToStage(m, STAGE_ORDER[stageIdx - 1])}
                              className="rounded border border-line px-2 py-0.5 text-[10px] text-ink-dim transition-colors hover:border-line-bright hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              ◀
                            </button>
                            <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink-faint">
                              drag or step
                            </span>
                            <button
                              aria-label={
                                stageIdx < STAGES.length - 1
                                  ? `Move to ${STAGES[stageIdx + 1].label}`
                                  : "Already shipped"
                              }
                              title={
                                stageIdx < STAGES.length - 1
                                  ? `${STAGES[stageIdx + 1].label} ▶`
                                  : undefined
                              }
                              disabled={stageIdx === STAGES.length - 1}
                              onClick={() => moveToStage(m, STAGE_ORDER[stageIdx + 1])}
                              className="rounded border border-line px-2 py-0.5 text-[10px] text-ink-dim transition-colors hover:border-line-bright hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              ▶
                            </button>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
