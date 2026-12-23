import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { matchGlob, runDocsAudit } from '../src/docs-audit.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig } from '../src/schemas.js';

const config: EpicCreatorConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });

let rootDir: string;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-docs-audit-'));
  mkdirSync(join(rootDir, 'src'), { recursive: true });
  mkdirSync(join(rootDir, 'docs'), { recursive: true });
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

describe('matchGlob', () => {
  it('matches ** and * segments', () => {
    expect(matchGlob('src/foo.ts', 'src/**')).toBe(true);
    expect(matchGlob('docs/README.md', 'docs/*.md')).toBe(true);
    expect(matchGlob('tests/foo.test.ts', 'src/**')).toBe(false);
  });
});

describe('runDocsAudit', () => {
  it('returns updated when no code files changed', () => {
    const result = runDocsAudit({ rootDir, config, changedFiles: ['tests/foo.test.ts'] });
    expect(result).toMatchObject({ status: 'updated', exitCode: 0 });
  });

  it('returns updated when a doc file changed alongside code', () => {
    const result = runDocsAudit({
      rootDir,
      config,
      changedFiles: ['src/foo.ts', 'docs/foo.md'],
    });
    expect(result.status).toBe('updated');
  });

  it('auto-waives a trivial solo change under warn gate', () => {
    const result = runDocsAudit({
      rootDir,
      config,
      changedFiles: ['src/foo.ts'],
      mode: 'solo',
      changedCodeLines: 10,
      newFilesCount: 0,
    });
    expect(result).toMatchObject({ status: 'waived_with_reason', exitCode: 0, reason: 'trivial' });
  });

  it('does not auto-waive a solo change over 20 lines', () => {
    const result = runDocsAudit({
      rootDir,
      config,
      changedFiles: ['src/foo.ts'],
      mode: 'solo',
      changedCodeLines: 21,
    });
    expect(result.status).toBe('missing');
  });

  it('accepts an explicit docsWaivedReason of at least 20 chars', () => {
    const result = runDocsAudit({
      rootDir,
      config,
      changedFiles: ['src/foo.ts'],
      docsWaivedReason: 'internal refactor only, no public API change',
    });
    expect(result).toMatchObject({ status: 'waived_with_reason', exitCode: 0 });
  });

  it('rejects a docsWaivedReason shorter than 20 chars', () => {
    const result = runDocsAudit({
      rootDir,
      config,
      changedFiles: ['src/foo.ts'],
      docsWaivedReason: 'too short',
    });
    expect(result.status).toBe('missing');
  });

  it('exits 1 under strict gate when docs are missing', () => {
    const result = runDocsAudit({
      rootDir,
      config,
      changedFiles: ['src/foo.ts'],
      gateOverride: 'strict',
    });
    expect(result).toMatchObject({ status: 'missing', exitCode: 1 });
  });

  it('exits 0 with a warning under warn gate when docs are missing', () => {
    const result = runDocsAudit({
      rootDir,
      config,
      changedFiles: ['src/foo.ts'],
    });
    expect(result.exitCode).toBe(0);
    expect(result.warning).toBeDefined();
  });

  it('flags archifyReminder for a brand-new top-level directory with new files', () => {
    const result = runDocsAudit({
      rootDir,
      config,
      changedFiles: ['new-module/entry.ts', 'docs/foo.md'],
      newFilesCount: 1,
    });
    expect(result.archifyReminder).toBe(true);
  });

  it('never flags archifyReminder when newFilesCount is zero', () => {
    const result = runDocsAudit({
      rootDir,
      config,
      changedFiles: ['new-module/entry.ts', 'docs/foo.md'],
      newFilesCount: 0,
    });
    expect(result.archifyReminder).toBe(false);
  });
});
