import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter, writeFileIfChanged } from './frontmatter.js';
import { runBacklogIndex } from './index-gen.js';
import { EpicFrontmatterSchema } from './schemas.js';
import type { EpicCreatorConfig, EpicFrontmatter } from './schemas.js';

function gitOutput(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args as string[], { cwd, encoding: 'utf8' });
}

function hasEolLf(rootDir: string): boolean {
  const path = join(rootDir, '.gitattributes');
  return existsSync(path) && /eol=lf/.test(readFileSync(path, 'utf8'));
}

function autocrlfIsTrue(rootDir: string): boolean {
  try {
    return gitOutput(rootDir, ['config', '--get', 'core.autocrlf']).trim() === 'true';
  } catch {
    return false;
  }
}

function defaultBefore(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

const LEDGER_HEADER = '# Epic Archive\n\n| ID | Title | Priority | Phase | Completed At |\n| --- | --- | --- | --- | --- |\n';

export interface RunArchiveOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  before?: string;
  dryRun?: boolean;
}

export interface RunArchiveResult {
  archived: string[];
  dryRun: boolean;
}

export function runArchive(opts: RunArchiveOptions): RunArchiveResult {
  const { rootDir, config } = opts;
  const dryRun = opts.dryRun ?? false;
  const before = opts.before ?? defaultBefore();

  const status = gitOutput(rootDir, ['status', '--porcelain']);
  if (status.trim() !== '') {
    throw new Error('refusing to archive: git index is dirty; commit or stash first');
  }
  if (autocrlfIsTrue(rootDir) && !hasEolLf(rootDir)) {
    throw new Error('refusing to archive: core.autocrlf is true and .gitattributes is missing eol=lf');
  }

  const epicsDir = join(rootDir, config.root, 'epics');
  const archiveDir = join(rootDir, config.root, 'archive');
  const ledgerPath = join(archiveDir, '00-EPIC-archive.md');

  const toArchive: EpicFrontmatter[] = [];
  if (existsSync(epicsDir)) {
    for (const name of readdirSync(epicsDir)) {
      if (!name.endsWith('.md') || name.startsWith('00-')) continue;
      const { data } = parseFrontmatter(readFileSync(join(epicsDir, name), 'utf8'));
      const epic = EpicFrontmatterSchema.parse(data);
      if (epic.status === 'COMPLETED' && epic.completed_at && epic.completed_at < before) {
        toArchive.push(epic);
      }
    }
  }

  const archived: string[] = [];
  if (toArchive.length > 0) {
    if (!dryRun) {
      mkdirSync(archiveDir, { recursive: true });
      for (const epic of toArchive) {
        gitOutput(rootDir, ['mv', join(epicsDir, `${epic.id}.md`), join(archiveDir, `${epic.id}.md`)]);
      }
      const existingLedger = existsSync(ledgerPath) ? readFileSync(ledgerPath, 'utf8') : LEDGER_HEADER;
      const newRows = toArchive.map((e) => `| ${e.id} | ${e.title} | ${e.priority} | ${e.phase} | ${e.completed_at} |`);
      const base = existingLedger.endsWith('\n') ? existingLedger : `${existingLedger}\n`;
      writeFileIfChanged(ledgerPath, `${base}${newRows.join('\n')}\n`);
    }
    archived.push(...toArchive.map((e) => e.id));
  }

  runBacklogIndex({ rootDir, config, write: !dryRun });

  return { archived, dryRun };
}
