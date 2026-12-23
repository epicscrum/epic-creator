import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { serializeFrontmatter } from '../src/frontmatter.js';
import { runArchive } from '../src/archive.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig } from '../src/schemas.js';

const config: EpicCreatorConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });

let rootDir: string;

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function initRepo(dir: string): void {
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.email', 'builder@example.com']);
  git(dir, ['config', 'user.name', 'Builder']);
  git(dir, ['config', 'core.autocrlf', 'false']);
}

function commitAll(dir: string, message: string): void {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '--allow-empty', '-q', '-m', message]);
}

function writeEpic(dir: string, id: string, overrides: Record<string, unknown>): void {
  const epicsDir = join(dir, config.root, 'epics');
  mkdirSync(epicsDir, { recursive: true });
  const frontmatter = {
    id,
    title: `Epic ${id}`,
    priority: 'P1',
    phase: 'phase-1',
    status: 'COMPLETED',
    target_branch: `feature/${id.toLowerCase()}`,
    base_branch: 'main',
    depends_on: [],
    completed_at: '2026-01-15',
    ...overrides,
  };
  writeFileSync(join(epicsDir, `${id}.md`), serializeFrontmatter(frontmatter as never));
}

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-archive-'));
  initRepo(rootDir);
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

describe('runArchive', () => {
  it('refuses when the git index is dirty', () => {
    commitAll(rootDir, 'init');
    writeFileSync(join(rootDir, 'dirty.txt'), 'uncommitted');

    expect(() => runArchive({ rootDir, config, before: '2026-06-01' })).toThrow(/git index is dirty/);
  });

  it('refuses when core.autocrlf is true and .gitattributes is missing eol=lf', () => {
    git(rootDir, ['config', 'core.autocrlf', 'true']);
    commitAll(rootDir, 'init');

    expect(() => runArchive({ rootDir, config, before: '2026-06-01' })).toThrow(/core.autocrlf/);
  });

  it('proceeds when core.autocrlf is true but .gitattributes declares eol=lf', () => {
    git(rootDir, ['config', 'core.autocrlf', 'true']);
    writeFileSync(join(rootDir, '.gitattributes'), '* text=auto eol=lf\n');
    commitAll(rootDir, 'init');

    const result = runArchive({ rootDir, config, before: '2026-06-01' });
    expect(result.dryRun).toBe(false);
  });

  it('moves COMPLETED Epics older than the cutoff into archive/ via git mv and appends a ledger row', () => {
    writeEpic(rootDir, 'EPIC-OLD', { completed_at: '2026-01-15' });
    writeEpic(rootDir, 'EPIC-NEW', { completed_at: '2026-05-15' });
    commitAll(rootDir, 'add epics');

    const result = runArchive({ rootDir, config, before: '2026-02-01' });

    expect(result.archived).toEqual(['EPIC-OLD']);
    expect(existsSync(join(rootDir, config.root, 'epics', 'EPIC-OLD.md'))).toBe(false);
    expect(existsSync(join(rootDir, config.root, 'archive', 'EPIC-OLD.md'))).toBe(true);
    expect(existsSync(join(rootDir, config.root, 'epics', 'EPIC-NEW.md'))).toBe(true);

    const ledger = readFileSync(join(rootDir, config.root, 'archive', '00-EPIC-archive.md'), 'utf8');
    expect(ledger).toContain('EPIC-OLD');
    expect(ledger).not.toContain('EPIC-NEW');
  });

  it('does not move or write anything in dryRun mode', () => {
    writeEpic(rootDir, 'EPIC-OLD', { completed_at: '2026-01-15' });
    commitAll(rootDir, 'add epic');

    const result = runArchive({ rootDir, config, before: '2026-02-01', dryRun: true });

    expect(result.archived).toEqual(['EPIC-OLD']);
    expect(result.dryRun).toBe(true);
    expect(existsSync(join(rootDir, config.root, 'epics', 'EPIC-OLD.md'))).toBe(true);
    expect(existsSync(join(rootDir, config.root, 'archive', 'EPIC-OLD.md'))).toBe(false);
  });
});
