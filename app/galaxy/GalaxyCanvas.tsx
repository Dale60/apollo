"use client";

/* GalaxyCanvas — the Memory Vault rendered as a star map.
   Deterministic layout (no physics): the root note anchors the center and
   every other note is placed on a kind-ring at an angle hashed from its slug.
   Wiki links become faint constellation lines. */

import { useEffect, useMemo, useRef } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { MemoryNote } from "@/lib/types";

interface GalaxyCanvasProps {
  notes: MemoryNote[];
  selected: string | null;
  onSelect: (slug: string | null) => void;
}

export const KIND_COLOR: Record<MemoryNote["kind"], string> = {
  system: "#4fe3c1",
  chat: "#62b6f0",
  memory: "#9d8cff",
  lesson: "#f0b45b",
};

/* Ring radius per kind, as a fraction of the max radius. */
const RING_FRAC: Record<MemoryNote["kind"], number> = {
  system: 0.18,
  chat: 0.42,
  memory: 0.64,
  lesson: 0.86,
};

const HIT_RADIUS = 12;
const BACKDROP_SEED = 20260715;
const BACKDROP_COUNT = 80;

/** FNV-1a — stable string hash for deterministic star placement. */
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Tiny seeded PRNG for the fixed backdrop starfield. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Parsed once — the draw loop runs per star per frame and must not re-parse
// color strings.
const KIND_RGB = Object.fromEntries(
  Object.entries(KIND_COLOR).map(([k, v]) => [k, hexToRgb(v)])
) as Record<MemoryNote["kind"], [number, number, number]>;

interface StarLayout {
  slug: string;
  title: string;
  kind: MemoryNote["kind"];
  angle: number;
  /** distance from center as a fraction of the max radius (0 = center) */
  frac: number;
  /** core star radius in px (3..6) */
  r: number;
  /** twinkle phase offset */
  phase: number;
  links: string[];
}

interface BackdropStar {
  x: number; // fraction of width
  y: number; // fraction of height
  r: number;
  a: number;
  phase: number;
}

export default function GalaxyCanvas({ notes, selected, onSelect }: GalaxyCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hoverRef = useRef<string | null>(null);
  const selectedRef = useRef<string | null>(selected);
  /** slug → last drawn position (CSS px), used for hit testing. */
  const posRef = useRef<Map<string, { x: number; y: number; r: number }>>(new Map());

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  const layout = useMemo<StarLayout[]>(() => {
    if (notes.length === 0) return [];
    const centerSlug = notes.find((n) => n.slug === "agent-os")?.slug ?? notes[0].slug;
    return notes.map((n) => {
      const h = hashStr(n.slug);
      const isCenter = n.slug === centerSlug;
      const angle = ((h % 3600) / 3600) * Math.PI * 2;
      // Jitter each ring by ±0.07 so orbits look organic, not mechanical.
      const jitter = (((h >>> 8) % 1000) / 1000 - 0.5) * 0.14;
      return {
        slug: n.slug,
        title: n.title,
        kind: n.kind,
        angle,
        frac: isCenter ? 0 : Math.min(0.95, Math.max(0.1, RING_FRAC[n.kind] + jitter)),
        r: isCenter ? 6 : 3 + (((h >>> 16) % 100) / 100) * 3,
        phase: ((h >>> 4) % 628) / 100,
        links: n.links,
      };
    });
  }, [notes]);

  // Seeded once — a fixed field of dim backdrop stars behind the vault.
  const backdrop = useMemo<BackdropStar[]>(() => {
    const rand = mulberry32(BACKDROP_SEED);
    return Array.from({ length: BACKDROP_COUNT }, () => ({
      x: rand(),
      y: rand(),
      r: 0.4 + rand() * 0.9,
      a: 0.05 + rand() * 0.13,
      phase: rand() * Math.PI * 2,
    }));
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0;
    let h = 0;
    let dpr = 1;

    const resize = () => {
      dpr = Math.max(1, window.devicePixelRatio || 1);
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const bySlug = new Map(layout.map((s) => [s.slug, s]));
    let raf = 0;

    const drawLabel = (
      slug: string,
      pos: Map<string, { x: number; y: number; r: number }>,
      strong: boolean
    ) => {
      const star = bySlug.get(slug);
      const p = pos.get(slug);
      if (!star || !p) return;
      ctx.font = '11px ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textBaseline = "middle";
      const label = star.title;
      const tw = ctx.measureText(label).width;
      const lx = Math.max(6, Math.min(w - tw - 6, p.x - tw / 2));
      let ly = p.y - p.r - 14;
      if (ly < 12) ly = p.y + p.r + 14;
      ctx.fillStyle = "rgba(7,10,18,0.78)";
      ctx.fillRect(lx - 5, ly - 9, tw + 10, 18);
      ctx.fillStyle = strong ? "#dbe4f0" : "#8b98ad";
      ctx.fillText(label, lx, ly);
    };

    const draw = (t: number) => {
      const time = t / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Backdrop starfield — barely-there pinpricks with a slow shimmer.
      for (const s of backdrop) {
        const tw = 0.7 + 0.3 * Math.sin(time * 0.5 + s.phase);
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(219,228,240,${(s.a * tw).toFixed(3)})`;
        ctx.fill();
      }

      if (layout.length === 0) {
        posRef.current = new Map();
        raf = requestAnimationFrame(draw);
        return;
      }

      const cx = w / 2;
      const cy = h / 2;
      const maxR = Math.max(40, Math.min(w, h) / 2 - 28);

      const pos = new Map<string, { x: number; y: number; r: number }>();
      for (const s of layout) {
        pos.set(s.slug, {
          x: cx + Math.cos(s.angle) * s.frac * maxR,
          y: cy + Math.sin(s.angle) * s.frac * maxR,
          r: s.r,
        });
      }
      posRef.current = pos;

      // Constellation lines for wiki links that resolve to a real star.
      ctx.strokeStyle = "rgba(79,227,193,0.15)";
      ctx.lineWidth = 1;
      for (const s of layout) {
        const from = pos.get(s.slug);
        if (!from) continue;
        for (const link of s.links) {
          const to = pos.get(link);
          if (!to) continue;
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
          ctx.stroke();
        }
      }

      // Stars — radial-gradient glow + solid core, twinkling on sin(time).
      const sel = selectedRef.current;
      const hovered = hoverRef.current;
      for (const s of layout) {
        const p = pos.get(s.slug);
        if (!p) continue;
        const [cr, cg, cb] = KIND_RGB[s.kind];
        const tw = 0.75 + 0.25 * Math.sin(time * 1.1 + s.phase);
        const glowR = p.r * 3.4 * tw + 2;

        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
        grad.addColorStop(0, `rgba(${cr},${cg},${cb},${(0.5 * tw).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
        ctx.beginPath();
        ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (0.85 + 0.15 * tw), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${(0.85 + 0.15 * tw).toFixed(3)})`;
        ctx.fill();

        if (s.slug === sel) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r + 6, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${cr},${cg},${cb},0.9)`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      if (sel) drawLabel(sel, pos, true);
      if (hovered && hovered !== sel) drawLabel(hovered, pos, false);

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [layout, backdrop]);

  const hitTest = (x: number, y: number): string | null => {
    let best: string | null = null;
    let bestD = HIT_RADIUS;
    for (const [slug, p] of posRef.current) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= bestD) {
        bestD = d;
        best = slug;
      }
    }
    return best;
  };

  const handleClick = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    onSelect(hitTest(e.nativeEvent.offsetX, e.nativeEvent.offsetY));
  };

  const handleMove = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const slug = hitTest(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
    hoverRef.current = slug;
    e.currentTarget.style.cursor = slug ? "pointer" : "default";
  };

  const handleLeave = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    hoverRef.current = null;
    e.currentTarget.style.cursor = "default";
  };

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Memory galaxy star map"
        className="block h-full w-full"
        onClick={handleClick}
        onMouseMove={handleMove}
        onMouseLeave={handleLeave}
      />
    </div>
  );
}
