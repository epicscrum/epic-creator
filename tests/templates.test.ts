import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseFrontmatter } from '../src/frontmatter.js';
import {
  renderEpicTemplate,
  renderSprintTemplate,
  runNewEpic,
  runNewSprint,
} from '../src/templates.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig } from '../src/schemas.js';

const config: EpicCreatorConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });

const epicOpts = {
  id: 'EPIC-EC-002',
  title: 'Second Epic',
  priority: 'P1' as const,
  phase: 'phase-1',
  dependsOn: [],
  targetBranch: 'feature/epic-ec-002',
  baseBranch: 'main',
};

const sprintOpts = {
  id: 'SPRINT-2026-01-first',
  title: 'First Sprint',
  startDate: '2026-01-05',
  targetDate: '2026-01-19',
  epics: ['EPIC-EC-002'],
};

const REQUIRED_HEADINGS = [
  '## Objective & User Stories',
  '## Blast Radius',
  '## Atomic Subtasks',
  '## Closeout Loops: Lessons + Docs',
  '## Binary Validation Gates',
];

let rootDir: string;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-templates-'));
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

describe('renderEpicTemplate', () => {
  it('writes valid Epic frontmatter and every required section heading', () => {
    const content = renderEpicTemplate(epicOpts);
    const { data } = parseFrontmatter(content);
    expect(data.id).toBe('EPIC-EC-002');
    expect(data.status).toBe('DRAFT');
    for (const heading of REQUIRED_HEADINGS) expect(content).toContain(heading);
  });
});

describe('renderSprintTemplate', () => {
  it('writes valid Sprint frontmatter and every required section heading', () => {
    const content = renderSprintTemplate(sprintOpts);
    const { data } = parseFrontmatter(content);
    expect(data.id).toBe('SPRINT-2026-01-first');
    expect(data.status).toBe('PLANNING');
    for (const heading of REQUIRED_HEADINGS) expect(content).toContain(heading);
  });
});

describe('runNewEpic', () => {
  it('writes a new Epic file under <root>/epics', () => {
    const result = runNewEpic({ rootDir, config, ...epicOpts });
    expect(result.created).toBe(true);
    const content = readFileSync(result.path, 'utf8');
    expect(parseFrontmatter(content).data.id).toBe('EPIC-EC-002');
  });

  it('refuses to overwrite an existing Epic file', () => {
    const result = runNewEpic({ rootDir, config, ...epicOpts });
    writeFileSync(result.path, 'already here');
    expect(() => runNewEpic({ rootDir, config, ...epicOpts })).toThrow(/refusing to overwrite/);
  });
});

describe('runNewSprint', () => {
  it('writes a new Sprint file under <root>/sprints', () => {
    const result = runNewSprint({ rootDir, config, ...sprintOpts });
    expect(result.created).toBe(true);
    const content = readFileSync(result.path, 'utf8');
    expect(parseFrontmatter(content).data.id).toBe('SPRINT-2026-01-first');
  });

  it('refuses to overwrite an existing Sprint file', () => {
    runNewSprint({ rootDir, config, ...sprintOpts });
    expect(() => runNewSprint({ rootDir, config, ...sprintOpts })).toThrow(/refusing to overwrite/);
  });
});
