import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ValidationReportSchema } from '@epicscrum/agent-framework/schemas';
import { readReport } from '@epicscrum/agent-framework/claims';
import { readVerdict } from '@epicscrum/agent-framework/tasks';
import { verifyReportForVerdict } from '@epicscrum/agent-framework/validate';
import { parseFrontmatter, patchFrontmatterKeys, writeFileIfChanged } from './frontmatter.js';
import type { FrontmatterValue } from './frontmatter.js';
import { makeDefaultRunner } from './github.js';
import type { GhRunner } from './github.js';
import { runBacklogIndex } from './index-gen.js';
import { EpicFrontmatterSchema, LessonFrontmatterSchema } from './schemas.js';
import type { EpicCreatorConfig } from './schemas.js';

function gitOutput(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args as string[], { cwd, encoding: 'utf8' }).trim();
}

function isAncestor(cwd: string, ancestor: string, ref: string): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestor, ref], { cwd });
    return true;
  } catch {
    return false;
  }
}

interface CheckRunsResponse {
  check_runs?: { name: string; conclusion: string | null }[];
}

export interface RunCompleteOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  epicId: string;
  targetDir?: string;
  reportFile?: string;
  docsWaivedReason?: string;
  lessonsNoneReason?: string;
  completionRef?: string;
  today?: string;
  runner?: GhRunner;
}

export interface RunCompleteResult {
  epicId: string;
  completedTaskIds: string[];
  completionRef: string;
}

export function runComplete(opts: RunCompleteOptions): RunCompleteResult {
  const epicPath = join(opts.rootDir, opts.config.root, 'epics', `${opts.epicId}.md`);
  const raw = readFileSync(epicPath, 'utf8');
  const { data } = parseFrontmatter(raw);
  const epic = EpicFrontmatterSchema.parse(data);
  const taskIds = epic.task_ids ?? [];
  if (taskIds.length === 0) {
    throw new Error(`Epic "${opts.epicId}" has no task_ids to complete`);
  }

  const localMode = opts.config.mode === 'local' || Boolean(opts.targetDir);
  const repoDir = opts.targetDir ?? opts.rootDir;
  let completionRef: string;
  let changedFiles: string[] = [];

  if (localMode) {
    completionRef = opts.completionRef ?? gitOutput(repoDir, ['rev-parse', 'HEAD']);
    const mergeBase = gitOutput(repoDir, ['merge-base', epic.base_branch, completionRef]);
    changedFiles = gitOutput(repoDir, ['diff', '--name-only', mergeBase, completionRef])
      .split('\n')
      .filter(Boolean);

    for (const taskId of taskIds) {
      const verdict = readVerdict(repoDir, taskId);
      if (!verdict || verdict.decision !== 'COMPLETED') {
        throw new Error(`task "${taskId}" has no COMPLETED verdict`);
      }
      const report = opts.reportFile
        ? ValidationReportSchema.parse(JSON.parse(readFileSync(opts.reportFile, 'utf8')))
        : readReport(repoDir, taskId, verdict.head_sha);
      const proof = verifyReportForVerdict(report, verdict.validation_report_hash, verdict.head_sha);
      if (!proof.ok) {
        throw new Error(`task "${taskId}" verdict is not backed by a valid report: ${proof.reason}`);
      }
      if (!isAncestor(repoDir, verdict.head_sha, completionRef)) {
        throw new Error(`task "${taskId}" head_sha ${verdict.head_sha} is not an ancestor of ${completionRef}`);
      }
    }
  } else {
    if (!opts.completionRef) {
      throw new Error('completionRef is required to verify completion in hub mode without a target dir');
    }
    if (!epic.implementing_repo) {
      throw new Error(`Epic "${opts.epicId}" has no implementing_repo; cannot verify checks in hub mode`);
    }
    completionRef = opts.completionRef;
    const runner = opts.runner ?? makeDefaultRunner(opts.rootDir);
    for (const taskId of taskIds) {
      let checkRuns: CheckRunsResponse;
      try {
        const out = runner(['api', `repos/${epic.implementing_repo}/commits/${completionRef}/check-runs`]);
        checkRuns = JSON.parse(out) as CheckRunsResponse;
      } catch (err) {
        throw new Error(
          `failed to fetch required checks for task "${taskId}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      const validateRun = checkRuns.check_runs?.find((run) => run.name.includes('validate'));
      if (!validateRun || validateRun.conclusion !== 'success') {
        throw new Error(`required "validate --ci" check has not succeeded for task "${taskId}"`);
      }
    }
  }

  const docsWaivedReason = epic.docs_waived_reason ?? opts.docsWaivedReason;
  if (epic.docs_updated && epic.docs_updated.length > 0) {
    if (localMode) {
      const missing = epic.docs_updated.filter((p) => !changedFiles.includes(p));
      if (missing.length > 0) {
        throw new Error(`docs_updated paths not found in diff: ${missing.join(', ')}`);
      }
    }
  } else if (!docsWaivedReason || docsWaivedReason.length < 20) {
    throw new Error('Epic has no docs_updated and no docs_waived_reason of at least 20 characters');
  }

  const lessonsNoneReason = epic.lessons_none_reason ?? opts.lessonsNoneReason;
  if (epic.lessons_ids && epic.lessons_ids.length > 0) {
    for (const lessonId of epic.lessons_ids) {
      const lessonPath = join(opts.rootDir, opts.config.lessons_dir, `${lessonId}.md`);
      if (!existsSync(lessonPath)) {
        throw new Error(`lesson "${lessonId}" referenced by Epic "${opts.epicId}" was not found`);
      }
      const lesson = LessonFrontmatterSchema.parse(parseFrontmatter(readFileSync(lessonPath, 'utf8')).data);
      if (lesson.epic_id !== opts.epicId) {
        throw new Error(`lesson "${lessonId}" is not associated with Epic "${opts.epicId}"`);
      }
    }
  } else if (!lessonsNoneReason || lessonsNoneReason.length < 20) {
    throw new Error('Epic has no lessons_ids and no lessons_none_reason of at least 20 characters');
  }

  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const updates: Record<string, FrontmatterValue | undefined> = {
    completed_task_ids: taskIds,
    completion_ref: completionRef,
    completed_at: today,
    status: 'COMPLETED',
  };
  if (opts.docsWaivedReason && !epic.docs_waived_reason) updates.docs_waived_reason = opts.docsWaivedReason;
  if (opts.lessonsNoneReason && !epic.lessons_none_reason) updates.lessons_none_reason = opts.lessonsNoneReason;

  writeFileIfChanged(epicPath, patchFrontmatterKeys(raw, updates));
  runBacklogIndex({ rootDir: opts.rootDir, config: opts.config, write: true });

  return { epicId: opts.epicId, completedTaskIds: taskIds, completionRef };
}
