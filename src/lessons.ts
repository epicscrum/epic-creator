import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { assertNoLeaks } from './leak-guard.js';
import { parseFrontmatter, patchFrontmatterKeys, serializeFrontmatter, writeFileIfChanged } from './frontmatter.js';
import type { FrontmatterValue } from './frontmatter.js';
import { checkRepoIsPrivate, createOrUpdateIssue } from './github.js';
import type { GhRunner } from './github.js';
import { runBacklogIndex } from './index-gen.js';
import { LessonFrontmatterSchema } from './schemas.js';
import type {
  EpicCreatorConfig,
  LessonCategory,
  LessonFrontmatter,
  LessonScope,
  LessonSeverity,
} from './schemas.js';

function listLessonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md') && !name.startsWith('00-'))
    .map((name) => join(dir, name));
}

export interface RunLessonAddOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  id: string;
  title: string;
  date: string;
  category: LessonCategory;
  severity: LessonSeverity;
  scope: LessonScope;
  epicId?: string;
  taskId?: string;
  problem?: string;
  rootCause?: string;
  rule?: string;
}

export function runLessonAdd(opts: RunLessonAddOptions): LessonFrontmatter {
  const frontmatter: Record<string, FrontmatterValue> = {
    id: opts.id,
    title: opts.title,
    date: opts.date,
    category: opts.category,
    severity: opts.severity,
    scope: opts.scope,
    status: 'active',
  };
  if (opts.epicId) frontmatter.epic_id = opts.epicId;
  if (opts.taskId) frontmatter.task_id = opts.taskId;
  const lesson = LessonFrontmatterSchema.parse(frontmatter);

  const path = join(opts.rootDir, opts.config.lessons_dir, `${opts.id}.md`);
  if (existsSync(path)) {
    throw new Error(`refusing to overwrite existing Lesson file: ${path}`);
  }

  const body = `
# ${opts.title}

## Problem

${opts.problem ?? '_TODO: describe what went wrong._'}

## Root Cause

${opts.rootCause ?? '_TODO: describe the underlying cause._'}

## Rule

${opts.rule ?? '_TODO: state the rule future sessions should follow._'}
`;

  writeFileIfChanged(path, serializeFrontmatter(frontmatter, body));
  runBacklogIndex({ rootDir: opts.rootDir, config: opts.config, write: true });
  return lesson;
}

export interface RunLessonListOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  scope?: LessonScope;
  unpromoted?: boolean;
}

export function runLessonList(opts: RunLessonListOptions): LessonFrontmatter[] {
  const dir = join(opts.rootDir, opts.config.lessons_dir);
  const lessons = listLessonFiles(dir).map((file) => {
    const { data } = parseFrontmatter(readFileSync(file, 'utf8'));
    return LessonFrontmatterSchema.parse(data);
  });
  return lessons
    .filter((lesson) => (opts.scope ? lesson.scope === opts.scope : true))
    .filter((lesson) => (opts.unpromoted ? lesson.status !== 'promoted' : true))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export interface RunLessonPromoteOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  lessonId: string;
  targetRepo: string;
  confirmPublic: boolean;
  dryRun: boolean;
  scratchpadDir?: string;
  sourceRepo?: string;
  runner?: GhRunner;
}

export interface RunLessonPromoteResult {
  lessonId: string;
  issueNumber: number | null;
  promotedTo: string | null;
  dryRun: boolean;
}

export function runLessonPromote(opts: RunLessonPromoteOptions): RunLessonPromoteResult {
  const path = join(opts.rootDir, opts.config.lessons_dir, `${opts.lessonId}.md`);
  if (!existsSync(path)) {
    throw new Error(`unknown lesson id: ${opts.lessonId}`);
  }
  const raw = readFileSync(path, 'utf8');
  const { data, body } = parseFrontmatter(raw);
  const lesson = LessonFrontmatterSchema.parse(data);

  const scratchpadTexts: string[] = [];
  if (opts.scratchpadDir && existsSync(opts.scratchpadDir)) {
    for (const name of readdirSync(opts.scratchpadDir)) {
      if (!name.endsWith('.md')) continue;
      scratchpadTexts.push(readFileSync(join(opts.scratchpadDir, name), 'utf8'));
    }
  }
  assertNoLeaks([lesson.title, body, ...scratchpadTexts]);

  if (!opts.dryRun && checkRepoIsPrivate(opts.sourceRepo, opts.runner) && !opts.confirmPublic) {
    throw new Error('source repo is private; pass confirmPublic to promote a lesson upstream');
  }

  const result = createOrUpdateIssue({
    repo: opts.targetRepo,
    id: lesson.id,
    title: lesson.title,
    body,
    dryRun: opts.dryRun,
    runner: opts.runner,
  });
  const promotedTo = result.number ? `${opts.targetRepo}#${result.number}` : null;

  if (!opts.dryRun) {
    writeFileIfChanged(
      path,
      patchFrontmatterKeys(raw, { status: 'promoted', promoted_to: promotedTo ?? opts.targetRepo }),
    );
    runBacklogIndex({ rootDir: opts.rootDir, config: opts.config, write: true });
  }

  return { lessonId: lesson.id, issueNumber: result.number, promotedTo, dryRun: opts.dryRun };
}
