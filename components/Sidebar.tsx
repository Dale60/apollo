"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  hint: string;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const NAV: NavSection[] = [
  {
    title: "Command",
    items: [{ href: "/", label: "Command Deck", icon: "◉", hint: "Mission control" }],
  },
  {
    title: "Intelligence",
    items: [
      { href: "/apollo", label: "Apollo", icon: "🎙", hint: "Voice agent" },
      { href: "/fleet", label: "Agent Fleet", icon: "⬢", hint: "Models & agents" },
    ],
  },
  {
    title: "Signals",
    items: [
      { href: "/oracle", label: "Oracle", icon: "◈", hint: "Trending news" },
      { href: "/astros", label: "Astros", icon: "✦", hint: "Keyword ideas" },
    ],
  },
  {
    title: "Execution",
    items: [
      { href: "/missions", label: "Missions", icon: "▤", hint: "Kanban board" },
      { href: "/factory", label: "Content Factory", icon: "⚙", hint: "One topic → content" },
    ],
  },
  {
    title: "Memory",
    items: [{ href: "/galaxy", label: "Memory Galaxy", icon: "✺", hint: "The vault" }],
  },
  {
    title: "System",
    items: [{ href: "/settings", label: "Settings", icon: "⛭", hint: "Diet, model, voice" }],
  },
];

export default function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="flex h-screen w-60 shrink-0 flex-col border-r border-line bg-raised">
      <div className="border-b border-line px-5 py-4">
        <Link href="/" className="block">
          <p className="font-mono text-[10px] uppercase tracking-[0.35em] text-accent">
            Agent OS
          </p>
          <p className="mt-0.5 text-lg font-semibold tracking-tight text-ink">
            APOLLO<span className="text-accent">_</span>
          </p>
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {NAV.map((section) => (
          <div key={section.title} className="mb-5">
            <p className="mb-1.5 px-2 font-mono text-[10px] uppercase tracking-[0.25em] text-ink-faint">
              {section.title}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={`group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors ${
                        active
                          ? "bg-accent/10 text-accent"
                          : "text-ink-dim hover:bg-panel hover:text-ink"
                      }`}
                    >
                      <span
                        className={`w-5 text-center text-xs ${active ? "text-accent" : "text-ink-faint group-hover:text-ink-dim"}`}
                      >
                        {item.icon}
                      </span>
                      <span className="flex-1">{item.label}</span>
                      {active ? (
                        <span className="h-1 w-1 rounded-full bg-accent" />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-line px-5 py-3">
        <p className="font-mono text-[10px] leading-relaxed text-ink-faint">
          local-first · file-backed
          <br />
          your agents, one system
        </p>
      </div>
    </aside>
  );
}
