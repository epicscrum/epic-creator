import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseFrontmatter, serializeFrontmatter } from '../src/frontmatter.js';
import { parseLegacyEpicTable, runMigrateIndex } from '../src/migrate-index.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig } from '../src/schemas.js';

const config: EpicCreatorConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });

const LEGACY_PROSE = `# Legacy Epic Index

Some hand-written legacy notes above the table that must survive migration untouched.

| ID | Title | Priority | Phase | Status |
| --- | --- | --- | --- | --- |
| EPIC-FOO | Foo Title | P1 | phase-1 | DRAFT |
| EPIC-MISSING | Missing Title | P2 | phase-2 | QUEUED |
`;

let rootDir: string;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-migrate-index-'));
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

describe('parseLegacyEpicTable', () => {
  it('extracts id, title, priority, phase, and status from table rows and skips header/separator rows', () => {
    const rows = parseLegacyEpicTable(LEGACY_PROSE);
    expect(rows).toEqual([
      { id: 'EPIC-FOO', title: 'Foo Title', priority: 'P1', phase: 'phase-1', status: 'DRAFT' },
      { id: 'EPIC-MISSING', title: 'Missing Title', priority: 'P2', phase: 'phase-2', status: 'QUEUED' },
    ]);
  });
});

describe('runMigrateIndex', () => {
  function writeLegacyIndex(): void {
    mkdirSync(join(rootDir, config.root), { recursive: true });
    writeFileSync(join(rootDir, config.root, '00-EPIC-index.md'), LEGACY_PROSE);
  }

  it('patches only missing frontmatter keys on a matched Epic file, preserving existing bytes', () => {
    writeLegacyIndex();
    const epicsDir = join(rootDir, config.root, 'epics');
    mkdirSync(epicsDir, { recursive: true });
    const epicPath = join(epicsDir, 'EPIC-FOO.md');
    writeFileSync(epicPath, serializeFrontmatter({ status: 'DRAFT' }, '\n## Hand-written section\n\nkeep me\n'));

    const result = runMigrateIndex({ rootDir, config, write: true });

    expect(result.patched).toEqual([epicPath]);
    const { data, body } = parseFrontmatter(readFileSync(epicPath, 'utf8'));
    expect(data.id).toBe('EPIC-FOO');
    expect(data.title).toBe('Foo Title');
    expect(data.priority).toBe('P1');
    expect(data.phase).toBe('phase-1');
    expect(data.status).toBe('DRAFT');
    expect(body).toContain('keep me');
  });

  it('reports unmatched legacy rows without deleting them, and leaves the legacy index file untouched', () => {
    writeLegacyIndex();
    mkdirSync(join(rootDir, config.root, 'epics'), { recursive: true });

    const result = runMigrateIndex({ rootDir, config, write: true });

    expect(result.unmatched).toEqual([
      { id: 'EPIC-FOO', title: 'Foo Title', priority: 'P1', phase: 'phase-1', status: 'DRAFT' },
      { id: 'EPIC-MISSING', title: 'Missing Title', priority: 'P2', phase: 'phase-2', status: 'QUEUED' },
    ]);

    const indexContent = readFileSync(join(rootDir, config.root, '00-EPIC-index.md'), 'utf8');
    expect(indexContent).toBe(LEGACY_PROSE);
    expect(indexContent).toContain('Some hand-written legacy notes above the table');
  });

  it('is a dry run when write=false: reports patches without touching any files', () => {
    writeLegacyIndex();
    const epicsDir = join(rootDir, config.root, 'epics');
    mkdirSync(epicsDir, { recursive: true });
    const epicPath = join(epicsDir, 'EPIC-FOO.md');
    const originalContent = serializeFrontmatter({ status: 'DRAFT' }, '\nbody\n');
    writeFileSync(epicPath, originalContent);

    const result = runMigrateIndex({ rootDir, config, write: false });

    expect(result.patched).toEqual([epicPath]);
    expect(readFileSync(epicPath, 'utf8')).toBe(originalContent);
  });

  it('returns empty results when there is no legacy index file', () => {
    const result = runMigrateIndex({ rootDir, config, write: true });
    expect(result).toEqual({ patched: [], unmatched: [] });
  });
});
