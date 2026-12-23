import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod/v4';
import { upsertManagedBlock } from '@epicscrum/agent-framework/managed-block';
import { parseFrontmatter, writeFileIfChanged } from './frontmatter.js';
import {
  EpicFrontmatterSchema,
  LessonFrontmatterSchema,
  SprintFrontmatterSchema,
} from './schemas.js';
import type { EpicCreatorConfig, EpicFrontmatter, LessonFrontmatter } from './schemas.js';

const PACKAGE_NAME = '@epicscrum/epic-creator';
const BLOCK_VERSION = '0.1.0';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Extracts a managed block's inner lines regardless of the version stamped in the BEGIN marker, so a version bump never looks like drift. */
export function extractManagedBlockBody(content: string, key: string): string[] | null {
  const beginPrefix = `<!-- BEGIN ${escapeRegExp(key)}`;
  const endTag = `<!-- END ${escapeRegExp(key)} -->`;
  const pattern = new RegExp(`${beginPrefix}[^\\n]*-->[\\r\\n]+([\\s\\S]*?)[\\r\\n]*${endTag}`, 'm');
  const match = content.match(pattern);
  if (!match) return null;
  return match[1] === '' ? [] : match[1].split(/\r?\n/);
}

const EPIC_INDEX_GROUPS = [
  { key: `${PACKAGE_NAME}:epics-a`, heading: '## Completed', statuses: ['COMPLETED'] },
  {
    key: `${PACKAGE_NAME}:epics-b`,
    heading: '## In Progress',
    statuses: ['IN_PROGRESS', 'READY_FOR_AUDIT', 'REVISE_REQUESTED'],
  },
  { key: `${PACKAGE_NAME}:epics-c`, heading: '## Draft / Queued', statuses: ['DRAFT', 'QUEUED'] },
] as const;

const LESSONS_INDEX_KEY = `${PACKAGE_NAME}:lessons`;

function renderEpicRows(epics: readonly EpicFrontmatter[], heading: string): string[] {
  if (epics.length === 0) return [heading, '', '_none_'];
  const rows = epics.map((e) => `| ${e.id} | ${e.title} | ${e.priority} | ${e.phase} | ${e.status} |`);
  return [heading, '', '| ID | Title | Priority | Phase | Status |', '| --- | --- | --- | --- | --- |', ...rows];
}

function renderLessonRows(lessons: readonly LessonFrontmatter[]): string[] {
  if (lessons.length === 0) return ['_none_'];
  const rows = lessons.map((l) => `| ${l.id} | ${l.title} | ${l.category} | ${l.severity} | ${l.scope} | ${l.status} |`);
  return ['| ID | Title | Category | Severity | Scope | Status |', '| --- | --- | --- | --- | --- | --- |', ...rows];
}

export function renderEpicIndex(epics: readonly EpicFrontmatter[], existing = ''): string {
  let content = existing;
  for (const group of EPIC_INDEX_GROUPS) {
    const statuses: readonly string[] = group.statuses;
    const matched = epics.filter((e) => statuses.includes(e.status));
    content = upsertManagedBlock(content, group.key, BLOCK_VERSION, renderEpicRows(matched, group.heading));
  }
  return content;
}

export function renderLessonsIndex(lessons: readonly LessonFrontmatter[], existing = ''): string {
  return upsertManagedBlock(existing, LESSONS_INDEX_KEY, BLOCK_VERSION, renderLessonRows(lessons));
}

function listMarkdownFiles(dir: string, filter: (name: string) => boolean = () => true): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'archive' || !name.endsWith('.md') || name.startsWith('00-')) continue;
    if (!filter(name)) continue;
    out.push(join(dir, name));
  }
  return out;
}

function safeParseFrontmatter<T>(file: string, schema: z.ZodType<T>, errors: string[]): T | null {
  try {
    const { data } = parseFrontmatter(readFileSync(file, 'utf8'));
    return schema.parse(data);
  } catch (err) {
    errors.push(`${file}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

function scanDir<T extends { id: string }>(dir: string, schema: z.ZodType<T>, errors: string[]): T[] {
  const out: T[] = [];
  for (const file of listMarkdownFiles(dir)) {
    const parsed = safeParseFrontmatter(file, schema, errors);
    if (parsed) out.push(parsed);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
const scanEpics = (dir: string, errors: string[] = []) => scanDir(dir, EpicFrontmatterSchema, errors);
const scanLessons = (dir: string, errors: string[] = []) => scanDir(dir, LessonFrontmatterSchema, errors);

export interface RunBacklogIndexOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  write: boolean;
}
export interface RunBacklogIndexResult {
  drifted: boolean;
  files: string[];
}

export function runBacklogIndex(opts: RunBacklogIndexOptions): RunBacklogIndexResult {
  const { rootDir, config, write } = opts;
  const epics = scanEpics(join(rootDir, config.root, 'epics'));
  const lessons = scanLessons(join(rootDir, config.lessons_dir));

  const files: string[] = [];
  let drifted = false;

  const epicIndexPath = join(rootDir, config.root, '00-EPIC-index.md');
  const existingEpicIndex = existsSync(epicIndexPath) ? readFileSync(epicIndexPath, 'utf8') : '';
  const renderedEpicIndex = renderEpicIndex(epics, existingEpicIndex);
  if (renderedEpicIndex !== existingEpicIndex) {
    drifted = true;
    files.push(epicIndexPath);
    if (write) writeFileIfChanged(epicIndexPath, renderedEpicIndex);
  }

  const lessonsIndexPath = join(rootDir, config.lessons_dir, '00-LESSONS-index.md');
  const existingLessonsIndex = existsSync(lessonsIndexPath) ? readFileSync(lessonsIndexPath, 'utf8') : '';
  const renderedLessonsIndex = renderLessonsIndex(lessons, existingLessonsIndex);
  if (renderedLessonsIndex !== existingLessonsIndex) {
    drifted = true;
    files.push(lessonsIndexPath);
    if (write) writeFileIfChanged(lessonsIndexPath, renderedLessonsIndex);
  }

  return { drifted, files };
}

function findCycle(startId: string, byId: Map<string, EpicFrontmatter>): string[] | null {
  const visited = new Set<string>();
  const stack: string[] = [];
  function visit(id: string): string[] | null {
    const idx = stack.indexOf(id);
    if (idx !== -1) return [...stack.slice(idx), id];
    if (visited.has(id)) return null;
    visited.add(id);
    stack.push(id);
    for (const dep of byId.get(id)?.depends_on ?? []) {
      const found = visit(dep);
      if (found) return found;
    }
    stack.pop();
    return null;
  }
  return visit(startId);
}

export interface RunBacklogCheckOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  ci: boolean;
  today: string;
}
export interface RunBacklogCheckResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export function runBacklogCheck(opts: RunBacklogCheckOptions): RunBacklogCheckResult {
  const { rootDir, config, ci, today } = opts;
  const errors: string[] = [];
  const warnings: string[] = [];

  const epics = scanEpics(join(rootDir, config.root, 'epics'), errors);
  for (const file of listMarkdownFiles(join(rootDir, config.root, 'sprints'))) {
    safeParseFrontmatter(file, SprintFrontmatterSchema, errors);
  }
  scanLessons(join(rootDir, config.lessons_dir), errors);

  const idCounts = new Map<string, number>();
  for (const epic of epics) idCounts.set(epic.id, (idCounts.get(epic.id) ?? 0) + 1);
  for (const [id, count] of idCounts) {
    if (count > 1) errors.push(`duplicate Epic id "${id}" found ${count} times`);
  }

  const taskIdOwners = new Map<string, string>();
  for (const epic of epics) {
    for (const taskId of epic.task_ids ?? []) {
      const owner = taskIdOwners.get(taskId);
      if (owner && owner !== epic.id) {
        errors.push(`task_id "${taskId}" is used by both "${owner}" and "${epic.id}"`);
      } else {
        taskIdOwners.set(taskId, epic.id);
      }
    }
  }

  const byId = new Map(epics.map((e) => [e.id, e] as const));
  const reportedCycle = new Set<string>();
  for (const epic of epics) {
    if (reportedCycle.has(epic.id)) continue;
    const cycle = findCycle(epic.id, byId);
    if (cycle) {
      for (const id of cycle) reportedCycle.add(id);
      errors.push(`circular depends_on detected: ${cycle.join(' -> ')}`);
    }
  }

  for (const epic of epics) {
    if (epic.status !== 'COMPLETED') continue;
    for (const dep of epic.depends_on) {
      const depEpic = byId.get(dep);
      if (depEpic && depEpic.status !== 'COMPLETED') {
        errors.push(`Epic "${epic.id}" is COMPLETED but depends on "${dep}" which is "${depEpic.status}"`);
      }
    }
  }

  const { drifted, files } = runBacklogIndex({ rootDir, config, write: false });
  if (drifted) {
    errors.push(`backlog index is out of date for: ${files.join(', ')} (run index --write)`);
  }

  const gitattributesPath = join(rootDir, '.gitattributes');
  const hasEolLf =
    existsSync(gitattributesPath) && /eol=lf/.test(readFileSync(gitattributesPath, 'utf8'));
  if (!hasEolLf) {
    const msg = '.gitattributes must set eol=lf for consistent line endings';
    if (ci) errors.push(msg);
    else warnings.push(msg);
  }

  const strictCloseout = ci || config.docs_gate === 'strict' || config.lessons_gate === 'strict';
  for (const epic of epics) {
    if (epic.status !== 'COMPLETED' && epic.status !== 'ARCHIVED') continue;
    const hasDocs = Boolean(epic.docs_updated?.length) || Boolean(epic.docs_waived_reason);
    const hasLessons = Boolean(epic.lessons_ids?.length) || Boolean(epic.lessons_none_reason);
    if (hasDocs && hasLessons) continue;
    const msg = `Epic "${epic.id}" is ${epic.status} but is missing closeout metadata (docs_updated/docs_waived_reason and lessons_ids/lessons_none_reason)`;
    if (strictCloseout) errors.push(msg);
    else warnings.push(msg);
  }

  const [todayYear, todayMonth] = today.split('-').map(Number);
  for (const epic of epics) {
    if (epic.status !== 'COMPLETED' || !epic.completed_at) continue;
    const [year, month] = epic.completed_at.split('-').map(Number);
    if (year < todayYear || (year === todayYear && month < todayMonth)) {
      warnings.push(`Epic "${epic.id}" completed on ${epic.completed_at} and should be archived`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}
