import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { patchFrontmatterKeys, parseFrontmatter, writeFileIfChanged } from './frontmatter.js';
import type { FrontmatterValue } from './frontmatter.js';
import type { EpicCreatorConfig } from './schemas.js';

export interface LegacyEpicRow {
  id: string;
  title: string;
  priority: string;
  phase: string;
  status: string;
}

/** Parses a plain legacy Markdown table, skipping header/separator rows that don't start with an Epic id. */
export function parseLegacyEpicTable(raw: string): LegacyEpicRow[] {
  const rows: LegacyEpicRow[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed
      .slice(1, trimmed.endsWith('|') ? -1 : undefined)
      .split('|')
      .map((c) => c.trim());
    if (cells.length < 5) continue;
    const [id, title, priority, phase, status] = cells;
    if (!/^EPIC-/.test(id)) continue;
    rows.push({ id, title, priority, phase, status });
  }
  return rows;
}

export interface RunMigrateIndexOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  write: boolean;
}

export interface RunMigrateIndexResult {
  /** Epic files that had missing frontmatter keys patched (or would be, when write is false). */
  patched: string[];
  /** Legacy rows that could not be matched to any EPIC-*.md file; left untouched on purpose. */
  unmatched: LegacyEpicRow[];
}

/**
 * Backfills frontmatter on EPIC-*.md files from the legacy 00-EPIC-index.md table without ever
 * rewriting that index file itself, so its prose always stays intact outside any managed block
 * for a later `runBacklogIndex` to append below.
 */
export function runMigrateIndex(opts: RunMigrateIndexOptions): RunMigrateIndexResult {
  const { rootDir, config, write } = opts;
  const patched: string[] = [];
  const unmatched: LegacyEpicRow[] = [];

  const indexPath = join(rootDir, config.root, '00-EPIC-index.md');
  if (!existsSync(indexPath)) return { patched, unmatched };

  const rows = parseLegacyEpicTable(readFileSync(indexPath, 'utf8'));
  const epicsDir = join(rootDir, config.root, 'epics');

  for (const row of rows) {
    const epicPath = join(epicsDir, `${row.id}.md`);
    if (!existsSync(epicPath)) {
      unmatched.push(row);
      continue;
    }

    const raw = readFileSync(epicPath, 'utf8');
    const { data, hasFrontmatter } = parseFrontmatter(raw);
    const updates: Record<string, FrontmatterValue | undefined> = {};
    if (!hasFrontmatter || data.id === undefined) updates.id = row.id;
    if (!hasFrontmatter || data.title === undefined) updates.title = row.title;
    if (!hasFrontmatter || data.priority === undefined) updates.priority = row.priority;
    if (!hasFrontmatter || data.phase === undefined) updates.phase = row.phase;
    if (!hasFrontmatter || data.status === undefined) updates.status = row.status;

    if (Object.keys(updates).length === 0) continue;

    if (write) {
      if (writeFileIfChanged(epicPath, patchFrontmatterKeys(raw, updates))) patched.push(epicPath);
    } else {
      patched.push(epicPath);
    }
  }

  return { patched, unmatched };
}
