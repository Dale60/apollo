"use client";

/* Hermes Apollo — voice + text chat console.
   Left rail: session history. Center: streaming message thread. Bottom:
   composer with Web Speech input and speech-synthesis output. */

import { memo, useEffect, useRef, useState } from "react";
import {
  PageHeader,
  Panel,
  PanelHeader,
  Badge,
  Button,
  EmptyState,
  StatusDot,
  renderMarkdown,
  timeAgo,
  fmtTokens,
} from "@/components/ui";
import type { Agent, ChatMessage, Settings } from "@/lib/types";

/** Shape returned by GET /api/sessions — summaries, no message bodies. */
interface SessionSummary {
  id: string;
  title: string;
  agentId: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

const MODEL_OPTIONS = [
  { id: "claude-opus-4-8", label: "Claude Opus 4.8" },
  { id: "claude-sonnet-5", label: "Claude Sonnet 5" },
  { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
];

const DIET_LABELS: Record<string, string> = {
  rtk: "RTK",
  caveman: "Caveman",
  ponytail: "Ponytail",
};

type StreamEvent =
  | { type: "meta"; sessionId: string; offline?: boolean }
  | { type: "delta"; text: string }
  | { type: "done"; usage: { inputTokens: number; outputTokens: number }; offline: boolean }
  | { type: "error"; message: string };

const SELECT_CLS =
  "rounded-lg border border-line bg-inset px-2 py-1.5 font-mono text-xs text-ink focus:border-accent/50 focus:outline-none disabled:opacity-40";

function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " code block ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/g, "$1");
}

/* Memoized so streaming deltas (which re-render the thread on every chunk)
   don't re-run the markdown parser over every prior assistant message. */
const AssistantBubble = memo(function AssistantBubble({
  content,
  at,
  color,
}: {
  content: string;
  at: string;
  color: string;
}) {
  return (
    <div className="flex justify-start">
      <div
        title={timeAgo(at)}
        className="max-w-[85%] rounded-xl rounded-bl-sm border border-line bg-raised px-4 py-2.5"
        style={{ borderLeft: `3px solid ${color}` }}
      >
        <div
          className="prose-os text-sm"
          dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }}
        />
      </div>
    </div>
  );
});

export default function ApolloPage() {
  // Data
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [hasKey, setHasKey] = useState<boolean | null>(null);

  // Thread
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [agentId, setAgentId] = useState("apollo");
  const [model, setModel] = useState(MODEL_OPTIONS[0].id);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastUsage, setLastUsage] = useState<{
    inputTokens: number;
    outputTokens: number;
    offline: boolean;
  } | null>(null);

  // Voice
  const [listening, setListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(true);
  const [speakOn, setSpeakOn] = useState(false);

  // UX
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "err" } | null>(null);
  const [logging, setLogging] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const recogRef = useRef<{ stop: () => void } | null>(null);
  const selectedRef = useRef<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visibleAgents = agents.filter((a) => !a.hidden);
  const activeAgent = agents.find((a) => a.id === agentId);
  const agentColor = activeAgent?.color ?? "#f0b45b";
  const dietMode = settings?.tokenDiet ?? "off";

  /* ── bootstrap ─────────────────────────────────────────────────────── */

  useEffect(() => {
    let cancelled = false;

    // Deferred so the effect body itself stays free of synchronous setState.
    const voiceProbe = setTimeout(() => {
      const w = window as unknown as Record<string, unknown>;
      if (!cancelled) {
        setVoiceSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
      }
    }, 0);

    (async () => {
      try {
        const res = await fetch("/api/sessions");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!cancelled) setSessions(data.sessions ?? []);
      } catch {
        if (!cancelled) setSessionsError("Could not load session history");
      } finally {
        if (!cancelled) setSessionsLoading(false);
      }
    })();

    (async () => {
      try {
        const res = await fetch("/api/agents");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!cancelled) setAgents(data.agents ?? []);
      } catch {
        // agent picker falls back to the default Apollo entry
      }
    })();

    (async () => {
      try {
        const res = await fetch("/api/settings");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        setSettings(data.settings ?? null);
        setHasKey(Boolean(data.hasKey));
        if (data.settings?.autoSpeak) setSpeakOn(true);
        if (
          data.settings?.model &&
          MODEL_OPTIONS.some((m) => m.id === data.settings.model)
        ) {
          setModel(data.settings.model);
        }
      } catch {
        // badge stays hidden until the chat stream reports live/offline
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(voiceProbe);
      abortRef.current?.abort();
      recogRef.current?.stop();
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Keep the thread pinned to the newest content.
  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, streamText]);

  /* ── helpers ───────────────────────────────────────────────────────── */

  function showToast(text: string, tone: "ok" | "err" = "ok") {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, tone });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }

  async function refreshSessions() {
    try {
      const res = await fetch("/api/sessions");
      if (!res.ok) return;
      const data = await res.json();
      setSessions(data.sessions ?? []);
    } catch {
      // non-fatal; rail just stays slightly stale
    }
  }

  function speak(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const utterance = new SpeechSynthesisUtterance(stripMarkdown(text));
    const wanted = settings?.voice;
    if (wanted) {
      const voice = window.speechSynthesis.getVoices().find((v) => v.name === wanted);
      if (voice) utterance.voice = voice;
    }
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  /* ── sessions rail ─────────────────────────────────────────────────── */

  function newSession() {
    if (streaming) return;
    setActiveId(null);
    setMessages([]);
    setChatError(null);
    setLastUsage(null);
  }

  async function selectSession(s: SessionSummary) {
    if (streaming || s.id === activeId) return;
    selectedRef.current = s.id;
    setActiveId(s.id);
    setMessages([]);
    setChatError(null);
    setLastUsage(null);
    if (s.agentId) setAgentId(s.agentId);
    try {
      const res = await fetch(`/api/sessions/${s.id}`);
      if (!res.ok) return;
      const data = await res.json();
      // A slower response for a session the user has already navigated away
      // from must not clobber the currently open transcript.
      if (selectedRef.current === s.id && data.session) {
        setMessages(data.session.messages ?? []);
      }
    } catch {
      if (selectedRef.current === s.id) {
        setChatError("Could not load this session's transcript.");
      }
    }
  }

  async function deleteSession(id: string) {
    if (streaming && id === activeId) {
      showToast("Stop the stream before deleting this session", "err");
      return;
    }
    try {
      const res = await fetch(`/api/sessions/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (id === activeId) {
        setActiveId(null);
        setMessages([]);
        setLastUsage(null);
      }
    } catch {
      showToast("Failed to delete session", "err");
    }
  }

  async function logToMemory() {
    if (!activeId || logging) return;
    setLogging(true);
    try {
      const res = await fetch(`/api/sessions/${activeId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "log-to-memory" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      showToast("Transcript saved to memory vault");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to log to memory", "err");
    } finally {
      setLogging(false);
    }
  }

  /* ── voice input ───────────────────────────────────────────────────── */

  function toggleMic() {
    if (listening) {
      recogRef.current?.stop();
      return;
    }
    const w = window as unknown as Record<string, unknown>;
    const SR = (w.SpeechRecognition || w.webkitSpeechRecognition) as
      | (new () => {
          continuous: boolean;
          interimResults: boolean;
          onresult: ((e: unknown) => void) | null;
          onend: (() => void) | null;
          onerror: (() => void) | null;
          start: () => void;
          stop: () => void;
        })
      | undefined;
    if (!SR) {
      setVoiceSupported(false);
      return;
    }
    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (e: unknown) => {
      const ev = e as { results: ArrayLike<ArrayLike<{ transcript: string }>> };
      let transcript = "";
      for (let i = 0; i < ev.results.length; i++) {
        transcript += ev.results[i][0].transcript;
      }
      setInput(transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recogRef.current = rec;
    setListening(true);
    rec.start();
  }

  /* ── chat streaming ────────────────────────────────────────────────── */

  async function send() {
    const text = input.trim();
    if (!text || streaming) return;

    setInput("");
    setChatError(null);
    setLastUsage(null);
    setMessages((prev) => [
      ...prev,
      { role: "user", content: text, at: new Date().toISOString() },
    ]);
    setStreaming(true);
    setStreamText("");

    const controller = new AbortController();
    abortRef.current = controller;

    let full = "";
    let sawDone = false;
    let doneUsage: { inputTokens: number; outputTokens: number } | null = null;
    let doneOffline = false;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: activeId ?? undefined,
          agentId,
          model,
          message: text,
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(`Chat request failed (${res.status})`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      reading: while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";
        for (const frame of frames) {
          const line = frame.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          let evt: StreamEvent;
          try {
            evt = JSON.parse(line.slice(6)) as StreamEvent;
          } catch {
            continue;
          }
          if (evt.type === "meta") {
            setActiveId(evt.sessionId);
          } else if (evt.type === "delta") {
            full += evt.text;
            setStreamText(full);
          } else if (evt.type === "done") {
            sawDone = true;
            doneUsage = evt.usage;
            doneOffline = evt.offline;
            setHasKey(!evt.offline);
            break reading;
          } else if (evt.type === "error") {
            throw new Error(evt.message);
          }
        }
      }

      if (!sawDone && !full) throw new Error("Stream ended before a reply arrived");

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: full, at: new Date().toISOString() },
      ]);
      if (doneUsage) setLastUsage({ ...doneUsage, offline: doneOffline });
      if (speakOn && full) speak(full);
      refreshSessions();
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      if (full) {
        // Keep whatever partial reply made it through.
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: full, at: new Date().toISOString() },
        ]);
      }
      if (!aborted) {
        setChatError(err instanceof Error ? err.message : "Chat request failed");
      }
      refreshSessions();
    } finally {
      setStreaming(false);
      setStreamText("");
      abortRef.current = null;
    }
  }

  function stopStreaming() {
    abortRef.current?.abort();
  }

  /* ── render ────────────────────────────────────────────────────────── */

  const headerBadges = (
    <div className="flex items-center gap-2">
      {hasKey !== null &&
        (hasKey ? (
          <Badge tone="accent">
            <StatusDot status="online" /> live
          </Badge>
        ) : (
          <Badge tone="amber">offline mode</Badge>
        ))}
      {dietMode !== "off" && (
        <Badge tone="violet">diet · {DIET_LABELS[dietMode] ?? dietMode}</Badge>
      )}
    </div>
  );

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <PageHeader
        kicker="voice + text uplink"
        title="Hermes Apollo"
        sub="Talk to the fleet's voice agent. Sessions persist locally; transcripts can be logged straight into the memory vault."
        right={headerBadges}
      />

      <div className="flex min-h-0 flex-1 gap-4">
        {/* ── Left rail: session history ── */}
        <Panel className="flex w-64 shrink-0 flex-col overflow-hidden">
          <PanelHeader
            title="Sessions"
            right={
              <Button size="sm" onClick={newSession} disabled={streaming}>
                New session
              </Button>
            }
          />
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {sessionsLoading ? (
              <p className="px-2 py-6 text-center font-mono text-xs text-ink-faint">
                Loading sessions…
              </p>
            ) : sessionsError ? (
              <p className="px-2 py-6 text-center text-xs text-rose">{sessionsError}</p>
            ) : sessions.length === 0 ? (
              <EmptyState
                title="No sessions yet"
                hint="Send a message and a session will appear here."
              />
            ) : (
              <ul className="space-y-1">
                {sessions.map((s) => (
                  <li key={s.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => selectSession(s)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") selectSession(s);
                      }}
                      className={`group flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                        s.id === activeId
                          ? "border-accent/40 bg-accent/5"
                          : "border-transparent hover:border-line hover:bg-raised"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-ink">
                          {s.title || "Untitled session"}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-ink-faint">
                          {timeAgo(s.updatedAt)} · {s.messageCount} msg
                        </p>
                      </div>
                      <button
                        type="button"
                        title="Delete session"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteSession(s.id);
                        }}
                        className="hidden shrink-0 rounded px-1 text-sm leading-none text-ink-faint hover:text-rose group-hover:block"
                      >
                        ×
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>

        {/* ── Center: thread + composer ── */}
        <Panel className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                Agent
              </span>
              {activeAgent && <StatusDot status={activeAgent.status} />}
              <select
                value={agentId}
                onChange={(e) => setAgentId(e.target.value)}
                disabled={streaming}
                className={SELECT_CLS}
              >
                {visibleAgents.length === 0 ? (
                  <option value="apollo">Hermes Apollo</option>
                ) : (
                  visibleAgents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
                Model
              </span>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                disabled={streaming}
                className={SELECT_CLS}
              >
                {MODEL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="ml-auto flex items-center gap-2">
              {toast && (
                <span
                  className={`font-mono text-[10px] uppercase tracking-wider ${
                    toast.tone === "ok" ? "text-accent" : "text-rose"
                  }`}
                >
                  {toast.text}
                </span>
              )}
              <Button
                size="sm"
                onClick={logToMemory}
                disabled={!activeId || logging || streaming || messages.length === 0}
                title="Write this transcript into the memory vault"
              >
                {logging ? "Logging…" : "Log to memory"}
              </Button>
            </div>
          </div>

          {/* Thread */}
          <div ref={threadRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            {messages.length === 0 && !streaming ? (
              <div className="flex h-full items-center justify-center">
                <EmptyState
                  icon="◍"
                  title="Channel open"
                  hint="Start talking — Enter to send, Shift+Enter for a new line. Use the mic for voice input."
                />
              </div>
            ) : (
              <div className="space-y-3">
                {messages.map((m, i) =>
                  m.role === "user" ? (
                    <div key={i} className="flex justify-end">
                      <div
                        title={timeAgo(m.at)}
                        className="max-w-[75%] whitespace-pre-wrap rounded-xl rounded-br-sm border border-accent/30 bg-accent/10 px-4 py-2.5 text-sm text-ink"
                      >
                        {m.content}
                      </div>
                    </div>
                  ) : (
                    <AssistantBubble key={i} content={m.content} at={m.at} color={agentColor} />
                  )
                )}
                {streaming && (
                  <div className="flex justify-start">
                    <div
                      className="max-w-[85%] rounded-xl rounded-bl-sm border border-line bg-raised px-4 py-2.5"
                      style={{ borderLeft: `3px solid ${agentColor}` }}
                    >
                      <div className="typing-caret whitespace-pre-wrap text-sm leading-[1.65] text-ink">
                        {streamText}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-line px-3 py-3">
            {chatError && (
              <p className="mb-2 rounded-lg border border-rose/40 bg-rose/10 px-3 py-1.5 text-xs text-rose">
                {chatError}
              </p>
            )}
            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={toggleMic}
                disabled={!voiceSupported}
                title={
                  voiceSupported
                    ? listening
                      ? "Stop listening"
                      : "Dictate a message"
                    : "Voice not supported in this browser"
                }
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  listening
                    ? "animate-pulse border-rose/60 bg-rose/20 text-rose ring-2 ring-rose/40"
                    : "border-line text-ink-dim hover:border-line-bright hover:text-ink"
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  className="h-4 w-4"
                >
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0" />
                  <path d="M12 18v3" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setSpeakOn((v) => !v)}
                title={speakOn ? "Auto-speak replies: on" : "Auto-speak replies: off"}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                  speakOn
                    ? "border-accent/50 bg-accent/15 text-accent"
                    : "border-line text-ink-dim hover:border-line-bright hover:text-ink"
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-4 w-4"
                >
                  <path d="M11 5 6 9H3v6h3l5 4V5z" />
                  {speakOn && (
                    <>
                      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                      <path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
                    </>
                  )}
                </svg>
              </button>
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={2}
                placeholder={
                  listening ? "Listening…" : `Message ${activeAgent?.name ?? "Hermes Apollo"}…`
                }
                className="flex-1 resize-none rounded-lg border border-line bg-inset px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-accent/50 focus:outline-none"
              />
              {streaming ? (
                <Button variant="danger" onClick={stopStreaming}>
                  Stop
                </Button>
              ) : (
                <Button variant="primary" onClick={send} disabled={!input.trim()}>
                  Send
                </Button>
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between">
              <p className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">
                enter to send · shift+enter for newline
              </p>
              {lastUsage && (
                <p className="font-mono text-[10px] text-ink-faint">
                  last reply · {fmtTokens(lastUsage.inputTokens)} in /{" "}
                  {fmtTokens(lastUsage.outputTokens)} out
                  {lastUsage.offline ? " · simulated" : ""}
                </p>
              )}
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
