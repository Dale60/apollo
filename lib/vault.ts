/* The Memory Vault: an Obsidian-compatible folder of markdown notes (vault/).
   Notes use YAML-ish front matter and [[wiki links]]. The Memory Galaxy page
   renders these notes as stars and the wiki links as constellation lines. */

import { promises as fs } from "fs";
import path from "path";
import type { MemoryNote } from "./types";

const VAULT_DIR = path.join(process.cwd(), "vault");

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "note"
  );
}

function escapeFrontMatter(value: string): string {
  return value.replace(/\r?\n/g, " ").trim();
}

function renderNote(note: MemoryNote): string {
  const fm = [
    "---",
    `title: ${escapeFrontMatter(note.title)}`,
    `created: ${note.createdAt}`,
    `kind: ${note.kind}`,
    `tags: [${note.tags.join(", ")}]`,
    "---",
    "",
  ].join("\n");
  return fm + note.body.trim() + "\n";
}

function parseNote(slug: string, raw: string, mtime: Date): MemoryNote {
  let title = slug;
  let createdAt = mtime.toISOString();
  let kind: MemoryNote["kind"] = "memory";
  let tags: string[] = [];
  let body = raw;

  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fmMatch) {
    body = raw.slice(fmMatch[0].length);
    for (const line of fmMatch[1].split(/\r?\n/)) {
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      if (key === "title" && value) title = value;
      if (key === "created" && value) createdAt = value;
      if (key === "kind" && ["memory", "lesson", "chat", "system"].includes(value)) {
        kind = value as MemoryNote["kind"];
      }
      if (key === "tags") {
        tags = value
          .replace(/^\[|\]$/g, "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
      }
    }
  }

  const links = Array.from(body.matchAll(/\[\[([^\]|]+?)(?:\|[^\]]*)?\]\]/g)).map((m) =>
    slugify(m[1])
  );

  return { slug, title, tags, links: Array.from(new Set(links)), body: body.trim(), createdAt, kind };
}

async function ensureVault(): Promise<void> {
  await fs.mkdir(VAULT_DIR, { recursive: true });
  // Seed the vault with a root note on first touch so the galaxy is never empty.
  const rootPath = path.join(VAULT_DIR, "agent-os.md");
  try {
    await fs.access(rootPath);
  } catch {
    const t = new Date().toISOString();
    const root: MemoryNote = {
      slug: "agent-os",
      title: "Agent OS",
      tags: ["system"],
      links: [],
      createdAt: t,
      kind: "system",
      body: [
        "The core memory of this Agent OS. Every chat, lesson and piece of work",
        "links back here so the whole system compounds daily.",
        "",
        "- Today's work and today's lessons feed the vault.",
        "- Tomorrow, every agent reads from the same memory.",
      ].join("\n"),
    };
    await fs.writeFile(rootPath, renderNote(root), "utf8");
  }
}

export async function listNotes(): Promise<MemoryNote[]> {
  await ensureVault();
  const files = (await fs.readdir(VAULT_DIR)).filter((f) => f.endsWith(".md"));
  const notes = await Promise.all(
    files.map(async (f) => {
      const p = path.join(VAULT_DIR, f);
      const [raw, stat] = await Promise.all([fs.readFile(p, "utf8"), fs.stat(p)]);
      return parseNote(f.replace(/\.md$/, ""), raw, stat.mtime);
    })
  );
  return notes.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function readNote(slug: string): Promise<MemoryNote | null> {
  await ensureVault();
  const safe = slugify(slug);
  try {
    const p = path.join(VAULT_DIR, safe + ".md");
    const [raw, stat] = await Promise.all([fs.readFile(p, "utf8"), fs.stat(p)]);
    return parseNote(safe, raw, stat.mtime);
  } catch {
    return null;
  }
}

export interface WriteNoteInput {
  title: string;
  body: string;
  tags?: string[];
  kind?: MemoryNote["kind"];
  /** Extra notes to wiki-link from this note (slugs or titles). */
  linkTo?: string[];
}

/** Create or overwrite a note. Returns the saved note. */
export async function writeNote(input: WriteNoteInput): Promise<MemoryNote> {
  await ensureVault();
  const slug = slugify(input.title);
  let body = input.body.trim();
  const linkTargets = (input.linkTo ?? []).map(slugify).filter((s) => s && s !== slug);
  const missing = linkTargets.filter((s) => !body.includes(`[[${s}`));
  if (missing.length > 0) {
    body += "\n\nLinked: " + missing.map((s) => `[[${s}]]`).join(" ");
  }
  const note: MemoryNote = {
    slug,
    title: input.title.trim() || slug,
    tags: input.tags ?? [],
    links: [],
    body,
    createdAt: new Date().toISOString(),
    kind: input.kind ?? "memory",
  };
  await fs.writeFile(path.join(VAULT_DIR, slug + ".md"), renderNote(note), "utf8");
  const saved = await readNote(slug);
  return saved ?? note;
}

export async function deleteNote(slug: string): Promise<boolean> {
  await ensureVault();
  const safe = slugify(slug);
  if (safe === "agent-os") return false; // the root star is permanent
  try {
    await fs.unlink(path.join(VAULT_DIR, safe + ".md"));
    return true;
  } catch {
    return false;
  }
}

export { slugify };
