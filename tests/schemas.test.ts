import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CloseoutReasonSchema,
  DefectRecordSchema,
  EpicCreatorConfigSchema,
  EpicFrontmatterSchema,
  IsoDateOnlySchema,
  LessonFrontmatterSchema,
  RepoSlugSchema,
  SprintFrontmatterSchema,
  TaskBlockSchema,
} from '../src/schemas.js';

const rootDir = path.resolve(__dirname, '..');

describe('schemas: module conventions', () => {
  it('imports zod from the v4 subpath, never bare zod', () => {
    const source = readFileSync(path.join(rootDir, 'src/schemas.ts'), 'utf8');
    expect(source).toMatch(/from ['"]zod\/v4['"]/);
    expect(source).not.toMatch(/from ['"]zod['"]/);
  });
});

describe('IsoDateOnlySchema', () => {
  it('accepts a YYYY-MM-DD date', () => {
    expect(IsoDateOnlySchema.safeParse('2026-12-23').success).toBe(true);
  });

  it('rejects a full timestamp', () => {
    expect(IsoDateOnlySchema.safeParse('2026-12-23T10:30:00Z').success).toBe(false);
  });

  it('rejects malformed dates', () => {
    expect(IsoDateOnlySchema.safeParse('2026/12/23').success).toBe(false);
    expect(IsoDateOnlySchema.safeParse('not-a-date').success).toBe(false);
  });
});

describe('RepoSlugSchema', () => {
  it('accepts owner/repo slugs', () => {
    expect(RepoSlugSchema.safeParse('epicscrum/epic-creator').success).toBe(true);
  });

  it('rejects slugs missing the owner segment', () => {
    expect(RepoSlugSchema.safeParse('epic-creator').success).toBe(false);
  });

  it('rejects slugs with disallowed characters', () => {
    expect(RepoSlugSchema.safeParse('epic scrum/epic creator').success).toBe(false);
  });
});

describe('CloseoutReasonSchema', () => {
  it('accepts reasons with 20 or more characters', () => {
    expect(CloseoutReasonSchema.safeParse('a'.repeat(20)).success).toBe(true);
  });

  it('rejects reasons shorter than 20 characters', () => {
    expect(CloseoutReasonSchema.safeParse('too short').success).toBe(false);
  });
});

describe('EpicFrontmatterSchema', () => {
  const base = {
    id: 'EPIC-EC-001',
    title: 'Epic Creator schemas',
    priority: 'P1',
    phase: 'S2',
    status: 'IN_PROGRESS',
    target_branch: 'feature/epic-ec-001-s2-schemas',
    base_branch: 'main',
    depends_on: ['EPIC-EC-000'],
  };

  it('accepts the required-only happy path', () => {
    const result = EpicFrontmatterSchema.safeParse(base);
    expect(result.success).toBe(true);
  });

  it('accepts a fully populated optional set', () => {
    const result = EpicFrontmatterSchema.safeParse({
      ...base,
      implementing_repo: 'epicscrum/epic-creator',
      base_sha: 'a'.repeat(40),
      mode: 'dual-simple',
      allowed_files: ['src/schemas.ts'],
      forbidden_touches: ['dist/**'],
      check_ids: ['typecheck'],
      sprint_id: 'SPRINT-2026-12-launch',
      start_date: '2026-12-01',
      target_date: '2026-12-31',
      task_ids: ['EPIC-EC-001-S2-schemas'],
      completed_task_ids: ['EPIC-EC-001-S1-frontmatter'],
      completion_ref: 'abc123',
      completed_at: '2026-12-23',
      github_issue_number: 42,
      github_project_item_id: 'PVTI_abc',
      docs_updated: ['README.md'],
      docs_waived_reason: 'no public docs are affected by this change',
      lessons_ids: ['LESSON-2026-12-23-zod-v4'],
      lessons_none_reason: 'no new lessons surfaced during this task',
    });
    expect(result.success).toBe(true);
  });

  it('rejects an invalid priority', () => {
    expect(EpicFrontmatterSchema.safeParse({ ...base, priority: 'P9' }).success).toBe(false);
  });

  it('rejects an invalid status', () => {
    expect(EpicFrontmatterSchema.safeParse({ ...base, status: 'UNKNOWN' }).success).toBe(false);
  });

  it('rejects a short SHA for base_sha', () => {
    expect(EpicFrontmatterSchema.safeParse({ ...base, base_sha: 'abc123' }).success).toBe(false);
  });

  it('rejects an implementing_repo that is not an owner/repo slug', () => {
    expect(
      EpicFrontmatterSchema.safeParse({ ...base, implementing_repo: 'not-a-slug' }).success,
    ).toBe(false);
  });

  it('rejects a docs_waived_reason shorter than 20 characters', () => {
    expect(
      EpicFrontmatterSchema.safeParse({ ...base, docs_waived_reason: 'too short' }).success,
    ).toBe(false);
  });

  it('rejects unknown keys', () => {
    expect(EpicFrontmatterSchema.safeParse({ ...base, extra_key: 'nope' }).success).toBe(false);
  });
});

describe('SprintFrontmatterSchema', () => {
  const base = {
    id: 'SPRINT-2026-12-launch',
    title: 'Launch sprint',
    status: 'PLANNING',
    start_date: '2026-12-01',
    target_date: '2026-12-31',
    epics: ['EPIC-EC-001'],
  };

  it('accepts the required-only happy path', () => {
    expect(SprintFrontmatterSchema.safeParse(base).success).toBe(true);
  });

  it('rejects an id that does not match the SPRINT- pattern', () => {
    expect(SprintFrontmatterSchema.safeParse({ ...base, id: 'SPRINT-launch' }).success).toBe(
      false,
    );
  });

  it('rejects an invalid status', () => {
    expect(SprintFrontmatterSchema.safeParse({ ...base, status: 'DONE' }).success).toBe(false);
  });

  it('rejects an invalid start_date', () => {
    expect(SprintFrontmatterSchema.safeParse({ ...base, start_date: '12-01-2026' }).success).toBe(
      false,
    );
  });

  it('rejects unknown keys', () => {
    expect(SprintFrontmatterSchema.safeParse({ ...base, extra_key: 'nope' }).success).toBe(false);
  });
});

describe('LessonFrontmatterSchema', () => {
  const base = {
    id: 'LESSON-2026-12-23-zod-v4',
    title: 'Always import zod/v4',
    date: '2026-12-23',
    category: 'tooling',
    severity: 'medium',
    scope: 'repo',
    status: 'active',
  };

  it('accepts the required-only happy path', () => {
    expect(LessonFrontmatterSchema.safeParse(base).success).toBe(true);
  });

  it('rejects an id that does not match the LESSON- pattern', () => {
    expect(LessonFrontmatterSchema.safeParse({ ...base, id: 'LESSON-zod' }).success).toBe(false);
  });

  it('rejects an invalid category', () => {
    expect(LessonFrontmatterSchema.safeParse({ ...base, category: 'unknown' }).success).toBe(
      false,
    );
  });

  it('rejects an invalid severity', () => {
    expect(LessonFrontmatterSchema.safeParse({ ...base, severity: 'critical' }).success).toBe(
      false,
    );
  });

  it('rejects a malformed task_id', () => {
    expect(
      LessonFrontmatterSchema.safeParse({ ...base, task_id: 'not an id!' }).success,
    ).toBe(false);
  });
});

describe('DefectRecordSchema', () => {
  const base = {
    id: 'DEF-001',
    title: 'Scanner skips dotfiles',
    area: 'cli',
    severity: 'medium',
    status: 'OPEN',
    created_at: '2026-12-23',
  };

  it('accepts the happy path', () => {
    expect(DefectRecordSchema.safeParse(base).success).toBe(true);
  });

  it('rejects an id that does not match the DEF- pattern', () => {
    expect(DefectRecordSchema.safeParse({ ...base, id: 'DEFECT-1' }).success).toBe(false);
  });

  it('rejects an invalid status', () => {
    expect(DefectRecordSchema.safeParse({ ...base, status: 'IGNORED' }).success).toBe(false);
  });
});

describe('TaskBlockSchema', () => {
  const base = {
    task_id: 'EPIC-EC-001-S2-schemas',
    allowed_files: ['src/schemas.ts'],
    acceptance_criteria: [
      {
        id: 'AC-typecheck',
        description: 'Zod v4 schemas typecheck cleanly',
        check_id: 'typecheck',
      },
    ],
  };

  it('accepts the required-only happy path', () => {
    expect(TaskBlockSchema.safeParse(base).success).toBe(true);
  });

  it('accepts a criterion with a target_file', () => {
    const result = TaskBlockSchema.safeParse({
      ...base,
      acceptance_criteria: [{ ...base.acceptance_criteria[0], target_file: 'src/schemas.ts' }],
    });
    expect(result.success).toBe(true);
  });

  it('matches the shape used by @epicscrum/agent-framework TaskPacketSchema acceptance_criteria', () => {
    const taskPacketShapedCriteria = [
      {
        id: 'AC-test',
        description: 'Unit tests pass',
        check_id: 'test',
        target_file: 'tests/schemas.test.ts',
      },
    ];
    const result = TaskBlockSchema.safeParse({
      ...base,
      acceptance_criteria: taskPacketShapedCriteria,
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty allowed_files', () => {
    expect(TaskBlockSchema.safeParse({ ...base, allowed_files: [] }).success).toBe(false);
  });

  it('rejects empty acceptance_criteria', () => {
    expect(TaskBlockSchema.safeParse({ ...base, acceptance_criteria: [] }).success).toBe(false);
  });

  it('rejects an absolute path in allowed_files', () => {
    expect(
      TaskBlockSchema.safeParse({ ...base, allowed_files: ['/etc/passwd'] }).success,
    ).toBe(false);
  });

  it('rejects an acceptance criterion missing check_id', () => {
    expect(
      TaskBlockSchema.safeParse({
        ...base,
        acceptance_criteria: [{ id: 'AC-1', description: 'no check id' }],
      }).success,
    ).toBe(false);
  });

  it('rejects unknown keys', () => {
    expect(TaskBlockSchema.safeParse({ ...base, extra_key: 'nope' }).success).toBe(false);
  });
});

describe('EpicCreatorConfigSchema', () => {
  it('applies defaults when only schema_version is provided', () => {
    const result = EpicCreatorConfigSchema.safeParse({ schema_version: '1.0' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.mode).toBe('local');
      expect(result.data.root).toBe('.agents/docs');
      expect(result.data.defects_file).toBe('.agents/backlog-defects.md');
      expect(result.data.lessons_dir).toBe('.agents/lessons');
      expect(result.data.docs_gate).toBe('warn');
      expect(result.data.lessons_gate).toBe('warn');
      expect(result.data.docs_audit).toEqual({
        code_globs: ['src/**', 'cli*', 'package.json'],
        exclude_globs: ['tests/**', '**/package-lock.json', '.agents/**'],
        doc_globs: ['README.md', 'CHANGELOG.md', 'docs/**', '.agents/docs/**'],
      });
    }
  });

  it('accepts an explicit hub mode with a github_project', () => {
    const result = EpicCreatorConfigSchema.safeParse({
      schema_version: '1.0',
      mode: 'hub',
      docs_gate: 'strict',
      github_project: {
        owner: 'epicscrum',
        project_number: 7,
        views: { kanban: 'Kanban', roadmap: 'Roadmap' },
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects an incorrect schema_version', () => {
    expect(EpicCreatorConfigSchema.safeParse({ schema_version: '2.0' }).success).toBe(false);
  });

  it('rejects an invalid mode', () => {
    expect(
      EpicCreatorConfigSchema.safeParse({ schema_version: '1.0', mode: 'remote' }).success,
    ).toBe(false);
  });

  it('rejects a non-positive github_project.project_number', () => {
    expect(
      EpicCreatorConfigSchema.safeParse({
        schema_version: '1.0',
        github_project: { owner: 'epicscrum', project_number: 0 },
      }).success,
    ).toBe(false);
  });

  it('rejects unknown keys', () => {
    expect(
      EpicCreatorConfigSchema.safeParse({ schema_version: '1.0', extra_key: 'nope' }).success,
    ).toBe(false);
  });
});
