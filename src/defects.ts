import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { serializeFrontmatter, writeFileIfChanged } from './frontmatter.js';
import { DefectRecordSchema } from './schemas.js';
import type { DefectRecord, DefectStatus, EpicCreatorConfig } from './schemas.js';

const HEADER = '| ID | Title | Area | Severity | Status | From Epic | Batched In | Created At |';
const SEPARATOR = '| --- | --- | --- | --- | --- | --- | --- | --- |';

/** Parses the Twin-File Markdown table, skipping header/separator rows that don't start with a Defect id. */
export function parseDefectsFile(raw: string): DefectRecord[] {
  const records: DefectRecord[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed
      .slice(1, trimmed.endsWith('|') ? -1 : undefined)
      .split('|')
      .map((c) => c.trim());
    if (cells.length < 8) continue;
    const [id, title, area, severity, status, fromEpic, batchedIn, createdAt] = cells;
    if (!/^DEF-\d{3,}$/.test(id)) continue;

    const record: Record<string, unknown> = { id, title, area, severity, status, created_at: createdAt };
    if (fromEpic !== '-' && fromEpic !== '') record.from_epic = fromEpic;
    if (batchedIn !== '-' && batchedIn !== '') record.batched_in = batchedIn;
    records.push(DefectRecordSchema.parse(record));
  }
  return records;
}

function renderDefectsFile(records: readonly DefectRecord[]): string {
  const rows = records.map(
    (r) =>
      `| ${r.id} | ${r.title} | ${r.area} | ${r.severity} | ${r.status} | ${r.from_epic ?? '-'} | ${r.batched_in ?? '-'} | ${r.created_at} |`,
  );
  return ['# Backlog Defects', '', HEADER, SEPARATOR, ...rows, ''].join('\n');
}

function nextDefectId(existing: readonly DefectRecord[]): string {
  const max = existing.reduce((acc, r) => Math.max(acc, Number(r.id.slice(4))), 0);
  return `DEF-${String(max + 1).padStart(3, '0')}`;
}

function readDefects(rootDir: string, config: EpicCreatorConfig): DefectRecord[] {
  const path = join(rootDir, config.defects_file);
  return existsSync(path) ? parseDefectsFile(readFileSync(path, 'utf8')) : [];
}

export interface RunDefectAddOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  title: string;
  area: string;
  severity: string;
  fromEpic?: string;
  today: string;
}

export function runDefectAdd(opts: RunDefectAddOptions): DefectRecord {
  const existing = readDefects(opts.rootDir, opts.config);
  const record = DefectRecordSchema.parse({
    id: nextDefectId(existing),
    title: opts.title,
    area: opts.area,
    severity: opts.severity,
    status: 'OPEN',
    from_epic: opts.fromEpic,
    created_at: opts.today,
  });
  writeFileIfChanged(join(opts.rootDir, opts.config.defects_file), renderDefectsFile([...existing, record]));
  return record;
}

export interface RunDefectListOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  status?: DefectStatus;
}

export function runDefectList(opts: RunDefectListOptions): DefectRecord[] {
  const existing = readDefects(opts.rootDir, opts.config);
  return opts.status ? existing.filter((d) => d.status === opts.status) : existing;
}

function nextVariousEpicId(epicsDir: string): string {
  let max = 0;
  if (existsSync(epicsDir)) {
    for (const name of readdirSync(epicsDir)) {
      const match = name.match(/^EPIC-VARIOUS-(\d{3,})\.md$/);
      if (match) max = Math.max(max, Number(match[1]));
    }
  }
  return `EPIC-VARIOUS-${String(max + 1).padStart(3, '0')}`;
}

export interface RunDefectBatchOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  epicId?: string;
  defectIds: string[];
  title: string;
}

export interface RunDefectBatchResult {
  epicId: string;
  epicPath: string;
  batched: string[];
}

/** Drafts a surgical EPIC-VARIOUS-XXX file from selected defects and marks them BATCHED against it. */
export function runDefectBatch(opts: RunDefectBatchOptions): RunDefectBatchResult {
  const existing = readDefects(opts.rootDir, opts.config);
  const missing = opts.defectIds.filter((id) => !existing.some((d) => d.id === id));
  if (missing.length > 0) {
    throw new Error(`unknown defect id(s): ${missing.join(', ')}`);
  }

  const epicsDir = join(opts.rootDir, opts.config.root, 'epics');
  const epicId = opts.epicId ?? nextVariousEpicId(epicsDir);
  const epicPath = join(epicsDir, `${epicId}.md`);
  if (existsSync(epicPath)) {
    throw new Error(`refusing to overwrite existing Epic file: ${epicPath}`);
  }

  const selected = existing.filter((d) => opts.defectIds.includes(d.id));
  const subtasks = selected
    .map((d) => `- [ ] ${d.id}: ${d.title} (${d.area}, ${d.severity})`)
    .join('\n');

  const body = `
# ${opts.title}

## Objective & User Stories

Surgical defect batch drafted from the backlog defects list.

## Blast Radius

_TODO: list the files, services, and systems this touches._

## Atomic Subtasks

${subtasks}

## Closeout Loops: Lessons + Docs

- Docs: _TODO: list docs updated, or record a \`docs_waived_reason\`._
- Lessons: _TODO: list lesson ids captured, or record a \`lessons_none_reason\`._

## Binary Validation Gates

- [ ] _TODO: list pass/fail gates that prove this is done._
`;

  writeFileIfChanged(
    epicPath,
    serializeFrontmatter(
      {
        id: epicId,
        title: opts.title,
        priority: 'P2',
        phase: 'various',
        status: 'DRAFT',
        target_branch: `fix/${epicId.toLowerCase()}`,
        base_branch: 'main',
        depends_on: [],
      },
      body,
    ),
  );

  const updated = existing.map((d) =>
    opts.defectIds.includes(d.id) ? { ...d, status: 'BATCHED' as const, batched_in: epicId } : d,
  );
  writeFileIfChanged(join(opts.rootDir, opts.config.defects_file), renderDefectsFile(updated));

  return { epicId, epicPath, batched: selected.map((d) => d.id) };
}
