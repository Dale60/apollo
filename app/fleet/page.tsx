"use client";

/* Agent Fleet — the model layer + agent registry. Agents are disposable,
   the system is what lasts: swap models in and out, hide the noisy ones,
   recruit new workers, watch the token burn. */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  PageHeader,
  Panel,
  PanelHeader,
  StatusDot,
  Badge,
  Button,
  TextInput,
  EmptyState,
  Stat,
  fmtTokens,
  timeAgo,
} from "@/components/ui";
import type { Agent, AgentStatus, AgentTier, UsageEvent } from "@/lib/types";

interface FleetPayload {
  agents: Agent[];
  usage: UsageEvent[];
}

const STATUSES: AgentStatus[] = ["online", "idle", "busy", "offline", "error"];
const CORE_IDS = new Set(["claude", "apollo"]);

const EMPTY_FORM = {
  name: "",
  role: "",
  provider: "",
  model: "",
  endpoint: "",
  tier: "free" as AgentTier,
  color: "#8b98ad",
};

function FleetSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <div className="panel h-48 animate-pulse" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="panel h-56 animate-pulse" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="panel h-64 animate-pulse lg:col-span-2" />
        <div className="panel h-64 animate-pulse" />
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
        {label}
      </span>
      {children}
    </label>
  );
}

function ModelGroup({
  label,
  labelClass,
  ethos,
  agents,
}: {
  label: string;
  labelClass: string;
  ethos: string;
  agents: Agent[];
}) {
  return (
    <div className="p-4">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h3
          className={`font-mono text-[11px] font-semibold uppercase tracking-[0.25em] ${labelClass}`}
        >
          {label}
        </h3>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint">
          {ethos}
        </span>
      </div>
      {agents.length === 0 ? (
        <p className="mt-4 font-mono text-[11px] uppercase tracking-wider text-ink-faint">
          no agents on this tier
        </p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {agents.map((a) => (
            <li
              key={a.id}
              className={`flex items-center gap-2.5 ${a.hidden ? "opacity-40" : ""}`}
            >
              <StatusDot status={a.status} />
              <span className="w-28 shrink-0 truncate text-sm font-medium text-ink">
                {a.name}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink-dim">
                {a.model}
              </span>
              <span className="hidden shrink-0 font-mono text-[10px] uppercase tracking-wider text-ink-faint sm:inline">
                {a.provider}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function FleetPage() {
  const [agents, setAgents] = useState<Agent[] | null>(null); // null = first load
  const [usage, setUsage] = useState<UsageEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());

  const [form, setForm] = useState(EMPTY_FORM);
  const [recruiting, setRecruiting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Live snapshot so optimistic updates can revert cleanly.
  const agentsRef = useRef<Agent[] | null>(null);
  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/agents", { cache: "no-store" });
      if (!res.ok) throw new Error(`agents ${res.status}`);
      const json = (await res.json()) as FleetPayload;
      setAgents(json.agents);
      setUsage(json.usage);
    } catch {
      setError("Could not reach the fleet — the registry failed to load.");
    }
  }, []);

  useEffect(() => {
    // Microtask defer keeps the effect body free of synchronous setState.
    void Promise.resolve().then(load);
  }, [load]);

  const setBusy = useCallback((id: string, on: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  /** Optimistically apply a patch, PATCH the API, revert on failure. */
  const patchAgent = useCallback(
    async (id: string, patch: Partial<Agent>) => {
      const snapshot = agentsRef.current;
      if (!snapshot) return;
      setError(null);
      setBusy(id, true);
      setAgents(snapshot.map((a) => (a.id === id ? { ...a, ...patch } : a)));
      try {
        const res = await fetch(`/api/agents/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!res.ok) throw new Error(`patch ${res.status}`);
        const json = (await res.json()) as { agent: Agent };
        setAgents((prev) => prev?.map((a) => (a.id === id ? json.agent : a)) ?? prev);
      } catch {
        setAgents(snapshot);
        setError("Update failed — the fleet was restored to its last known state.");
      } finally {
        setBusy(id, false);
      }
    },
    [setBusy]
  );

  const deleteAgent = useCallback(async (id: string) => {
    const snapshot = agentsRef.current;
    if (!snapshot) return;
    setError(null);
    setBusy(id, true);
    setAgents(snapshot.filter((a) => a.id !== id));
    try {
      const res = await fetch(`/api/agents/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`delete ${res.status}`);
    } catch {
      setAgents(snapshot);
      setError("Decommission failed — the agent was restored.");
    } finally {
      setBusy(id, false);
    }
  }, [setBusy]);

  async function recruit(e: FormEvent) {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setFormError("Every agent needs a callsign — name is required.");
      return;
    }
    setRecruiting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, name }),
      });
      const json = (await res.json().catch(() => null)) as
        | { agent?: Agent; error?: string }
        | null;
      if (!res.ok) {
        setFormError(
          json && typeof json.error === "string"
            ? json.error
            : "Recruitment failed — try again."
        );
        return;
      }
      setForm(EMPTY_FORM);
      await load();
    } catch {
      setFormError("Recruitment failed — check the connection and try again.");
    } finally {
      setRecruiting(false);
    }
  }

  const agentById = useMemo(
    () => new Map((agents ?? []).map((a) => [a.id, a] as const)),
    [agents]
  );

  const loading = agents === null && !error;
  const loadFailed = agents === null && !!error;
  const frontier = (agents ?? []).filter((a) => a.tier === "frontier");
  const free = (agents ?? []).filter((a) => a.tier === "free");
  const onlineCount = (agents ?? []).filter((a) => a.status === "online").length;
  const totalTokens = (agents ?? []).reduce((sum, a) => sum + a.tokensUsed, 0);

  return (
    <div>
      <PageHeader
        kicker="INTELLIGENCE"
        title="Agent Fleet"
        sub="Swap models in, swap models out — the system is what lasts."
        right={
          agents ? (
            <div className="flex items-end gap-6">
              <Stat label="agents" value={agents.length} />
              <Stat label="online" value={onlineCount} accent />
              <Stat label="tokens burned" value={fmtTokens(totalTokens)} />
            </div>
          ) : undefined
        }
      />

      {error && agents !== null ? (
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
        <FleetSkeleton />
      ) : loadFailed ? (
        <div className="panel">
          <EmptyState
            icon="✕"
            title="Fleet registry offline"
            hint={error ?? "The agent registry could not be loaded."}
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
      ) : (
        <div className="space-y-5">
          {/* ── Model layer ─────────────────────────────────────────── */}
          <Panel>
            <PanelHeader
              title="Model layer"
              sub="Providers are plumbing — the workflow is the asset."
            />
            <div className="grid divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
              <ModelGroup
                label="Frontier"
                labelClass="text-amber"
                ethos="premium reasoning"
                agents={frontier}
              />
              <ModelGroup
                label="Free"
                labelClass="text-accent"
                ethos="zero-token workhorses"
                agents={free}
              />
            </div>
          </Panel>

          {/* ── Fleet grid ──────────────────────────────────────────── */}
          <section aria-label="Fleet">
            <div className="mb-3 flex items-center gap-2">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.25em] text-ink-dim">
                Fleet
              </h2>
              <Badge>{(agents ?? []).length} registered</Badge>
            </div>

            {agents && agents.length === 0 ? (
              <div className="panel">
                <EmptyState
                  icon="◌"
                  title="No agents in the fleet"
                  hint="Recruit your first agent below — it will report for duty offline."
                />
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {(agents ?? []).map((a) => {
                  const busy = busyIds.has(a.id);
                  return (
                    <article
                      key={a.id}
                      className={`panel panel-hover flex flex-col p-4 transition-opacity ${
                        a.hidden ? "opacity-40" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: a.color }}
                            aria-hidden
                          />
                          <h3 className="truncate text-sm font-semibold text-ink">
                            {a.name}
                          </h3>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {a.hidden ? <Badge tone="amber">hidden</Badge> : null}
                          <Badge tone={a.tier === "frontier" ? "violet" : "dim"}>
                            {a.tier}
                          </Badge>
                        </div>
                      </div>

                      <p className="mt-1 truncate text-xs text-ink-dim">{a.role}</p>

                      <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-xs">
                        <div className="flex items-center justify-between gap-3">
                          <dt className="shrink-0 font-mono text-[10px] uppercase tracking-[0.18em] text-ink-faint">
                            provider
                          </dt>
                          <dd className="min-w-0 truncate text-ink-dim">
                            {a.provider} · v{a.version}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <dt className="shrink-0 font-mono text-[10px] uppercase tracking-[0.18em] text-ink-faint">
                            endpoint
                          </dt>
                          <dd
                            className="min-w-0 truncate font-mono text-[11px] text-ink-dim"
                            title={a.endpoint}
                          >
                            {a.endpoint}
                          </dd>
                        </div>
                      </dl>

                      <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">
                          <span className="text-ink">{fmtTokens(a.tokensUsed)}</span>{" "}
                          tokens
                        </span>
                        <span className="font-mono text-[10px] text-ink-faint">
                          {timeAgo(a.lastActive)}
                        </span>
                      </div>

                      <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
                        <select
                          value={a.status}
                          onChange={(e) =>
                            void patchAgent(a.id, {
                              status: e.target.value as AgentStatus,
                            })
                          }
                          disabled={busy}
                          aria-label={`${a.name} status`}
                          className="min-w-0 flex-1 rounded-md border border-line bg-inset px-2 py-1.5 font-mono text-xs text-ink focus:border-accent/50 focus:outline-none disabled:opacity-40"
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => void patchAgent(a.id, { hidden: !a.hidden })}
                        >
                          {a.hidden ? "Show" : "Hide"}
                        </Button>
                        {!CORE_IDS.has(a.id) ? (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busy}
                            onClick={() => void deleteAgent(a.id)}
                          >
                            Delete
                          </Button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* ── Usage + Recruit ─────────────────────────────────────── */}
          <div className="grid items-start gap-4 lg:grid-cols-3">
            <Panel className="lg:col-span-2">
              <PanelHeader
                title="Recent usage"
                sub="Last 15 spend events across the fleet"
              />
              {usage.length === 0 ? (
                <EmptyState
                  icon="◍"
                  title="No token spend yet"
                  hint="Usage events land here as agents burn tokens on chats, ideas and content."
                />
              ) : (
                <ul className="divide-y divide-line">
                  {usage.slice(0, 15).map((u) => {
                    const agent = agentById.get(u.agentId);
                    return (
                      <li key={u.id} className="flex items-center gap-3 px-4 py-2.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: agent?.color ?? "#5b6878" }}
                          aria-hidden
                        />
                        <span className="w-28 shrink-0 truncate text-sm font-medium text-ink">
                          {agent?.name ?? u.agentId}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-xs text-ink-dim">
                          {u.label}
                        </span>
                        <span className="shrink-0 font-mono text-[11px]">
                          <span className="text-sky">{fmtTokens(u.inputTokens)} in</span>
                          <span className="text-ink-faint"> · </span>
                          <span className="text-accent">
                            {fmtTokens(u.outputTokens)} out
                          </span>
                        </span>
                        <span className="w-16 shrink-0 text-right font-mono text-[10px] text-ink-faint">
                          {timeAgo(u.at)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <Panel>
              <PanelHeader
                title="Recruit agent"
                sub="New recruits report for duty offline"
              />
              <form onSubmit={recruit} className="space-y-3 p-4" noValidate>
                <Field label="name">
                  <TextInput
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Hermes Scout"
                    disabled={recruiting}
                  />
                </Field>
                <Field label="role">
                  <TextInput
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value })}
                    placeholder="e.g. Data scraping"
                    disabled={recruiting}
                  />
                </Field>
                <Field label="provider">
                  <TextInput
                    value={form.provider}
                    onChange={(e) => setForm({ ...form, provider: e.target.value })}
                    placeholder="e.g. Anthropic"
                    disabled={recruiting}
                  />
                </Field>
                <Field label="model">
                  <TextInput
                    value={form.model}
                    onChange={(e) => setForm({ ...form, model: e.target.value })}
                    placeholder="e.g. claude-haiku-4-5"
                    disabled={recruiting}
                  />
                </Field>
                <Field label="endpoint">
                  <TextInput
                    value={form.endpoint}
                    onChange={(e) => setForm({ ...form, endpoint: e.target.value })}
                    placeholder="e.g. api.anthropic.com/v1/messages"
                    disabled={recruiting}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="tier">
                    <select
                      value={form.tier}
                      onChange={(e) =>
                        setForm({ ...form, tier: e.target.value as AgentTier })
                      }
                      disabled={recruiting}
                      className="w-full rounded-lg border border-line bg-inset px-3 py-2 font-mono text-sm text-ink focus:border-accent/50 focus:outline-none disabled:opacity-40"
                    >
                      <option value="free">free</option>
                      <option value="frontier">frontier</option>
                    </select>
                  </Field>
                  <Field label="color">
                    <input
                      type="color"
                      value={form.color}
                      onChange={(e) => setForm({ ...form, color: e.target.value })}
                      disabled={recruiting}
                      aria-label="Agent accent color"
                      className="h-[38px] w-full cursor-pointer rounded-lg border border-line bg-inset p-1 disabled:opacity-40"
                    />
                  </Field>
                </div>
                {formError ? <p className="text-xs text-rose">{formError}</p> : null}
                <Button
                  variant="primary"
                  type="submit"
                  disabled={recruiting || !form.name.trim()}
                  className="w-full justify-center"
                >
                  {recruiting ? "Recruiting…" : "Recruit agent"}
                </Button>
              </form>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
