import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runLessonAdd, runLessonList, runLessonPromote } from '../src/lessons.js';
import type { GhRunner } from '../src/github.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig } from '../src/schemas.js';

const config: EpicCreatorConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });

let rootDir: string;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-lessons-'));
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

const baseLesson = {
  id: 'LESSON-2026-01-10-flaky-test',
  title: 'Flaky test uncovered a race',
  date: '2026-01-10',
  category: 'testing' as const,
  severity: 'medium' as const,
  scope: 'repo' as const,
};

describe('runLessonAdd', () => {
  it('writes a lesson file and refreshes the lessons index', () => {
    const lesson = runLessonAdd({ rootDir, config, ...baseLesson, problem: 'Flaked under load.' });
    expect(lesson.status).toBe('active');

    const content = readFileSync(join(rootDir, config.lessons_dir, `${baseLesson.id}.md`), 'utf8');
    expect(content).toContain('Flaked under load.');

    const index = readFileSync(join(rootDir, config.lessons_dir, '00-LESSONS-index.md'), 'utf8');
    expect(index).toContain(baseLesson.id);
  });

  it('refuses to overwrite an existing lesson file', () => {
    runLessonAdd({ rootDir, config, ...baseLesson });
    expect(() => runLessonAdd({ rootDir, config, ...baseLesson })).toThrow(/refusing to overwrite/);
  });
});

describe('runLessonList', () => {
  it('filters by scope and unpromoted state', () => {
    runLessonAdd({ rootDir, config, ...baseLesson });
    runLessonAdd({
      rootDir,
      config,
      id: 'LESSON-2026-01-11-ecosystem-note',
      title: 'Ecosystem-wide note',
      date: '2026-01-11',
      category: 'architecture',
      severity: 'low',
      scope: 'ecosystem',
    });

    expect(runLessonList({ rootDir, config })).toHaveLength(2);
    expect(runLessonList({ rootDir, config, scope: 'ecosystem' })).toHaveLength(1);
    expect(runLessonList({ rootDir, config, unpromoted: true })).toHaveLength(2);
  });
});

describe('runLessonPromote', () => {
  it('throws for an unknown lesson id', () => {
    expect(() =>
      runLessonPromote({
        rootDir,
        config,
        lessonId: 'LESSON-DOES-NOT-EXIST',
        targetRepo: 'epicscrum/epic-creator',
        confirmPublic: false,
        dryRun: true,
      }),
    ).toThrow(/unknown lesson id/);
  });

  it('refuses to promote a lesson body containing a leak', () => {
    runLessonAdd({ rootDir, config, ...baseLesson, problem: 'See C:\\Users\\colin\\repo for the repro.' });
    expect(() =>
      runLessonPromote({
        rootDir,
        config,
        lessonId: baseLesson.id,
        targetRepo: 'epicscrum/epic-creator',
        confirmPublic: true,
        dryRun: true,
      }),
    ).toThrow(/leak-guard/);
  });

  it('requires confirmPublic when the source repo is private and dryRun is false', () => {
    runLessonAdd({ rootDir, config, ...baseLesson });
    const runner: GhRunner = () => JSON.stringify({ isPrivate: true });
    expect(() =>
      runLessonPromote({
        rootDir,
        config,
        lessonId: baseLesson.id,
        targetRepo: 'epicscrum/epic-creator',
        confirmPublic: false,
        dryRun: false,
        runner,
      }),
    ).toThrow(/confirmPublic/);
  });

  it('creates the upstream issue first, then patches status to promoted', () => {
    runLessonAdd({ rootDir, config, ...baseLesson });
    const calls: string[][] = [];
    const runner: GhRunner = (args) => {
      calls.push([...args]);
      if (args[0] === 'repo') return JSON.stringify({ isPrivate: false });
      if (args[0] === 'issue' && args[1] === 'list') return '[]';
      return 'https://github.com/epicscrum/epic-creator/issues/12';
    };

    const result = runLessonPromote({
      rootDir,
      config,
      lessonId: baseLesson.id,
      targetRepo: 'epicscrum/epic-creator',
      confirmPublic: true,
      dryRun: false,
      runner,
    });

    expect(result).toMatchObject({ issueNumber: 12, promotedTo: 'epicscrum/epic-creator#12' });
    const createIndex = calls.findIndex((c) => c[0] === 'issue' && c[1] === 'create');
    expect(createIndex).toBeGreaterThanOrEqual(0);

    const raw = readFileSync(join(rootDir, config.lessons_dir, `${baseLesson.id}.md`), 'utf8');
    expect(raw).toContain('status: promoted');
    expect(raw).toContain('promoted_to: epicscrum/epic-creator#12');

    const index = readFileSync(join(rootDir, config.lessons_dir, '00-LESSONS-index.md'), 'utf8');
    expect(index).toContain('promoted');
  });

  it('does not mutate the lesson file in dryRun mode', () => {
    runLessonAdd({ rootDir, config, ...baseLesson });
    const runner: GhRunner = (args) => {
      if (args[0] === 'repo') return JSON.stringify({ isPrivate: false });
      if (args[0] === 'issue' && args[1] === 'list') return '[]';
      return '';
    };

    runLessonPromote({
      rootDir,
      config,
      lessonId: baseLesson.id,
      targetRepo: 'epicscrum/epic-creator',
      confirmPublic: false,
      dryRun: true,
      runner,
    });

    const raw = readFileSync(join(rootDir, config.lessons_dir, `${baseLesson.id}.md`), 'utf8');
    expect(raw).toContain('status: active');
  });
});
