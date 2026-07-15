"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Settings, TokenDietMode } from "@/lib/types";
import {
  Badge,
  Button,
  EmptyState,
  PageHeader,
  Panel,
  PanelHeader,
  TextInput,
} from "@/components/ui";

/* ── Static option data (mirrors server constants; server remains source of truth) ── */

interface ModelInfo {
  id: string;
  label: string;
  tier: string;
}

const FALLBACK_MODELS: ModelInfo[] = [
  { id: "claude-opus-4-8", label: "Claude Opus 4.8", tier: "frontier" },
  { id: "claude-sonnet-5", label: "Claude Sonnet 5", tier: "frontier" },
  { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", tier: "fast" },
];

const DIETS: { id: TokenDietMode; label: string; blurb: string }[] = [
  { id: "off", label: "Off", blurb: "Full-fat responses. No trimming applied." },
  { id: "rtk", label: "RTK", blurb: "Cuts the fluff. No preamble, no recap, no filler." },
  { id: "caveman", label: "Caveman", blurb: "Short words. Small sentences. Few tokens." },
  { id: "ponytail", label: "Ponytail", blurb: "Lazy senior dev. Minimal diffs, zero ceremony." },
];

type SaveKey = "model" | "diet" | "voice" | "operator";

/* ── Small local pieces ─────────────────────────────────────────────────── */

function SavedTick() {
  return (
    <span className="font-mono text-[11px] uppercase tracking-wider text-accent">
      Saved ✓
    </span>
  );
}

function Switch({
  on,
  onToggle,
  disabled,
  label,
}: {
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        on ? "border-accent/60 bg-accent/20" : "border-line bg-inset"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
          on ? "translate-x-6 bg-accent" : "translate-x-1 bg-ink-faint"
        }`}
      />
    </button>
  );
}

function RadioDot({ selected }: { selected: boolean }) {
  return (
    <span
      className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
        selected ? "border-accent" : "border-line-bright"
      }`}
    >
      {selected ? <span className="h-1.5 w-1.5 rounded-full bg-accent" /> : null}
    </span>
  );
}

/* ── Page ───────────────────────────────────────────────────────────────── */

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [hasKey, setHasKey] = useState(false);
  const [models, setModels] = useState<ModelInfo[]>(FALLBACK_MODELS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [patchError, setPatchError] = useState<string | null>(null);
  const [saving, setSaving] = useState<SaveKey | null>(null);
  const [saved, setSaved] = useState<SaveKey | null>(null);

  const [nameDraft, setNameDraft] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speechSupported, setSpeechSupported] = useState(true);

  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        settings: Settings;
        hasKey: boolean;
        models?: ModelInfo[];
      };
      setSettings(data.settings);
      setHasKey(Boolean(data.hasKey));
      if (Array.isArray(data.models) && data.models.length > 0) setModels(data.models);
      setNameDraft(data.settings.operatorName ?? "");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Microtask defer keeps the effect body free of synchronous setState.
    void Promise.resolve().then(load);
  }, [load]);

  // Populate speech-synthesis voices (client only; voices load async in
  // Chrome). Deferred a tick so the effect body has no synchronous setState.
  useEffect(() => {
    let sync: (() => void) | null = null;
    const timer = setTimeout(() => {
      if (!("speechSynthesis" in window)) {
        setSpeechSupported(false);
        return;
      }
      sync = () => setVoices(window.speechSynthesis.getVoices());
      sync();
      window.speechSynthesis.addEventListener("voiceschanged", sync);
    }, 0);
    return () => {
      clearTimeout(timer);
      if (sync) window.speechSynthesis.removeEventListener("voiceschanged", sync);
    };
  }, []);

  useEffect(
    () => () => {
      if (savedTimer.current) clearTimeout(savedTimer.current);
    },
    []
  );

  const flashSaved = (key: SaveKey) => {
    setSaved(key);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(null), 2200);
  };

  const patch = useCallback(
    async (partial: Partial<Settings>, key: SaveKey) => {
      if (!settings) return;
      const prev = settings;
      setSettings({ ...settings, ...partial }); // optimistic
      setSaving(key);
      setPatchError(null);
      try {
        const res = await fetch("/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(partial),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(
            (data && typeof data.error === "string" && data.error) || `HTTP ${res.status}`
          );
        }
        if (data?.settings) setSettings(data.settings as Settings);
        flashSaved(key);
      } catch (e) {
        setSettings(prev); // roll back
        setPatchError(e instanceof Error ? e.message : "Save failed");
      } finally {
        setSaving(null);
      }
    },
    [settings]
  );

  const testVoice = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !settings) return;
    const u = new SpeechSynthesisUtterance(
      `Apollo online. Voice check complete, ${settings.operatorName || "Operator"}.`
    );
    const v = voices.find((x) => x.name === settings.voice);
    if (v) u.voice = v;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  };

  /* ── Render states ── */

  const header = (
    <PageHeader
      kicker="SYSTEM"
      title="Settings"
      sub="Tune the OS: diet, model, voice, identity."
    />
  );

  if (loading) {
    return (
      <div>
        {header}
        <div className="grid gap-5">
          {[0, 1, 2].map((i) => (
            <Panel key={i} className="animate-pulse">
              <div className="px-4 py-3">
                <div className="h-3 w-32 rounded bg-inset" />
              </div>
              <div className="space-y-3 border-t border-line px-4 py-4">
                <div className="h-9 w-full rounded-lg bg-inset" />
                <div className="h-9 w-2/3 rounded-lg bg-inset" />
              </div>
            </Panel>
          ))}
        </div>
      </div>
    );
  }

  if (loadError || !settings) {
    return (
      <div>
        {header}
        <Panel>
          <EmptyState
            icon="⚠"
            title="Couldn't load settings"
            hint={loadError ?? "The settings API returned an unexpected response."}
          />
          <div className="flex justify-center pb-6">
            <Button variant="primary" onClick={load}>
              Retry
            </Button>
          </div>
        </Panel>
      </div>
    );
  }

  const selectedVoiceMissing =
    settings.voice !== "" && !voices.some((v) => v.name === settings.voice);

  return (
    <div>
      {header}

      {patchError ? (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-rose/40 bg-rose/10 px-4 py-2.5 text-sm text-rose">
          <span>Save failed: {patchError}</span>
          <button
            className="font-mono text-xs uppercase tracking-wider hover:underline"
            onClick={() => setPatchError(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="grid gap-5">
        {/* ── Claude uplink ─────────────────────────────────────────────── */}
        <Panel>
          <PanelHeader
            title="Claude uplink"
            sub="Live generation status and default model."
            right={
              saved === "model" ? (
                <SavedTick />
              ) : hasKey ? (
                <Badge tone="accent">LIVE</Badge>
              ) : (
                <Badge tone="amber">OFFLINE</Badge>
              )
            }
          />
          <div className="grid divide-y divide-line md:grid-cols-[1fr_1.3fr] md:divide-x md:divide-y-0">
            <div className="px-4 py-4">
              {hasKey ? (
                <>
                  <p className="text-sm text-ink">
                    <span className="text-accent">ANTHROPIC_API_KEY detected</span> — live
                    generation on.
                  </p>
                  <p className="mt-2 text-xs text-ink-dim">
                    Every generative surface in the OS talks to the Anthropic API using the
                    default model selected here.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm text-ink">
                    No API key detected — the OS runs in{" "}
                    <span className="text-amber">offline mode</span> with canned fallbacks.
                  </p>
                  <p className="mt-2 text-xs text-ink-dim">To go live, restart with:</p>
                  <code className="mt-2 block overflow-x-auto rounded-lg border border-line bg-inset px-3 py-2 font-mono text-xs text-ink-dim">
                    ANTHROPIC_API_KEY=sk-... npm run dev
                  </code>
                </>
              )}
            </div>
            <div className="px-4 py-4">
              <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                Default model
              </p>
              <div className="space-y-2" role="radiogroup" aria-label="Default model">
                {models.map((m) => {
                  const selected = settings.model === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={saving === "model"}
                      onClick={() => {
                        if (!selected) patch({ model: m.id }, "model");
                      }}
                      className={`flex w-full flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed ${
                        selected
                          ? "border-accent/50 bg-accent/5"
                          : "border-line hover:border-line-bright"
                      }`}
                    >
                      <RadioDot selected={selected} />
                      <span className="font-mono text-xs text-ink">{m.id}</span>
                      <span className="text-sm text-ink-dim">{m.label}</span>
                      <span className="ml-auto">
                        <Badge tone={m.tier === "frontier" ? "accent" : "sky"}>{m.tier}</Badge>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Panel>

        {/* ── Token diet ────────────────────────────────────────────────── */}
        <Panel>
          <PanelHeader
            title="Token diet"
            sub="Prompt-level minimizers that trim every response."
            right={saved === "diet" ? <SavedTick /> : undefined}
          />
          <div className="px-4 py-4">
            <div
              className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
              role="radiogroup"
              aria-label="Token diet"
            >
              {DIETS.map((d) => {
                const selected = settings.tokenDiet === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={saving === "diet"}
                    onClick={() => {
                      if (!selected) patch({ tokenDiet: d.id }, "diet");
                    }}
                    className={`flex flex-col gap-1.5 rounded-lg border px-3.5 py-3 text-left transition-colors disabled:cursor-not-allowed ${
                      selected
                        ? "border-accent/50 bg-accent/5"
                        : "border-line hover:border-line-bright"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono text-[11px] font-semibold uppercase tracking-[0.18em] ${
                          selected ? "text-accent" : "text-ink"
                        }`}
                      >
                        {d.label}
                      </span>
                      <RadioDot selected={selected} />
                    </span>
                    <span className="text-xs leading-relaxed text-ink-dim">{d.blurb}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
              Applied to every live generation across the OS.
            </p>
          </div>
        </Panel>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* ── Voice ───────────────────────────────────────────────────── */}
          <Panel>
            <PanelHeader
              title="Voice"
              sub="Speech synthesis for Apollo replies."
              right={saved === "voice" ? <SavedTick /> : undefined}
            />
            <div className="space-y-4 px-4 py-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm text-ink">Apollo speaks replies aloud</p>
                  <p className="mt-0.5 text-xs text-ink-dim">
                    Auto-plays each assistant reply through your speakers.
                  </p>
                </div>
                <Switch
                  on={settings.autoSpeak}
                  disabled={saving === "voice"}
                  label="Apollo speaks replies aloud"
                  onToggle={() => patch({ autoSpeak: !settings.autoSpeak }, "voice")}
                />
              </div>

              <div>
                <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                  Voice
                </p>
                {speechSupported ? (
                  <div className="flex items-center gap-2">
                    <select
                      value={settings.voice}
                      disabled={saving === "voice"}
                      onChange={(e) => patch({ voice: e.target.value }, "voice")}
                      className="w-full rounded-lg border border-line bg-inset px-3 py-2 text-sm text-ink focus:border-accent/50 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Speech voice"
                    >
                      <option value="">System default</option>
                      {voices.map((v) => (
                        <option key={`${v.name}__${v.lang}`} value={v.name}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                      {selectedVoiceMissing ? (
                        <option value={settings.voice}>{settings.voice} (unavailable)</option>
                      ) : null}
                    </select>
                    <Button size="sm" onClick={testVoice} title="Play a short voice check">
                      Test
                    </Button>
                  </div>
                ) : (
                  <p className="rounded-lg border border-line bg-inset px-3 py-2 text-xs text-ink-dim">
                    Speech synthesis is not available in this browser. Voice settings are
                    stored but won&apos;t play here.
                  </p>
                )}
                {speechSupported && voices.length === 0 ? (
                  <p className="mt-2 text-xs text-ink-faint">
                    Waiting for the browser to report available voices…
                  </p>
                ) : null}
              </div>
            </div>
          </Panel>

          {/* ── Operator ────────────────────────────────────────────────── */}
          <Panel>
            <PanelHeader
              title="Operator"
              sub="How your agents address you."
              right={saved === "operator" ? <SavedTick /> : undefined}
            />
            <div className="px-4 py-4">
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = nameDraft.trim();
                  if (trimmed && trimmed !== settings.operatorName) {
                    patch({ operatorName: trimmed }, "operator");
                  }
                }}
              >
                <TextInput
                  value={nameDraft}
                  maxLength={60}
                  placeholder="Operator"
                  aria-label="Operator name"
                  onChange={(e) => setNameDraft(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="primary"
                  disabled={
                    saving === "operator" ||
                    nameDraft.trim().length === 0 ||
                    nameDraft.trim() === settings.operatorName
                  }
                >
                  {saving === "operator" ? "Saving…" : "Save"}
                </Button>
              </form>
              <p className="mt-3 text-xs text-ink-dim">
                Agents currently address you as{" "}
                <span className="font-mono text-ink">{settings.operatorName || "Operator"}</span>.
              </p>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
