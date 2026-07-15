"use client";

/* Command Deck — the mission-control home of Agent OS.
   One dense, live view of the fleet: desks, tokens, todos, goals, activity. */

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Panel,
  PanelHeader,
  PageHeader,
  StatusDot,
  Badge,
  Button,
  TextInput,
  EmptyState,
  Stat,
  fmtTokens,
  timeAgo,
} from "@/components/ui";
import type {
  ActivityEvent,
  Agent,
  Goal,
  JournalEntry,
  MissionStage,
  Todo,
} from "@/lib/types";

interface UsageSummary {
  totalInput: number;
  totalOutput: number;
  perAgent: { agentId: string; name: string; color: string; output: number }[];
}

interface DeckData {
  agents: Agent[];
  todos: Todo[];
  goals: Goal[];
  activity: ActivityEvent[];
  usage: UsageSummary;
  journal: JournalEntry[];
  newsFetchedAt: string | null;
  counts: {
    missions: Record<MissionStage, number>;
    content: number;
    sessions: number;
    notes: number;
  };
}

const OFFLINE_MSG = "OS backend unreachable — showing last known state.";

const HORIZON_TONES: Record<Goal["horizon"], "sky" | "violet" | "amber"> = {
  week: "sky",
  month: "violet",
  quarter: "amber",
};

function DeckSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <div className="panel h-24 animate-pulse" />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="panel h-80 animate-pulse lg:col-span-2" />
        <div className="panel h-80 animate-pulse" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="panel h-60 animate-pulse" />
        <div className="panel h-60 animate-pulse" />
        <div className="panel h-60 animate-pulse" />
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="panel h-20 animate-pulse" />
        ))}
      </div>
    </div>
  );
}

function Check({ done, onToggle }: { done: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={done ? "Mark as not done" : "Mark as done"}
      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
        done
          ? "border-accent/60 bg-accent/20 text-accent"
          : "border-line-bright bg-inset text-transparent hover:border-accent/60"
      }`}
    >
      <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M1.5 5.5l2.5 2.5 4.5-5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

export default function CommandDeck() {
  const [data, setData] = useState<DeckData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [todoText, setTodoText] = useState("");
  const [addingTodo, setAddingTodo] = useState(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Bumped by every local mutation so a poll snapshot fetched *before* the
  // mutation can't overwrite the optimistic state when it lands after it.
  const mutationSeq = useRef(0);

  const refresh = useCallback(async () => {
    const seq = mutationSeq.current;
    try {
      const res = await fetch("/api/deck", { cache: "no-store" });
      if (!res.ok) throw new Error(`deck ${res.status}`);
      const json = (await res.json()) as DeckData;
      if (!aliveRef.current || mutationSeq.current !== seq) return;
      setData(json);
      setLastSync(new Date().toISOString());
      setError(null);
    } catch {
      if (aliveRef.current) setError(OFFLINE_MSG);
    }
  }, []);

  useEffect(() => {
    // Microtask defer keeps the effect body free of synchronous setState.
    void Promise.resolve().then(refresh);
    const iv = setInterval(refresh, 15_000);
    return () => clearInterval(iv);
  }, [refresh]);

  async function addTodo(e: FormEvent) {
    e.preventDefault();
    const text = todoText.trim();
    if (!text || addingTodo) return;
    setAddingTodo(true);
    mutationSeq.current++;
    try {
      const res = await fetch("/api/todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error(`todos ${res.status}`);
      const { todo } = (await res.json()) as { todo: Todo };
      setData((d) => (d ? { ...d, todos: [todo, ...d.todos] } : d));
      setTodoText("");
    } catch {
      setError(OFFLINE_MSG);
    } finally {
      setAddingTodo(false);
    }
  }

  async function toggleTodo(todo: Todo) {
    const done = !todo.done;
    mutationSeq.current++;
    setData((d) =>
      d ? { ...d, todos: d.todos.map((t) => (t.id === todo.id ? { ...t, done } : t)) } : d
    );
    try {
      const res = await fetch("/api/todos", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: todo.id, done }),
      });
      if (!res.ok) throw new Error(`todos ${res.status}`);
      if (done) refresh(); // pick up the "To-do shipped" activity event
    } catch {
      setError(OFFLINE_MSG);
      refresh();
    }
  }

  async function deleteTodo(id: string) {
    mutationSeq.current++;
    setData((d) => (d ? { ...d, todos: d.todos.filter((t) => t.id !== id) } : d));
    try {
      const res = await fetch(`/api/todos?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`todos ${res.status}`);
    } catch {
      setError(OFFLINE_MSG);
      refresh();
    }
  }

  async function nudgeGoal(goal: Goal) {
    mutationSeq.current++;
    const progress = Math.min(100, goal.progress + 10);
    setData((d) =>
      d ? { ...d, goals: d.goals.map((g) => (g.id === goal.id ? { ...g, progress } : g)) } : d
    );
    try {
      const res = await fetch("/api/goals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: goal.id, progress }),
      });
      if (!res.ok) throw new Error(`goals ${res.status}`);
      if (progress >= 100) refresh(); // pick up the "Goal completed" activity event
    } catch {
      setError(OFFLINE_MSG);
      refresh();
    }
  }

  const header = (
    <PageHeader
      kicker="agent os / mission control"
      title="Command Deck"
      sub="Every agent, every token, every mission — one live board."
      right={
        <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
          <StatusDot status={error ? "error" : data ? "online" : "idle"} />
          {error ? "link degraded" : data ? `synced ${timeAgo(lastSync)}` : "connecting"}
        </div>
      }
    />
  );

  // First load: skeleton, or a retry card if the very first fetch failed.
  if (!data) {
    return (
      <div>
        {header}
        {error ? (
          <Panel>
            <EmptyState
              icon="⨯"
              title="Command Deck is offline"
              hint="The OS backend did not respond. It retries automatically every 15 seconds."
            />
            <div className="flex justify-center pb-8">
              <Button variant="primary" onClick={refresh}>
                Retry now
              </Button>
            </div>
          </Panel>
        ) : (
          <DeckSkeleton />
        )}
      </div>
    );
  }

  const agents = data.agents.filter((a) => !a.hidden);
  const onlineCount = agents.filter((a) => a.status === "online").length;
  const inFlight = data.counts.missions.plan + data.counts.missions.build + data.counts.missions.review;
  const openTodos = data.todos.filter((t) => !t.done).length;
  const maxOutput = Math.max(1, ...data.usage.perAgent.map((a) => a.output));
  const anyTokens = data.usage.perAgent.some((a) => a.output > 0);
  const agentById = new Map(data.agents.map((a) => [a.id, a]));

  const quickLinks = [
    { href: "/oracle", kicker: "signals", title: "Oracle", meta: data.newsFetchedAt ? `synced ${timeAgo(data.newsFetchedAt)}` : "no sync yet" },
    { href: "/astros", kicker: "ideas", title: "Astros", meta: "keyword engine" },
    { href: "/missions", kicker: "kanban", title: "Missions", meta: `${inFlight} in flight` },
    { href: "/factory", kicker: "content", title: "Factory", meta: `${data.counts.content} item${data.counts.content === 1 ? "" : "s"}` },
    { href: "/galaxy", kicker: "memory", title: "Galaxy", meta: `${data.counts.notes} note${data.counts.notes === 1 ? "" : "s"}` },
  ];

  return (
    <div>
      {header}

      {error ? (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-xs text-rose">
          <span className="flex-1">{error}</span>
          <button onClick={refresh} className="font-mono uppercase tracking-wider underline underline-offset-2 hover:text-ink">
            retry
          </button>
        </div>
      ) : null}

      <div className="space-y-4">
        {/* 1 — stat strip */}
        <Panel>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-4">
            <Stat label="agents online" value={`${onlineCount}/${agents.length}`} accent />
            <Stat label="output tokens" value={fmtTokens(data.usage.totalOutput)} />
            <Stat label="missions in flight" value={inFlight} />
            <Stat label="memory notes" value={data.counts.notes} />
          </div>
        </Panel>

        {/* 2 — agent desks + today / log */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel className="lg:col-span-2">
            <PanelHeader
              title="Agent Desks"
              sub="Every agent on the floor"
              right={<Badge tone="accent">{onlineCount} online</Badge>}
            />
            {agents.length === 0 ? (
              <EmptyState title="No agents on deck" hint="Recruit agents to see their desks here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line font-mono text-[10px] uppercase tracking-[0.18em] text-ink-faint">
                      <th className="px-4 py-2 font-medium">Agent</th>
                      <th className="px-4 py-2 font-medium">Role</th>
                      <th className="px-4 py-2 font-medium">Model</th>
                      <th className="px-4 py-2 font-medium">Ver</th>
                      <th className="px-4 py-2 font-medium">Endpoint</th>
                      <th className="px-4 py-2 text-right font-medium">Tokens</th>
                      <th className="px-4 py-2 text-right font-medium">Active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agents.map((a) => (
                      <tr key={a.id} className="border-b border-line/60 last:border-0">
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <StatusDot status={a.status} />
                            <span
                              className="inline-block h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: a.color }}
                              aria-hidden
                            />
                            <span className="font-medium text-ink">{a.name}</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-dim">{a.role}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-ink-dim">{a.model}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-ink-faint">{a.version}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-ink-faint">{a.endpoint}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-ink-dim">{fmtTokens(a.tokensUsed)}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-xs text-ink-faint">
                          {timeAgo(a.lastActive)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <div className="flex flex-col gap-4">
            <Panel>
              <PanelHeader
                title="Today"
                sub="The short list"
                right={<Badge tone={openTodos > 0 ? "amber" : "dim"}>{openTodos} open</Badge>}
              />
              <form onSubmit={addTodo} className="flex gap-2 border-b border-line px-4 py-3">
                <TextInput
                  value={todoText}
                  onChange={(e) => setTodoText(e.target.value)}
                  placeholder="Add a to-do…"
                  aria-label="New to-do"
                  maxLength={280}
                />
                <Button type="submit" variant="primary" disabled={!todoText.trim() || addingTodo}>
                  Add
                </Button>
              </form>
              {data.todos.length === 0 ? (
                <EmptyState title="Nothing on the list" hint="A clear deck. Add the first move above." />
              ) : (
                <ul className="max-h-64 overflow-y-auto px-2 py-2">
                  {data.todos.map((t) => (
                    <li key={t.id} className="group flex items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-inset/60">
                      <Check done={t.done} onToggle={() => toggleTodo(t)} />
                      <span className={`flex-1 text-sm ${t.done ? "text-ink-faint line-through" : "text-ink"}`}>
                        {t.text}
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteTodo(t.id)}
                        aria-label="Delete to-do"
                        className="mt-0.5 text-xs text-ink-faint opacity-0 transition-opacity hover:text-rose group-hover:opacity-100"
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel>
              <PanelHeader title="Ship's Log" sub="Latest journal entries" />
              {data.journal.length === 0 ? (
                <EmptyState icon="✎" title="No log entries yet" hint="Daily work and lessons land here." />
              ) : (
                <ul className="divide-y divide-line/60 px-4">
                  {data.journal.slice(0, 5).map((j) => (
                    <li key={j.id} className="flex items-start gap-3 py-2.5">
                      <span className="mt-0.5 whitespace-nowrap font-mono text-[10px] text-ink-faint">{j.date}</span>
                      <span className="flex-1 text-xs leading-relaxed text-ink-dim">{j.text}</span>
                      <Badge tone={j.kind === "lesson" ? "amber" : "dim"}>{j.kind}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>

        {/* 3 — token monitor / goals / activity */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel>
            <PanelHeader title="Token Monitor" sub="Output tokens per agent" />
            {anyTokens ? (
              <div className="space-y-3 px-4 py-4">
                {data.usage.perAgent.map((a) => (
                  <div key={a.agentId}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-xs text-ink-dim">{a.name}</span>
                      <span className="font-mono text-[10px] text-ink-faint">{fmtTokens(a.output)}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-inset">
                      <div
                        className="h-full rounded-full transition-[width] duration-500"
                        style={{
                          width: `${(a.output / maxOutput) * 100}%`,
                          minWidth: a.output > 0 ? "3px" : undefined,
                          backgroundColor: a.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No tokens burned yet" hint="Generation runs will light this panel up." />
            )}
            <div className="flex items-center justify-between border-t border-line px-4 py-3 font-mono text-[10px] uppercase tracking-[0.18em] text-ink-faint">
              <span>in · {fmtTokens(data.usage.totalInput)}</span>
              <span className="text-accent">out · {fmtTokens(data.usage.totalOutput)}</span>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Goals" sub="Progress across horizons" />
            {data.goals.length === 0 ? (
              <EmptyState title="No goals set" hint="Set a weekly, monthly or quarterly target." />
            ) : (
              <ul className="space-y-4 px-4 py-4">
                {data.goals.map((g) => (
                  <li key={g.id}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm leading-snug text-ink">{g.text}</p>
                      <Badge tone={HORIZON_TONES[g.horizon]}>{g.horizon}</Badge>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-inset">
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-500"
                          style={{ width: `${g.progress}%` }}
                        />
                      </div>
                      <span className="w-9 text-right font-mono text-[10px] text-ink-dim">{g.progress}%</span>
                      <Button
                        size="sm"
                        onClick={() => nudgeGoal(g)}
                        disabled={g.progress >= 100}
                        title="Nudge progress by 10%"
                      >
                        +10%
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel>
            <PanelHeader title="Activity Feed" sub="What the fleet has been doing" />
            {data.activity.length === 0 ? (
              <EmptyState title="All quiet" hint="Fleet activity streams in here." />
            ) : (
              <ul className="max-h-80 overflow-y-auto px-4 py-1">
                {data.activity.map((ev) => {
                  const agent = ev.agentId ? agentById.get(ev.agentId) : undefined;
                  return (
                    <li key={ev.id} className="flex items-start gap-2.5 border-b border-line/50 py-2.5 last:border-0">
                      <span
                        className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: agent?.color ?? "#5b6878" }}
                        title={agent?.name ?? "System"}
                      />
                      <span className="flex-1 text-xs leading-relaxed text-ink-dim">{ev.text}</span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-faint">{timeAgo(ev.at)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>

        {/* 4 — quick links */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {quickLinks.map((l) => (
            <Link key={l.href} href={l.href} className="panel panel-hover block px-4 py-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-accent">{l.kicker}</p>
              <p className="mt-1 text-sm font-semibold text-ink">{l.title}</p>
              <p className="mt-0.5 font-mono text-[10px] text-ink-faint">{l.meta}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
