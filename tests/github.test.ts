import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeFrontmatter } from '../src/frontmatter.js';
import {
  GhError,
  checkRepoIsPrivate,
  createOrUpdateIssue,
  findIssueByMarker,
  idempotencyMarker,
  runBacklogSync,
  runUpstream,
} from '../src/github.js';
import type { GhRunner } from '../src/github.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig, EpicFrontmatter } from '../src/schemas.js';

const config: EpicCreatorConfig = EpicCreatorConfigSchema.parse({
  schema_version: '1.0',
  github_project: { owner: 'epicscrum', project_number: 1 },
});

let rootDir: string;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-github-'));
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

function writeEpicFile(epic: EpicFrontmatter): void {
  const dir = join(rootDir, config.root, 'epics');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${epic.id}.md`), serializeFrontmatter(epic, '\nbody\n'));
}

describe('idempotencyMarker', () => {
  it('produces a stable HTML-comment marker keyed on id', () => {
    expect(idempotencyMarker('EPIC-EC-001')).toBe('<!-- epic-creator:id=EPIC-EC-001 -->');
  });
});

describe('findIssueByMarker', () => {
  it('returns null when no issue body contains the marker', () => {
    const runner: GhRunner = vi.fn(() => '[]');
    expect(findIssueByMarker('owner/repo', idempotencyMarker('X'), runner)).toBeNull();
  });

  it('returns the matching issue', () => {
    const marker = idempotencyMarker('EPIC-EC-001');
    const runner: GhRunner = vi.fn(() => JSON.stringify([{ number: 42, body: `body\n\n${marker}` }]));
    const found = findIssueByMarker('owner/repo', marker, runner);
    expect(found).toEqual({ number: 42, body: `body\n\n${marker}` });
  });

  it('throws a GhError when the result hits the pagination limit', () => {
    const marker = idempotencyMarker('X');
    const items = Array.from({ length: 30 }, (_, i) => ({ number: i, body: 'no marker here' }));
    const runner: GhRunner = vi.fn(() => JSON.stringify(items));
    expect(() => findIssueByMarker('owner/repo', marker, runner)).toThrow(GhError);
  });

  it('wraps an unauthenticated gh failure as exitCode 2', () => {
    const runner: GhRunner = vi.fn(() => {
      throw new Error('not logged into any GitHub hosts');
    });
    try {
      findIssueByMarker('owner/repo', idempotencyMarker('X'), runner);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GhError);
      expect((err as GhError).exitCode).toBe(2);
    }
  });

  it('wraps a generic gh failure as exitCode 1', () => {
    const runner: GhRunner = vi.fn(() => {
      throw new Error('API rate limit exceeded');
    });
    try {
      findIssueByMarker('owner/repo', idempotencyMarker('X'), runner);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GhError);
      expect((err as GhError).exitCode).toBe(1);
    }
  });
});

describe('createOrUpdateIssue', () => {
  it('creates a new issue with the idempotency marker when none exists', () => {
    const calls: string[][] = [];
    const runner: GhRunner = (args) => {
      calls.push([...args]);
      if (args[0] === 'issue' && args[1] === 'list') return '[]';
      return 'https://github.com/owner/repo/issues/7';
    };
    const result = createOrUpdateIssue({ repo: 'owner/repo', id: 'EPIC-EC-001', title: 'T', body: 'B', dryRun: false, runner });
    expect(result).toMatchObject({ number: 7, created: true, updated: false });
    expect(calls.some((c) => c[0] === 'issue' && c[1] === 'create')).toBe(true);
  });

  it('edits the existing issue found via the marker instead of creating a duplicate', () => {
    const marker = idempotencyMarker('EPIC-EC-001');
    const calls: string[][] = [];
    const runner: GhRunner = (args) => {
      calls.push([...args]);
      if (args[0] === 'issue' && args[1] === 'list') return JSON.stringify([{ number: 5, body: marker }]);
      return '';
    };
    const result = createOrUpdateIssue({ repo: 'owner/repo', id: 'EPIC-EC-001', title: 'T', body: 'B', dryRun: false, runner });
    expect(result).toMatchObject({ number: 5, created: false, updated: true });
    expect(calls.some((c) => c[0] === 'issue' && c[1] === 'edit')).toBe(true);
  });

  it('never calls create/edit in dryRun mode', () => {
    const runner: GhRunner = vi.fn(() => '[]');
    const result = createOrUpdateIssue({ repo: 'owner/repo', id: 'X', title: 'T', body: 'B', dryRun: true, runner });
    expect(result.dryRun).toBe(true);
    expect(runner).toHaveBeenCalledTimes(1);
  });
});

describe('checkRepoIsPrivate', () => {
  it('parses isPrivate from gh repo view JSON', () => {
    const runner: GhRunner = vi.fn(() => JSON.stringify({ isPrivate: true }));
    expect(checkRepoIsPrivate('owner/repo', runner)).toBe(true);
  });
});

describe('runUpstream', () => {
  it('throws when the source repo is private and confirmPublic is not set', () => {
    const runner: GhRunner = vi.fn(() => JSON.stringify({ isPrivate: true }));
    expect(() =>
      runUpstream({ rootDir, pkgRepo: 'owner/pkg', fromEpic: 'EPIC-EC-001', title: 'T', body: 'B', confirmPublic: false, dryRun: false, runner }),
    ).toThrow(GhError);
  });

  it('refuses to publish text containing a leak', () => {
    const runner: GhRunner = vi.fn(() => JSON.stringify({ isPrivate: false }));
    expect(() =>
      runUpstream({
        rootDir,
        pkgRepo: 'owner/pkg',
        fromEpic: 'EPIC-EC-001',
        title: 'T',
        body: 'see C:\\Users\\colin\\repo',
        confirmPublic: false,
        dryRun: false,
        runner,
      }),
    ).toThrow(/leak-guard/);
  });

  it('succeeds when confirmPublic is set for a private repo, and writes a scratchpad note', () => {
    const runner: GhRunner = (args) => {
      if (args[0] === 'repo') return JSON.stringify({ isPrivate: true });
      if (args[0] === 'issue' && args[1] === 'list') return '[]';
      return 'https://github.com/owner/pkg/issues/9';
    };
    const scratchpadDir = mkdtempSync(join(tmpdir(), 'epic-creator-scratch-'));
    try {
      const result = runUpstream({
        rootDir,
        pkgRepo: 'owner/pkg',
        fromEpic: 'EPIC-EC-001',
        title: 'T',
        body: 'B',
        confirmPublic: true,
        dryRun: false,
        scratchpadDir,
        runner,
      });
      expect(result.number).toBe(9);
      const note = readFileSync(join(scratchpadDir, 'EPIC-EC-001-upstream.md'), 'utf8');
      expect(note).toContain('issue: 9');
    } finally {
      rmSync(scratchpadDir, { recursive: true, force: true });
    }
  });
});

describe('runBacklogSync', () => {
  it('skips cleanly when ciSkipRemote is set and gh is unauthenticated', () => {
    const runner: GhRunner = () => {
      throw new Error('not logged into any GitHub hosts');
    };
    const result = runBacklogSync({ rootDir, config, direction: 'push', dryRun: false, ciSkipRemote: true, reconcile: false, runner });
    expect(result).toMatchObject({ skipped: true, exitCode: 0 });
  });

  it('skips when no github_project is configured', () => {
    const noProjectConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });
    const runner: GhRunner = vi.fn();
    const result = runBacklogSync({ rootDir, config: noProjectConfig, direction: 'push', dryRun: false, ciSkipRemote: false, reconcile: false, runner });
    expect(result.skipped).toBe(true);
    expect(runner).not.toHaveBeenCalled();
  });

  it('reverts a remote Done card lacking local COMPLETED status under reconcile', () => {
    const epic: EpicFrontmatter = {
      id: 'EPIC-EC-001',
      title: 'T',
      priority: 'P1',
      phase: 'phase-1',
      status: 'IN_PROGRESS',
      target_branch: 'feature/x',
      base_branch: 'main',
      depends_on: [],
    };
    writeEpicFile(epic);
    const marker = idempotencyMarker(epic.id);
    const calls: string[][] = [];
    const runner: GhRunner = (args) => {
      calls.push([...args]);
      if (args[0] === 'project' && args[1] === 'item-list') {
        return JSON.stringify({ items: [{ id: 'item1', status: 'Done', content: { body: marker } }] });
      }
      return '';
    };
    const result = runBacklogSync({ rootDir, config, direction: 'push', dryRun: false, ciSkipRemote: false, reconcile: true, runner });
    expect(result.reverted).toEqual(['EPIC-EC-001']);
    expect(calls.some((c) => c[0] === 'project' && c[1] === 'item-edit' && c.includes('In Progress'))).toBe(true);
  });

  it('pull imports only grooming fields and never imports COMPLETED status', () => {
    const epic: EpicFrontmatter = {
      id: 'EPIC-EC-001',
      title: 'T',
      priority: 'P1',
      phase: 'phase-1',
      status: 'IN_PROGRESS',
      target_branch: 'feature/x',
      base_branch: 'main',
      depends_on: [],
    };
    writeEpicFile(epic);
    const marker = idempotencyMarker(epic.id);
    const runner: GhRunner = (args) => {
      if (args[0] === 'project' && args[1] === 'item-list') {
        return JSON.stringify({
          items: [{ id: 'item1', status: 'Done', priority: 'P0', content: { body: marker } }],
        });
      }
      return '';
    };
    const result = runBacklogSync({ rootDir, config, direction: 'pull', dryRun: false, ciSkipRemote: false, reconcile: false, runner });
    expect(result.pulled).toEqual(['EPIC-EC-001']);

    const raw = readFileSync(join(rootDir, config.root, 'epics', 'EPIC-EC-001.md'), 'utf8');
    expect(raw).toContain('priority: P0');
    expect(raw).toContain('status: IN_PROGRESS');
    expect(raw).not.toContain('status: COMPLETED');
  });
});
