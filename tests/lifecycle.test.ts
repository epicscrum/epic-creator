import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writePacket } from '@epicscrum/agent-framework/tasks';
import { claimPath, reportPath } from '@epicscrum/agent-framework/claims';
import { computeReportHash } from '@epicscrum/agent-framework/validate';
import type { LiveClaim, ReviewVerdict, TaskPacket, ValidationReport } from '@epicscrum/agent-framework/schemas';
import { extractTaskBlocks, runCompile } from '../src/compile.js';
import { runComplete } from '../src/complete.js';
import { runStart } from '../src/start.js';
import { serializeFrontmatter } from '../src/frontmatter.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig } from '../src/schemas.js';

const localConfig: EpicCreatorConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0', mode: 'local' });
const hubConfig: EpicCreatorConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0', mode: 'hub' });

let rootDir: string;

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function initRepo(dir: string): void {
  git(dir, ['init', '-q']);
  git(dir, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
  git(dir, ['config', 'user.email', 'builder@example.com']);
  git(dir, ['config', 'user.name', 'Builder']);
}

function commitAll(dir: string, message: string): string {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '--allow-empty', '-q', '-m', message]);
  return git(dir, ['rev-parse', 'HEAD']).trim();
}

function writeEpic(
  dir: string,
  id: string,
  overrides: Record<string, unknown> = {},
  body = '',
): string {
  const epicsDir = join(dir, '.agents/docs/epics');
  mkdirSync(epicsDir, { recursive: true });
  const frontmatter = {
    id,
    title: `Epic ${id}`,
    priority: 'P1',
    phase: 'phase-1',
    status: 'DRAFT',
    target_branch: `feature/${id.toLowerCase()}`,
    base_branch: 'main',
    depends_on: [],
    ...overrides,
  };
  const path = join(epicsDir, `${id}.md`);
  writeFileSync(path, serializeFrontmatter(frontmatter as never, body));
  return path;
}

const TASK_BLOCK = (taskId: string): string => `
\`\`\`json epic-creator:task
${JSON.stringify({
  task_id: taskId,
  allowed_files: ['src/foo.ts'],
  acceptance_criteria: [{ id: 'AC-1', description: 'does the thing', check_id: 'typecheck' }],
})}
\`\`\`
`;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-lifecycle-'));
  initRepo(rootDir);
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

describe('extractTaskBlocks', () => {
  it('parses multiple fenced epic-creator:task blocks', () => {
    const body = `${TASK_BLOCK('TASK-A')}\n${TASK_BLOCK('TASK-B')}`;
    const blocks = extractTaskBlocks(body);
    expect(blocks.map((b) => b.task_id)).toEqual(['TASK-A', 'TASK-B']);
  });

  it('returns an empty array when there are no task blocks', () => {
    expect(extractTaskBlocks('# just prose')).toEqual([]);
  });
});

describe('runCompile', () => {
  it('builds a schema-valid packet from a matching TaskBlock and writes it uncommitted', () => {
    writeEpic(rootDir, 'EPIC-X', {}, TASK_BLOCK('TASK-A'));
    commitAll(rootDir, 'add epic');

    const result = runCompile({ rootDir, config: localConfig, epicId: 'EPIC-X', taskId: 'TASK-A' });
    expect(result.packet.task_id).toBe('TASK-A');
    expect(result.packet.allowed_files).toEqual(['src/foo.ts']);
    expect(result.emitted).toBe(false);
  });

  it('refuses to compile when a dependency Epic is not COMPLETED', () => {
    writeEpic(rootDir, 'EPIC-DEP', { status: 'DRAFT' });
    writeEpic(rootDir, 'EPIC-X', { depends_on: ['EPIC-DEP'] }, TASK_BLOCK('TASK-A'));
    commitAll(rootDir, 'add epics');

    expect(() => runCompile({ rootDir, config: localConfig, epicId: 'EPIC-X', taskId: 'TASK-A' })).toThrow(/EPIC-DEP/);
  });

  it('allows an open dependency when allowOpenDeps is set', () => {
    writeEpic(rootDir, 'EPIC-DEP', { status: 'DRAFT' });
    writeEpic(rootDir, 'EPIC-X', { depends_on: ['EPIC-DEP'] }, TASK_BLOCK('TASK-A'));
    commitAll(rootDir, 'add epics');

    const result = runCompile({
      rootDir,
      config: localConfig,
      epicId: 'EPIC-X',
      taskId: 'TASK-A',
      allowOpenDeps: true,
    });
    expect(result.packet.task_id).toBe('TASK-A');
  });

  it('writes to a target-dir repo instead of rootDir when targetDir is given', () => {
    const targetDir = mkdtempSync(join(tmpdir(), 'epic-creator-target-'));
    try {
      initRepo(targetDir);
      commitAll(targetDir, 'init target');
      writeEpic(rootDir, 'EPIC-X', {}, TASK_BLOCK('TASK-A'));
      commitAll(rootDir, 'add epic');

      runCompile({ rootDir, config: localConfig, epicId: 'EPIC-X', taskId: 'TASK-A', targetDir });
      const packetPath = join(targetDir, '.agents/a2a/tasks/TASK-A.json');
      expect(JSON.parse(readFileSync(packetPath, 'utf8')).task_id).toBe('TASK-A');
    } finally {
      rmSync(targetDir, { recursive: true, force: true });
    }
  });

  it('emits to a file instead of writing a packet when emitFile is given', () => {
    writeEpic(rootDir, 'EPIC-X', {}, TASK_BLOCK('TASK-A'));
    commitAll(rootDir, 'add epic');
    const emitFile = join(rootDir, 'out.json');

    const result = runCompile({ rootDir, config: localConfig, epicId: 'EPIC-X', taskId: 'TASK-A', emitFile });
    expect(result.emitted).toBe(true);
    expect((JSON.parse(readFileSync(emitFile, 'utf8')) as TaskPacket).task_id).toBe('TASK-A');
  });

  it('resolves base_sha for hub mode without a targetDir via the gh runner', () => {
    writeEpic(rootDir, 'EPIC-X', { implementing_repo: 'owner/impl' }, TASK_BLOCK('TASK-A'));
    commitAll(rootDir, 'add epic');

    const result = runCompile({
      rootDir,
      config: hubConfig,
      epicId: 'EPIC-X',
      taskId: 'TASK-A',
      runner: () => JSON.stringify({ sha: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef' }),
    });
    expect(result.packet.base_sha).toBe('deadbeefdeadbeefdeadbeefdeadbeefdeadbeef');
  });
});

describe('runStart', () => {
  function writeWorkingClaim(repoDir: string, taskId: string): void {
    const claim: LiveClaim = {
      task_id: taskId,
      state: 'WORKING',
      claimed_by: 'builder',
      claimed_at: new Date().toISOString(),
      lease_expires_at: new Date(Date.now() + 60_000).toISOString(),
      renewed_count: 0,
      retry_count: 0,
      max_retries: 2,
      failure_signatures: [],
    };
    const path = claimPath(repoDir, taskId);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, JSON.stringify(claim, null, 2));
  }

  it('marks the Epic IN_PROGRESS once a committed packet has a WORKING lease', () => {
    const epicPath = writeEpic(rootDir, 'EPIC-X', { task_ids: ['TASK-A'] });
    writePacket(rootDir, {
      schema_version: '2.0',
      task_id: 'TASK-A',
      mode: 'solo',
      base_branch: 'main',
      base_sha: 'a'.repeat(40),
      allowed_files: ['src/foo.ts'],
      forbidden_touches: [],
      acceptance_criteria: [{ id: 'AC-1', description: 'd', check_id: 'typecheck' }],
    });
    commitAll(rootDir, 'add epic + packet');
    writeWorkingClaim(rootDir, 'TASK-A');

    const result = runStart({ rootDir, config: localConfig, epicId: 'EPIC-X' });
    expect(result.taskIds).toEqual(['TASK-A']);
    expect(readFileSync(epicPath, 'utf8')).toContain('status: IN_PROGRESS');
  });

  it('refuses when the task packet is not committed', () => {
    writeEpic(rootDir, 'EPIC-X', { task_ids: ['TASK-A'] });
    commitAll(rootDir, 'add epic');

    expect(() => runStart({ rootDir, config: localConfig, epicId: 'EPIC-X' })).toThrow(/not committed/);
  });

  it('verifies packet existence via gh api in hub mode without a targetDir', () => {
    writeEpic(rootDir, 'EPIC-X', { implementing_repo: 'owner/impl', task_ids: ['TASK-A'] });
    commitAll(rootDir, 'add epic');

    expect(() =>
      runStart({
        rootDir,
        config: hubConfig,
        epicId: 'EPIC-X',
        runner: () => {
          throw new Error('404 not found');
        },
      }),
    ).toThrow(/not committed/);

    const result = runStart({ rootDir, config: hubConfig, epicId: 'EPIC-X', runner: () => '{}' });
    expect(result.taskIds).toEqual(['TASK-A']);
  });
});

describe('runComplete', () => {
  function makeReport(taskId: string, headSha: string): ValidationReport {
    const base = {
      schema_version: '2.0' as const,
      task_id: taskId,
      head_sha: headSha,
      produced_by: { actor: 'reviewer', role: 'reviewer' as const, environment: 'local' as const },
      ok: true,
      checks: [{ id: 'typecheck', status: 'passed' as const, details: 'ok' }],
      waivers: [],
    };
    return { ...base, report_hash: computeReportHash(base) };
  }

  function writeVerdictAndReport(repoDir: string, taskId: string, headSha: string): void {
    const report = makeReport(taskId, headSha);
    const reportFilePath = reportPath(repoDir, taskId, headSha);
    mkdirSync(join(reportFilePath, '..'), { recursive: true });
    writeFileSync(reportFilePath, JSON.stringify(report, null, 2));

    const verdict: ReviewVerdict = {
      task_id: taskId,
      reviewer: 'reviewer',
      head_sha: headSha,
      validation_report_hash: report.report_hash,
      decision: 'COMPLETED',
      notes: 'looks good',
    };
    const verdictPath = join(repoDir, '.agents/a2a/artifacts', taskId, 'verdict.json');
    mkdirSync(join(verdictPath, '..'), { recursive: true });
    writeFileSync(verdictPath, JSON.stringify(verdict, null, 2));
  }

  it('completes once every task_id has a COMPLETED verdict backed by a valid report', () => {
    const epicPath = writeEpic(rootDir, 'EPIC-X', {
      task_ids: ['TASK-A'],
      docs_waived_reason: 'trivial change, no docs needed here',
      lessons_none_reason: 'nothing new learned on this task',
    });
    const headSha = commitAll(rootDir, 'add epic');
    writeVerdictAndReport(rootDir, 'TASK-A', headSha);

    const result = runComplete({ rootDir, config: localConfig, epicId: 'EPIC-X' });
    expect(result.completedTaskIds).toEqual(['TASK-A']);
    expect(readFileSync(epicPath, 'utf8')).toContain('status: COMPLETED');
  });

  it('refuses a verdict that cites a report which was never saved (bare verdict.json)', () => {
    writeEpic(rootDir, 'EPIC-X', {
      task_ids: ['TASK-A'],
      docs_waived_reason: 'trivial change, no docs needed here',
      lessons_none_reason: 'nothing new learned on this task',
    });
    const headSha = commitAll(rootDir, 'add epic');

    const verdict: ReviewVerdict = {
      task_id: 'TASK-A',
      reviewer: 'reviewer',
      head_sha: headSha,
      validation_report_hash: 'f'.repeat(64),
      decision: 'COMPLETED',
      notes: 'trust me',
    };
    const verdictPath = join(rootDir, '.agents/a2a/artifacts/TASK-A/verdict.json');
    mkdirSync(join(verdictPath, '..'), { recursive: true });
    writeFileSync(verdictPath, JSON.stringify(verdict, null, 2));

    expect(() => runComplete({ rootDir, config: localConfig, epicId: 'EPIC-X' })).toThrow(/not backed by a valid report/);
  });

  it('requires every task_id to be verified, not just the first one', () => {
    writeEpic(rootDir, 'EPIC-X', {
      task_ids: ['TASK-A', 'TASK-B'],
      docs_waived_reason: 'trivial change, no docs needed here',
      lessons_none_reason: 'nothing new learned on this task',
    });
    const headSha = commitAll(rootDir, 'add epic');
    writeVerdictAndReport(rootDir, 'TASK-A', headSha);

    expect(() => runComplete({ rootDir, config: localConfig, epicId: 'EPIC-X' })).toThrow(/TASK-B/);
  });

  it('requires a docs waiver or lessons waiver of at least 20 characters when none are recorded', () => {
    writeEpic(rootDir, 'EPIC-X', { task_ids: ['TASK-A'] });
    const headSha = commitAll(rootDir, 'add epic');
    writeVerdictAndReport(rootDir, 'TASK-A', headSha);

    expect(() => runComplete({ rootDir, config: localConfig, epicId: 'EPIC-X' })).toThrow(/docs_waived_reason/);
  });

  it('verifies the implementing repo required check run in hub mode without a targetDir', () => {
    writeEpic(rootDir, 'EPIC-X', {
      implementing_repo: 'owner/impl',
      task_ids: ['TASK-A'],
      docs_waived_reason: 'trivial change, no docs needed here',
      lessons_none_reason: 'nothing new learned on this task',
    });
    commitAll(rootDir, 'add epic');

    expect(() =>
      runComplete({
        rootDir,
        config: hubConfig,
        epicId: 'EPIC-X',
        completionRef: 'a'.repeat(40),
        runner: () => JSON.stringify({ check_runs: [{ name: 'validate --ci', conclusion: 'failure' }] }),
      }),
    ).toThrow(/required "validate --ci"/);

    const result = runComplete({
      rootDir,
      config: hubConfig,
      epicId: 'EPIC-X',
      completionRef: 'a'.repeat(40),
      runner: () => JSON.stringify({ check_runs: [{ name: 'validate --ci', conclusion: 'success' }] }),
    });
    expect(result.completedTaskIds).toEqual(['TASK-A']);
  });

  it('fails closed when the gh api call errors in hub mode', () => {
    writeEpic(rootDir, 'EPIC-X', {
      implementing_repo: 'owner/impl',
      task_ids: ['TASK-A'],
      docs_waived_reason: 'trivial change, no docs needed here',
      lessons_none_reason: 'nothing new learned on this task',
    });
    commitAll(rootDir, 'add epic');

    expect(() =>
      runComplete({
        rootDir,
        config: hubConfig,
        epicId: 'EPIC-X',
        completionRef: 'a'.repeat(40),
        runner: () => {
          throw new Error('network error');
        },
      }),
    ).toThrow(/failed to fetch required checks/);
  });
});
