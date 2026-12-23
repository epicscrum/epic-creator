import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseDefectsFile, runDefectAdd, runDefectBatch, runDefectList } from '../src/defects.js';
import { EpicCreatorConfigSchema } from '../src/schemas.js';
import type { EpicCreatorConfig } from '../src/schemas.js';

const config: EpicCreatorConfig = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });

let rootDir: string;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'epic-creator-defects-'));
});

afterEach(() => {
  rmSync(rootDir, { recursive: true, force: true });
});

describe('parseDefectsFile', () => {
  it('round-trips a Twin-File Markdown table, treating "-" cells as absent optional fields', () => {
    const raw = [
      '# Backlog Defects',
      '',
      '| ID | Title | Area | Severity | Status | From Epic | Batched In | Created At |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      '| DEF-001 | Flaky test | tests | medium | OPEN | - | - | 2026-01-10 |',
      '',
    ].join('\n');

    const records = parseDefectsFile(raw);
    expect(records).toEqual([
      {
        id: 'DEF-001',
        title: 'Flaky test',
        area: 'tests',
        severity: 'medium',
        status: 'OPEN',
        created_at: '2026-01-10',
      },
    ]);
  });
});

describe('runDefectAdd', () => {
  it('assigns sequential DEF- ids and persists them to the defects file', () => {
    const first = runDefectAdd({ rootDir, config, title: 'Bug A', area: 'cli', severity: 'low', today: '2026-01-10' });
    const second = runDefectAdd({ rootDir, config, title: 'Bug B', area: 'cli', severity: 'high', today: '2026-01-11' });

    expect(first.id).toBe('DEF-001');
    expect(second.id).toBe('DEF-002');

    const content = readFileSync(join(rootDir, config.defects_file), 'utf8');
    expect(content).toContain('DEF-001');
    expect(content).toContain('DEF-002');
  });
});

describe('runDefectList', () => {
  it('filters by status when provided', () => {
    runDefectAdd({ rootDir, config, title: 'Bug A', area: 'cli', severity: 'low', today: '2026-01-10' });
    const all = runDefectList({ rootDir, config });
    expect(all).toHaveLength(1);
    expect(runDefectList({ rootDir, config, status: 'RESOLVED' })).toHaveLength(0);
    expect(runDefectList({ rootDir, config, status: 'OPEN' })).toHaveLength(1);
  });
});

describe('runDefectBatch', () => {
  it('drafts an EPIC-VARIOUS-XXX file and marks selected defects BATCHED against it', () => {
    const a = runDefectAdd({ rootDir, config, title: 'Bug A', area: 'cli', severity: 'low', today: '2026-01-10' });
    const b = runDefectAdd({ rootDir, config, title: 'Bug B', area: 'cli', severity: 'high', today: '2026-01-11' });

    const result = runDefectBatch({ rootDir, config, defectIds: [a.id, b.id], title: 'Defect sweep' });

    expect(result.epicId).toBe('EPIC-VARIOUS-001');
    expect(result.batched).toEqual([a.id, b.id]);
    const epicContent = readFileSync(result.epicPath, 'utf8');
    expect(epicContent).toContain(a.id);
    expect(epicContent).toContain(b.id);

    const updated = runDefectList({ rootDir, config, status: 'BATCHED' });
    expect(updated.map((d) => d.id).sort()).toEqual([a.id, b.id]);
    expect(updated.every((d) => d.batched_in === 'EPIC-VARIOUS-001')).toBe(true);
  });

  it('throws on unknown defect ids and never creates a file', () => {
    expect(() =>
      runDefectBatch({ rootDir, config, defectIds: ['DEF-999'], title: 'Nope' }),
    ).toThrow(/unknown defect id/);
  });
});
