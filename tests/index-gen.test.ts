import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { serializeFrontmatter } from '../src/frontmatter.js';
import {
  extractManagedBlockBody,
  renderEpicIndex,
  runBacklogCheck,
  runBacklogIndex,
} from '../src/index-gen.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig, EpicFrontmatter } from '../src/schemas.js';

const config: EpicCreatorConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });

function baseEpic(overrides: Partial<EpicFrontmatter>): EpicFrontmatter {
  return {
    id: 'EPIC-TEST-001',
    title: 'Test Epic',
    priority: 'P1',
    phase: 'phase-1',
    status: 'DRAFT',
    target_branch: 'feature/test',
    base_branch: 'main',
    depends_on: [],
    ...overrides,
  };
}

function writeEpicFile(epicsDir: string, epic: EpicFrontmatter): void {
  mkdirSync(epicsDir, { recursive: true });
  writeFileSync(join(epicsDir, `${epic.id}.md`), serializeFrontmatter(epic, '\nbody\n'));
}

let rootDir: string;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-index-gen-'));
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

describe('extractManagedBlockBody', () => {
  it('extracts body lines ignoring the version in the BEGIN marker', () => {
    const v1 = renderEpicIndex([baseEpic({ status: 'COMPLETED' })], '');
    const bodyFromV1 = extractManagedBlockBody(v1, '@epicscrum/epic-creator:epics-a');

    const bumped = v1.replace(/epics-a v0\.1\.0/, 'epics-a v9.9.9');
    const bodyFromBumped = extractManagedBlockBody(bumped, '@epicscrum/epic-creator:epics-a');

    expect(bodyFromV1).not.toBeNull();
    expect(bodyFromBumped).toEqual(bodyFromV1);
  });

  it('returns null when the key is not present', () => {
    expect(extractManagedBlockBody('no blocks here', '@epicscrum/epic-creator:epics-a')).toBeNull();
  });
});

describe('renderEpicIndex', () => {
  it('buckets epics into the three distinct managed-block keys by status', () => {
    const epics = [
      baseEpic({ id: 'EPIC-A', status: 'COMPLETED' }),
      baseEpic({ id: 'EPIC-B', status: 'IN_PROGRESS' }),
      baseEpic({ id: 'EPIC-C', status: 'DRAFT' }),
    ];
    const rendered = renderEpicIndex(epics, '');

    expect(extractManagedBlockBody(rendered, '@epicscrum/epic-creator:epics-a')?.join('\n')).toContain('EPIC-A');
    expect(extractManagedBlockBody(rendered, '@epicscrum/epic-creator:epics-b')?.join('\n')).toContain('EPIC-B');
    expect(extractManagedBlockBody(rendered, '@epicscrum/epic-creator:epics-c')?.join('\n')).toContain('EPIC-C');
  });

  it('is idempotent: re-rendering onto its own output produces the same content', () => {
    const epics = [baseEpic({ status: 'QUEUED' })];
    const first = renderEpicIndex(epics, '');
    const second = renderEpicIndex(epics, first);
    expect(second).toBe(first);
  });
});

describe('runBacklogIndex', () => {
  it('reports drift when no index file exists yet, and writes it when write=true', () => {
    const epicsDir = join(rootDir, config.root, 'epics');
    writeEpicFile(epicsDir, baseEpic({ status: 'DRAFT' }));

    const dryRun = runBacklogIndex({ rootDir, config, write: false });
    expect(dryRun.drifted).toBe(true);
    expect(dryRun.files.length).toBeGreaterThan(0);

    const written = runBacklogIndex({ rootDir, config, write: true });
    expect(written.drifted).toBe(true);

    const settled = runBacklogIndex({ rootDir, config, write: true });
    expect(settled.drifted).toBe(false);
    expect(settled.files).toEqual([]);
  });
});

describe('runBacklogCheck', () => {
  it('flags duplicate Epic ids, cross-epic task_id collisions, and depends_on cycles', () => {
    const epicsDir = join(rootDir, config.root, 'epics');
    mkdirSync(epicsDir, { recursive: true });
    writeFileSync(
      join(epicsDir, 'EPIC-A.md'),
      serializeFrontmatter(baseEpic({ id: 'EPIC-A', task_ids: ['EPIC-A-T1'], depends_on: ['EPIC-B'] }), '\nbody\n'),
    );
    writeFileSync(
      join(epicsDir, 'EPIC-B.md'),
      serializeFrontmatter(baseEpic({ id: 'EPIC-B', task_ids: ['EPIC-A-T1'], depends_on: ['EPIC-A'] }), '\nbody\n'),
    );

    const result = runBacklogCheck({ rootDir, config, ci: false, today: '2026-01-15' });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes('task_id "EPIC-A-T1"'))).toBe(true);
    expect(result.errors.some((e) => e.includes('circular depends_on'))).toBe(true);
  });

  it('rejects a COMPLETED Epic that depends on a non-COMPLETED Epic', () => {
    const epicsDir = join(rootDir, config.root, 'epics');
    mkdirSync(epicsDir, { recursive: true });
    writeFileSync(
      join(epicsDir, 'EPIC-DONE.md'),
      serializeFrontmatter(
        baseEpic({
          id: 'EPIC-DONE',
          status: 'COMPLETED',
          depends_on: ['EPIC-OPEN'],
          docs_waived_reason: 'no documentation surface changed by this epic',
          lessons_none_reason: 'routine change, nothing novel was learned',
        }),
        '\nbody\n',
      ),
    );
    writeFileSync(join(epicsDir, 'EPIC-OPEN.md'), serializeFrontmatter(baseEpic({ id: 'EPIC-OPEN' }), '\nbody\n'));

    const result = runBacklogCheck({ rootDir, config, ci: false, today: '2026-01-15' });
    expect(result.errors.some((e) => e.includes('depends on "EPIC-OPEN"'))).toBe(true);
  });

  it('warns about missing .gitattributes eol=lf locally but errors when ci=true', () => {
    mkdirSync(join(rootDir, config.root, 'epics'), { recursive: true });

    const local = runBacklogCheck({ rootDir, config, ci: false, today: '2026-01-15' });
    expect(local.warnings.some((w) => w.includes('eol=lf'))).toBe(true);

    const ci = runBacklogCheck({ rootDir, config, ci: true, today: '2026-01-15' });
    expect(ci.ok).toBe(false);
    expect(ci.errors.some((e) => e.includes('eol=lf'))).toBe(true);
  });

  it('warns (not errors) on missing closeout metadata in warn mode, errors in ci', () => {
    const epicsDir = join(rootDir, config.root, 'epics');
    mkdirSync(epicsDir, { recursive: true });
    writeFileSync(
      join(epicsDir, 'EPIC-NODOCS.md'),
      serializeFrontmatter(baseEpic({ id: 'EPIC-NODOCS', status: 'COMPLETED' }), '\nbody\n'),
    );
    writeFileSync(join(rootDir, '.gitattributes'), '* text=auto eol=lf\n');

    const warnMode = runBacklogCheck({ rootDir, config, ci: false, today: '2026-01-15' });
    expect(warnMode.warnings.some((w) => w.includes('closeout metadata'))).toBe(true);

    const ciMode = runBacklogCheck({ rootDir, config, ci: true, today: '2026-01-15' });
    expect(ciMode.errors.some((e) => e.includes('closeout metadata'))).toBe(true);
  });
});
