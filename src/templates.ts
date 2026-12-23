import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { serializeFrontmatter, writeFileIfChanged } from './frontmatter.js';
import type { FrontmatterValue } from './frontmatter.js';
import { EpicFrontmatterSchema, SprintFrontmatterSchema } from './schemas.js';
import type { EpicCreatorConfig, Priority } from './schemas.js';

const REQUIRED_SECTIONS = `
## Objective & User Stories

_TODO: describe the objective and user stories this delivers._

## Blast Radius

_TODO: list the files, services, and systems this touches._

## Atomic Subtasks

- [ ] _TODO: break this into atomic, independently-shippable subtasks._

## Closeout Loops: Lessons + Docs

- Docs: _TODO: list docs updated, or record a \`docs_waived_reason\`._
- Lessons: _TODO: list lesson ids captured, or record a \`lessons_none_reason\`._

## Binary Validation Gates

- [ ] _TODO: list pass/fail gates that prove this is done._
`;

export interface EpicTemplateOptions {
  id: string;
  title: string;
  priority: Priority;
  phase: string;
  dependsOn: string[];
  targetBranch: string;
  baseBranch: string;
  implementingRepo?: string;
}

export function renderEpicTemplate(opts: EpicTemplateOptions): string {
  const frontmatter: Record<string, FrontmatterValue> = {
    id: opts.id,
    title: opts.title,
    priority: opts.priority,
    phase: opts.phase,
    status: 'DRAFT',
    target_branch: opts.targetBranch,
    base_branch: opts.baseBranch,
    depends_on: opts.dependsOn,
  };
  if (opts.implementingRepo) frontmatter.implementing_repo = opts.implementingRepo;
  EpicFrontmatterSchema.parse(frontmatter);

  return serializeFrontmatter(frontmatter, `\n# ${opts.title}\n${REQUIRED_SECTIONS}`);
}

export interface SprintTemplateOptions {
  id: string;
  title: string;
  startDate: string;
  targetDate: string;
  epics: string[];
  goal?: string;
}

export function renderSprintTemplate(opts: SprintTemplateOptions): string {
  const frontmatter: Record<string, FrontmatterValue> = {
    id: opts.id,
    title: opts.title,
    status: 'PLANNING',
    start_date: opts.startDate,
    target_date: opts.targetDate,
    epics: opts.epics,
  };
  if (opts.goal) frontmatter.goal = opts.goal;
  SprintFrontmatterSchema.parse(frontmatter);

  return serializeFrontmatter(frontmatter, `\n# ${opts.title}\n${REQUIRED_SECTIONS}`);
}

export interface RunNewEpicOptions extends EpicTemplateOptions {
  rootDir: string;
  config: EpicCreatorConfig;
}

export interface NewFileResult {
  path: string;
  created: boolean;
}

export function runNewEpic(opts: RunNewEpicOptions): NewFileResult {
  const path = join(opts.rootDir, opts.config.root, 'epics', `${opts.id}.md`);
  if (existsSync(path)) {
    throw new Error(`refusing to overwrite existing Epic file: ${path}`);
  }
  writeFileIfChanged(path, renderEpicTemplate(opts));
  return { path, created: true };
}

export interface RunNewSprintOptions extends SprintTemplateOptions {
  rootDir: string;
  config: EpicCreatorConfig;
}

export function runNewSprint(opts: RunNewSprintOptions): NewFileResult {
  const path = join(opts.rootDir, opts.config.root, 'sprints', `${opts.id}.md`);
  if (existsSync(path)) {
    throw new Error(`refusing to overwrite existing Sprint file: ${path}`);
  }
  writeFileIfChanged(path, renderSprintTemplate(opts));
  return { path, created: true };
}
