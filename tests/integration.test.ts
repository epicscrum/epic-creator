import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimPath, reportPath } from '@epicscrum/agent-framework/claims';
import { computeReportHash } from '@epicscrum/agent-framework/validate';
import type { LiveClaim, ReviewVerdict, ValidationReport } from '@epicscrum/agent-framework/schemas';
import { main } from '../src/cli.js';
import { runComplete } from '../src/complete.js';
import { runCompile } from '../src/compile.js';
import { runStart } from '../src/start.js';
import { serializeFrontmatter } from '../src/frontmatter.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig } from '../src/schemas.js';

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

function writeEpic(dir: string, config: EpicCreatorConfig, id: string, overrides: Record<string, unknown>, body = ''): string {
  const epicsDir = join(dir, config.root, 'epics');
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

function writeVerdictAndReport(repoDir: string, taskId: string, headSha: string): void {
  const base = {
    schema_version: '2.0' as const,
    task_id: taskId,
    head_sha: headSha,
    produced_by: { actor: 'reviewer', role: 'reviewer' as const, environment: 'local' as const },
    ok: true,
    checks: [{ id: 'typecheck', status: 'passed' as const, details: 'ok' }],
    waivers: [],
  };
  const report: ValidationReport = { ...base, report_hash: computeReportHash(base) };
  const reportFilePath = reportPath(repoDir, taskId, headSha);
  mkdirSync(join(reportFilePath, '..'), { recursive: true });
  writeFileSync(reportFilePath, JSON.stringify(report, null, 2));

  const verdict: ReviewVerdict = {
    task_id: taskId,
    reviewer: 'reviewer',
    head_sha: headSha,
    validation_report_hash: report.report_hash,
    decision: 'COMPLETED',
    notes: 'ok',
  };
  const verdictPath = join(repoDir, '.agents/a2a/artifacts', taskId, 'verdict.json');
  mkdirSync(join(verdictPath, '..'), { recursive: true });
  writeFileSync(verdictPath, JSON.stringify(verdict, null, 2));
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
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-integration-'));
  initRepo(rootDir);
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

describe('end-to-end lifecycle, local mode', () => {
  it('compiles, starts and completes an Epic in a single repo', () => {
    const config = EpicCreatorConfigSchema.parse({ schema_version: '1.0', mode: 'local' });
    const epicPath = writeEpic(
      rootDir,
      config,
      'EPIC-X',
      { task_ids: ['TASK-A'], docs_waived_reason: 'trivial change, no docs needed here', lessons_none_reason: 'nothing learned worth recording' },
      TASK_BLOCK('TASK-A'),
    );
    commitAll(rootDir, 'add epic');

    runCompile({ rootDir, config, epicId: 'EPIC-X', taskId: 'TASK-A' });
    commitAll(rootDir, 'commit packet');
    writeWorkingClaim(rootDir, 'TASK-A');

    runStart({ rootDir, config, epicId: 'EPIC-X' });
    expect(readFileSync(epicPath, 'utf8')).toContain('status: IN_PROGRESS');

    const headSha = commitAll(rootDir, 'builder work');
    writeVerdictAndReport(rootDir, 'TASK-A', headSha);

    const result = runComplete({ rootDir, config, epicId: 'EPIC-X' });
    expect(result.completedTaskIds).toEqual(['TASK-A']);
    expect(readFileSync(epicPath, 'utf8')).toContain('status: COMPLETED');
  });
});

describe('end-to-end lifecycle, hub mode with targetDir', () => {
  it('keeps the Epic in the hub repo while packets/claims live in the implementing repo', () => {
    const config = EpicCreatorConfigSchema.parse({ schema_version: '1.0', mode: 'hub' });
    const targetDir = mkdtempSync(join(tmpdir(), 'epic-creator-impl-'));
    try {
      initRepo(targetDir);
      commitAll(targetDir, 'init implementing repo');

      const epicPath = writeEpic(
        rootDir,
        config,
        'EPIC-X',
        {
          implementing_repo: 'owner/impl',
          task_ids: ['TASK-A'],
          docs_waived_reason: 'trivial change, no docs needed here',
          lessons_none_reason: 'nothing learned worth recording',
        },
        TASK_BLOCK('TASK-A'),
      );
      commitAll(rootDir, 'add epic');

      runCompile({ rootDir, config, epicId: 'EPIC-X', taskId: 'TASK-A', targetDir });
      commitAll(targetDir, 'commit packet');
      writeWorkingClaim(targetDir, 'TASK-A');

      runStart({ rootDir, config, epicId: 'EPIC-X', targetDir });
      expect(readFileSync(epicPath, 'utf8')).toContain('status: IN_PROGRESS');

      const headSha = commitAll(targetDir, 'builder work');
      writeVerdictAndReport(targetDir, 'TASK-A', headSha);

      const result = runComplete({ rootDir, config, epicId: 'EPIC-X', targetDir });
      expect(result.completedTaskIds).toEqual(['TASK-A']);
    } finally {
      rmSync(targetDir, { recursive: true, force: true });
    }
  });
});

describe('hub mode without a targetDir, fully mocked gh', () => {
  it('compiles, starts and completes using only a mocked gh runner', () => {
    const config = EpicCreatorConfigSchema.parse({ schema_version: '1.0', mode: 'hub' });
    writeEpic(
      rootDir,
      config,
      'EPIC-X',
      {
        implementing_repo: 'owner/impl',
        task_ids: ['TASK-A'],
        docs_waived_reason: 'trivial change, no docs needed here',
        lessons_none_reason: 'nothing learned worth recording',
      },
      TASK_BLOCK('TASK-A'),
    );
    commitAll(rootDir, 'add epic');

    const runner = vi.fn((args: readonly string[]) => {
      if (args[0] === 'api' && args[1].includes('/commits/main')) {
        return JSON.stringify({ sha: 'b'.repeat(40) });
      }
      if (args[0] === 'api' && args[1].includes('/contents/')) {
        return '{}';
      }
      if (args[0] === 'api' && args[1].includes('/check-runs')) {
        return JSON.stringify({ check_runs: [{ name: 'validate --ci', conclusion: 'success' }] });
      }
      throw new Error(`unexpected gh call: ${args.join(' ')}`);
    });

    const compiled = runCompile({ rootDir, config, epicId: 'EPIC-X', taskId: 'TASK-A', runner });
    expect(compiled.packet.base_sha).toBe('b'.repeat(40));

    const started = runStart({ rootDir, config, epicId: 'EPIC-X', runner });
    expect(started.taskIds).toEqual(['TASK-A']);

    const completed = runComplete({ rootDir, config, epicId: 'EPIC-X', completionRef: 'c'.repeat(40), runner });
    expect(completed.completedTaskIds).toEqual(['TASK-A']);
  });
});

describe('CLI', () => {
  it('prints help and exits 0 for --help', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const code = main(['--help'], rootDir);
      expect(code).toBe(0);
      expect(logSpy).toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
    }
  });

  it('dispatches "backlog index" and exits 0', () => {
    const config = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });
    writeFileSync(join(rootDir, 'epic-creator.config.json'), `${JSON.stringify(config, null, 2)}\n`);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const code = main(['backlog', 'index'], rootDir);
      expect(code).toBe(0);
    } finally {
      logSpy.mockRestore();
    }
  });

  it('exits 1 and prints an error for an unknown command', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const code = main(['nope'], rootDir);
      expect(code).toBe(1);
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
