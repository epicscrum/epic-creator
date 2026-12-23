import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TaskPacketSchema } from '@epicscrum/agent-framework/schemas';
import type { TaskPacket } from '@epicscrum/agent-framework/schemas';
import { isPacketCommitted, writePacket } from '@epicscrum/agent-framework/tasks';
import { parseFrontmatter, writeFileIfChanged } from './frontmatter.js';
import { makeDefaultRunner } from './github.js';
import type { GhRunner } from './github.js';
import { EpicFrontmatterSchema, TaskBlockSchema } from './schemas.js';
import type { EpicCreatorConfig, EpicFrontmatter, TaskBlock } from './schemas.js';

const TASK_BLOCK_RE = /```json epic-creator:task\r?\n([\s\S]*?)\r?\n```/g;

/** Parses every fenced ```json epic-creator:task block in an Epic body into a validated TaskBlock. */
export function extractTaskBlocks(markdownBody: string): TaskBlock[] {
  const blocks: TaskBlock[] = [];
  for (const match of markdownBody.matchAll(TASK_BLOCK_RE)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(match[1]);
    } catch (err) {
      throw new Error(`invalid JSON in epic-creator:task block: ${err instanceof Error ? err.message : String(err)}`);
    }
    blocks.push(TaskBlockSchema.parse(parsed));
  }
  return blocks;
}

function readEpic(rootDir: string, config: EpicCreatorConfig, epicId: string): { epic: EpicFrontmatter; body: string } {
  const path = join(rootDir, config.root, 'epics', `${epicId}.md`);
  const raw = readFileSync(path, 'utf8');
  const { data, body } = parseFrontmatter(raw);
  return { epic: EpicFrontmatterSchema.parse(data), body };
}

function assertDependenciesCompleted(
  rootDir: string,
  config: EpicCreatorConfig,
  epic: EpicFrontmatter,
  allowOpenDeps: boolean,
): void {
  if (allowOpenDeps) return;
  for (const depId of epic.depends_on) {
    const { epic: dep } = readEpic(rootDir, config, depId);
    if (dep.status !== 'COMPLETED') {
      throw new Error(`Epic "${epic.id}" depends on "${depId}" which is "${dep.status}", not COMPLETED`);
    }
  }
}

function gitRevParseHead(cwd: string): string {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
}

function resolveBaseSha(opts: RunCompileOptions, epic: EpicFrontmatter): string {
  if (opts.baseSha) return opts.baseSha;
  if (opts.targetDir) return gitRevParseHead(opts.targetDir);
  if (opts.config.mode === 'local') return gitRevParseHead(opts.rootDir);

  if (!epic.implementing_repo) {
    throw new Error(`Epic "${epic.id}" has no implementing_repo; cannot resolve base_sha in hub mode`);
  }
  const runner = opts.runner ?? makeDefaultRunner(opts.rootDir);
  const out = runner(['api', `repos/${epic.implementing_repo}/commits/${epic.base_branch}`]);
  const parsed = JSON.parse(out) as { sha?: string };
  if (!parsed.sha) {
    throw new Error(`gh api response for ${epic.implementing_repo}@${epic.base_branch} had no sha`);
  }
  return parsed.sha;
}

export interface RunCompileOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  epicId: string;
  taskId: string;
  targetDir?: string;
  emitFile?: string;
  baseSha?: string;
  allowOpenDeps?: boolean;
  runner?: GhRunner;
}

export interface RunCompileResult {
  packet: TaskPacket;
  path?: string;
  emitted: boolean;
}

export function runCompile(opts: RunCompileOptions): RunCompileResult {
  const { epic, body } = readEpic(opts.rootDir, opts.config, opts.epicId);
  assertDependenciesCompleted(opts.rootDir, opts.config, epic, opts.allowOpenDeps ?? false);

  const block = extractTaskBlocks(body).find((b) => b.task_id === opts.taskId);

  const mode = block?.mode ?? epic.mode ?? 'solo';
  const allowedFiles = block?.allowed_files ?? epic.allowed_files;
  if (!allowedFiles || allowedFiles.length === 0) {
    throw new Error(`task "${opts.taskId}" has no matching TaskBlock and Epic "${epic.id}" has no allowed_files`);
  }
  const forbiddenTouches = block?.forbidden_touches ?? epic.forbidden_touches ?? [];
  const acceptanceCriteria =
    block?.acceptance_criteria ??
    (epic.check_ids ?? []).map((checkId) => ({
      id: checkId,
      description: `Epic-level check: ${checkId}`,
      check_id: checkId,
    }));
  if (acceptanceCriteria.length === 0) {
    throw new Error(`task "${opts.taskId}" has no matching TaskBlock and Epic "${epic.id}" has no check_ids`);
  }

  const packet = TaskPacketSchema.parse({
    schema_version: '2.0',
    task_id: opts.taskId,
    epic_id: opts.epicId,
    mode,
    base_branch: epic.base_branch,
    base_sha: resolveBaseSha(opts, epic),
    allowed_files: allowedFiles,
    forbidden_touches: forbiddenTouches,
    acceptance_criteria: acceptanceCriteria,
  });

  if (opts.emitFile) {
    writeFileIfChanged(opts.emitFile, `${JSON.stringify(packet, null, 2)}\n`);
    return { packet, path: opts.emitFile, emitted: true };
  }

  const repoDir = opts.targetDir ?? opts.rootDir;
  if (isPacketCommitted(repoDir, opts.taskId)) {
    throw new Error(`refusing to overwrite already-committed task packet for "${opts.taskId}" in ${repoDir}`);
  }
  const path = writePacket(repoDir, packet);
  return { packet, path, emitted: false };
}
