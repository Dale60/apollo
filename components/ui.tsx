/* Shared UI primitives for Agent OS. Keep every module visually consistent:
   use these instead of restyling raw elements. */

import type { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes } from "react";

export function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`panel ${className}`}>{children}</div>;
}

export function PanelHeader({
  title,
  sub,
  right,
}: {
  title: string;
  sub?: string;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
      <div>
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-ink">
          {title}
        </h2>
        {sub ? <p className="mt-0.5 text-xs text-ink-dim">{sub}</p> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  );
}

export function PageHeader({
  kicker,
  title,
  sub,
  right,
}: {
  kicker: string;
  title: string;
  sub?: string;
  right?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.3em] text-accent">
          {kicker}
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{title}</h1>
        {sub ? <p className="mt-1 max-w-2xl text-sm text-ink-dim">{sub}</p> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </header>
  );
}

const STATUS_COLORS: Record<string, string> = {
  online: "#4fe3c1",
  idle: "#f0b45b",
  busy: "#62b6f0",
  offline: "#5b6878",
  error: "#f06a6a",
};

export function StatusDot({
  status,
  pulse = true,
}: {
  status: string;
  pulse?: boolean;
}) {
  const color = STATUS_COLORS[status] ?? "#5b6878";
  return (
    <span
      className={`inline-block h-2 w-2 rounded-full ${pulse && status !== "offline" ? "status-dot" : ""}`}
      style={{ backgroundColor: color, color }}
      title={status}
    />
  );
}

export function Badge({
  children,
  tone = "dim",
}: {
  children: ReactNode;
  tone?: "dim" | "accent" | "amber" | "rose" | "violet" | "sky";
}) {
  const tones: Record<string, string> = {
    dim: "border-line text-ink-dim",
    accent: "border-accent/40 text-accent",
    amber: "border-amber/40 text-amber",
    rose: "border-rose/40 text-rose",
    violet: "border-violet/40 text-violet",
    sky: "border-sky/40 text-sky",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "danger";
  size?: "sm" | "md";
};

export function Button({
  variant = "ghost",
  size = "md",
  className = "",
  ...props
}: BtnProps) {
  const variants: Record<string, string> = {
    primary:
      "bg-accent/15 border-accent/50 text-accent hover:bg-accent/25 disabled:opacity-40",
    ghost:
      "bg-transparent border-line text-ink-dim hover:border-line-bright hover:text-ink disabled:opacity-40",
    danger: "bg-rose/10 border-rose/40 text-rose hover:bg-rose/20 disabled:opacity-40",
  };
  const sizes: Record<string, string> = {
    sm: "px-2.5 py-1 text-xs",
    md: "px-3.5 py-1.5 text-sm",
  };
  return (
    <button
      className={`inline-flex items-center gap-1.5 rounded-lg border font-medium transition-colors disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    />
  );
}

export function TextInput({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full rounded-lg border border-line bg-inset px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-accent/50 focus:outline-none ${className}`}
      {...props}
    />
  );
}

export function EmptyState({
  icon = "◌",
  title,
  hint,
}: {
  icon?: string;
  title: string;
  hint?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 px-6 py-10 text-center">
      <span className="text-2xl text-ink-faint">{icon}</span>
      <p className="text-sm font-medium text-ink-dim">{title}</p>
      {hint ? <p className="max-w-sm text-xs text-ink-faint">{hint}</p> : null}
    </div>
  );
}

export function Spinner({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`animate-spin ${className}`} fill="none" aria-hidden>
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path
        d="M14.5 8a6.5 6.5 0 0 0-6.5-6.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Stat({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  accent?: boolean;
}) {
  return (
    <div>
      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-faint">
        {label}
      </p>
      <p
        className={`mt-1 font-mono text-xl font-semibold ${accent ? "text-accent" : "text-ink"}`}
      >
        {value}
      </p>
    </div>
  );
}

/** Minimal, dependency-free markdown rendering (headings, lists, bold,
    italics, code, links). Enough for generated content previews. */
export function renderMarkdown(md: string): string {
  // Quotes must be escaped too: a `"` inside a link URL would otherwise
  // break out of the href attribute and inject arbitrary attributes.
  const escape = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const inline = (s: string) =>
    s
      .replace(/`([^`]+)`/g, (_m, c) => `<code>${c}</code>`)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/g, (_m, t, alias) => `<em>${alias || t}</em>`)
      .replace(
        /\[([^\]]+)\]\((https?:[^)\s]+)\)/g,
        '<a href="$2" target="_blank" rel="noreferrer">$1</a>'
      );

  const lines = escape(md).split(/\r?\n/);
  const out: string[] = [];
  let inCode = false;
  let listMode: "ul" | "ol" | null = null;

  const closeList = () => {
    if (listMode) {
      out.push(`</${listMode}>`);
      listMode = null;
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      closeList();
      out.push(inCode ? "</code></pre>" : "<pre><code>");
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      out.push(line);
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)/);
    if (h) {
      closeList();
      const level = h[1].length;
      out.push(`<h${level}>${inline(h[2])}</h${level}>`);
      continue;
    }
    const ul = line.match(/^\s*[-*]\s+(.*)/);
    if (ul) {
      if (listMode !== "ul") {
        closeList();
        out.push("<ul>");
        listMode = "ul";
      }
      out.push(`<li>${inline(ul[1])}</li>`);
      continue;
    }
    const ol = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (ol) {
      if (listMode !== "ol") {
        closeList();
        out.push("<ol>");
        listMode = "ol";
      }
      out.push(`<li>${inline(ol[1])}</li>`);
      continue;
    }
    const bq = line.match(/^>\s?(.*)/);
    if (bq) {
      closeList();
      out.push(`<blockquote>${inline(bq[1])}</blockquote>`);
      continue;
    }
    closeList();
    if (line.trim() === "") continue;
    out.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  if (inCode) out.push("</code></pre>");
  return out.join("\n");
}

export function fmtTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "k";
  return String(n);
}

export function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
