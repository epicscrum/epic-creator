import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { assertNoLeaks } from './leak-guard.js';
import { parseFrontmatter, patchFrontmatterKeys, writeFileIfChanged } from './frontmatter.js';
import type { FrontmatterValue } from './frontmatter.js';
import { EpicFrontmatterSchema } from './schemas.js';
import type { EpicCreatorConfig } from './schemas.js';

export type GhRunner = (args: readonly string[]) => string;

export class GhError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode: number) {
    super(message);
    this.name = 'GhError';
    this.exitCode = exitCode;
  }
}

function defaultRunner(args: readonly string[]): string {
  return execFileSync('gh', args as string[], { encoding: 'utf8' });
}

/** Scopes the default `gh` runner to rootDir so an unqualified `gh repo view` resolves the local (source) repo. */
export function makeDefaultRunner(cwd: string): GhRunner {
  return (args) => execFileSync('gh', args as string[], { encoding: 'utf8', cwd });
}

function runGh(args: readonly string[], runner: GhRunner): string {
  try {
    return runner(args);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/ENOENT|command not found|not logged into|authentication|gh auth login/i.test(message)) {
      throw new GhError(`gh CLI unavailable or unauthenticated: ${message}`, 2);
    }
    throw new GhError(`gh CLI call failed: ${message}`, 1);
  }
}

export function idempotencyMarker(id: string): string {
  return `<!-- epic-creator:id=${id} -->`;
}

export interface IssueRef { number: number; body: string }

const LIST_LIMIT = 30;

export function findIssueByMarker(repo: string, marker: string, runner: GhRunner = defaultRunner): IssueRef | null {
  const out = runGh(
    [
      'issue', 'list', '--repo', repo, '--search', marker, '--state', 'all',
      '--json', 'number,body', '--limit', String(LIST_LIMIT),
    ],
    runner,
  );
  const issues = JSON.parse(out) as IssueRef[];
  if (issues.length >= LIST_LIMIT) {
    throw new GhError(`>= ${LIST_LIMIT} issues matched marker search; narrow the search before syncing`, 1);
  }
  return issues.find((issue) => issue.body.includes(marker)) ?? null;
}

export interface CreateOrUpdateIssueOptions {
  repo: string;
  id: string;
  title: string;
  body: string;
  dryRun: boolean;
  runner?: GhRunner;
}

export interface CreateOrUpdateIssueResult { number: number | null; created: boolean; updated: boolean; dryRun: boolean }

export function createOrUpdateIssue(opts: CreateOrUpdateIssueOptions): CreateOrUpdateIssueResult {
  const runner = opts.runner ?? defaultRunner;
  const marker = idempotencyMarker(opts.id);
  const fullBody = `${opts.body}\n\n${marker}`;
  const existing = findIssueByMarker(opts.repo, marker, runner);

  if (opts.dryRun) {
    return { number: existing?.number ?? null, created: !existing, updated: Boolean(existing), dryRun: true };
  }
  if (existing) {
    runGh(['issue', 'edit', String(existing.number), '--repo', opts.repo, '--body', fullBody], runner);
    return { number: existing.number, created: false, updated: true, dryRun: false };
  }
  const out = runGh(['issue', 'create', '--repo', opts.repo, '--title', opts.title, '--body', fullBody], runner);
  const match = out.match(/\/issues\/(\d+)/);
  return { number: match ? Number(match[1]) : null, created: true, updated: false, dryRun: false };
}

export function checkRepoIsPrivate(repo?: string, runner: GhRunner = defaultRunner): boolean {
  const args = repo ? ['repo', 'view', repo, '--json', 'isPrivate'] : ['repo', 'view', '--json', 'isPrivate'];
  const out = runGh(args, runner);
  return (JSON.parse(out) as { isPrivate: boolean }).isPrivate;
}

export interface RunUpstreamOptions {
  rootDir: string;
  pkgRepo: string;
  fromEpic: string;
  title: string;
  body: string;
  confirmPublic: boolean;
  dryRun: boolean;
  scratchpadDir?: string;
  runner?: GhRunner;
}

export function runUpstream(opts: RunUpstreamOptions): CreateOrUpdateIssueResult {
  const runner = opts.runner ?? makeDefaultRunner(opts.rootDir);
  assertNoLeaks([opts.title, opts.body]);

  if (!opts.dryRun && checkRepoIsPrivate(undefined, runner) && !opts.confirmPublic) {
    throw new GhError('source repo is private; pass confirmPublic to publish an issue upstream', 1);
  }

  const result = createOrUpdateIssue({
    repo: opts.pkgRepo,
    id: opts.fromEpic,
    title: opts.title,
    body: opts.body,
    dryRun: opts.dryRun,
    runner,
  });

  if (opts.scratchpadDir) {
    writeFileIfChanged(
      join(opts.scratchpadDir, `${opts.fromEpic}-upstream.md`),
      `# Upstream issue for ${opts.fromEpic}\n\n${idempotencyMarker(opts.fromEpic)}\n\nrepo: ${opts.pkgRepo}\nissue: ${result.number ?? 'pending'}\n`,
    );
  }

  return result;
}

interface ProjectItem {
  id: string;
  status?: string;
  content?: { body?: string };
  priority?: string;
  phase?: string;
  start_date?: string;
  target_date?: string;
  sprint_id?: string;
}

export interface RunBacklogSyncOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  direction: 'push' | 'pull';
  dryRun: boolean;
  ciSkipRemote: boolean;
  reconcile: boolean;
  runner?: GhRunner;
}

export interface RunBacklogSyncResult {
  skipped: boolean;
  exitCode: 0 | 1;
  pushed: string[];
  pulled: string[];
  reverted: string[];
}

function listEpicPaths(rootDir: string, config: EpicCreatorConfig): string[] {
  const dir = join(rootDir, config.root, 'epics');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md') && !name.startsWith('00-'))
    .map((name) => join(dir, name));
}

function findRemoteItem(items: readonly ProjectItem[], epicId: string): ProjectItem | undefined {
  const marker = idempotencyMarker(epicId);
  return items.find((item) => item.content?.body?.includes(marker));
}

export function runBacklogSync(opts: RunBacklogSyncOptions): RunBacklogSyncResult {
  const runner = opts.runner ?? makeDefaultRunner(opts.rootDir);
  const empty: RunBacklogSyncResult = { skipped: true, exitCode: 0, pushed: [], pulled: [], reverted: [] };

  if (opts.ciSkipRemote) {
    try {
      runGh(['auth', 'status'], runner);
    } catch {
      return empty;
    }
  }
  if (!opts.config.github_project) {
    return empty;
  }

  const { owner, project_number: projectNumber } = opts.config.github_project;
  const out = runGh(
    ['project', 'item-list', String(projectNumber), '--owner', owner, '--format', 'json', '--limit', String(LIST_LIMIT)],
    runner,
  );
  const items = ((JSON.parse(out) as { items?: ProjectItem[] }).items ?? []) as ProjectItem[];
  if (items.length >= LIST_LIMIT) {
    throw new GhError(`project has >= ${LIST_LIMIT} items; narrow scope before syncing`, 1);
  }

  const epicPaths = listEpicPaths(opts.rootDir, opts.config);
  const result: RunBacklogSyncResult = { skipped: false, exitCode: 0, pushed: [], pulled: [], reverted: [] };

  for (const path of epicPaths) {
    const raw = readFileSync(path, 'utf8');
    const { data } = parseFrontmatter(raw);
    const epic = EpicFrontmatterSchema.parse(data);
    const remoteItem = findRemoteItem(items, epic.id);

    if (opts.direction === 'push') {
      if (opts.reconcile && remoteItem?.status === 'Done' && epic.status !== 'COMPLETED') {
        if (!opts.dryRun) {
          runGh(['project', 'item-edit', '--id', remoteItem.id, '--status', 'In Progress'], runner);
        }
        result.reverted.push(epic.id);
        continue;
      }
      if (!opts.dryRun && remoteItem) {
        runGh(['project', 'item-edit', '--id', remoteItem.id, '--status', epic.status], runner);
      }
      result.pushed.push(epic.id);
      continue;
    }

    if (!remoteItem) continue;
    const updates: Record<string, FrontmatterValue | undefined> = {};
    if (remoteItem.priority) updates.priority = remoteItem.priority;
    if (remoteItem.phase) updates.phase = remoteItem.phase;
    if (remoteItem.start_date) updates.start_date = remoteItem.start_date;
    if (remoteItem.target_date) updates.target_date = remoteItem.target_date;
    if (remoteItem.sprint_id) updates.sprint_id = remoteItem.sprint_id;
    if (Object.keys(updates).length === 0) continue;
    if (!opts.dryRun) {
      writeFileIfChanged(path, patchFrontmatterKeys(raw, updates));
    }
    result.pulled.push(epic.id);
  }

  return result;
}
