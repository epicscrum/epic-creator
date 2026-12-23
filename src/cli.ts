#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { upsertManagedBlock } from '@epicscrum/agent-framework/managed-block';
import { runArchive } from './archive.js';
import { runComplete } from './complete.js';
import { runCompile } from './compile.js';
import { runDefectAdd, runDefectBatch, runDefectList } from './defects.js';
import { runDocsAudit } from './docs-audit.js';
import { writeFileIfChanged } from './frontmatter.js';
import { runBacklogSync, runUpstream } from './github.js';
import { runBacklogCheck, runBacklogIndex } from './index-gen.js';
import { runLessonAdd, runLessonList, runLessonPromote } from './lessons.js';
import { runMigrateIndex } from './migrate-index.js';
import { EpicCreatorConfigSchema } from './schemas.js';
import type { EpicCreatorConfig } from './schemas.js';
import { runNewEpic, runNewSprint } from './templates.js';
import { runStart } from './start.js';

const PACKAGE_NAME = '@epicscrum/epic-creator';
const CONFIG_VERSION = '0.1.0';
const today = () => new Date().toISOString().slice(0, 10);

function flags(args: readonly string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith('--')) continue;
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      map.set(arg.slice(2), next);
      i += 1;
    } else {
      map.set(arg.slice(2), 'true');
    }
  }
  return map;
}

const req = (f: Map<string, string>, name: string): string => {
  const value = f.get(name);
  if (value === undefined) throw new Error(`missing required --${name}`);
  return value;
};

const csv = (f: Map<string, string>, name: string): string[] =>
  (f.get(name) ?? '').split(',').map((v) => v.trim()).filter(Boolean);

const bool = (f: Map<string, string>, name: string): boolean => f.get(name) === 'true';

function loadConfig(rootDir: string): EpicCreatorConfig {
  const path = join(rootDir, 'epic-creator.config.json');
  const raw = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { schema_version: '1.0' };
  return EpicCreatorConfigSchema.parse(raw);
}

function runInit(rootDir: string): unknown {
  const configPath = join(rootDir, 'epic-creator.config.json');
  const config = EpicCreatorConfigSchema.parse({ schema_version: '1.0' });
  const wroteConfig = writeFileIfChanged(configPath, `${JSON.stringify(config, null, 2)}\n`);

  const agentsPath = join(rootDir, 'AGENTS.md');
  const existing = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf8') : '';
  const body = upsertManagedBlock(existing, PACKAGE_NAME, CONFIG_VERSION, [
    `Managed by \`${PACKAGE_NAME}\`. Run \`epic-creator backlog check\` before every commit.`,
  ]);
  writeFileIfChanged(agentsPath, body);

  const gitattributesPath = join(rootDir, '.gitattributes');
  const hasEolLf = existsSync(gitattributesPath) && /eol=lf/.test(readFileSync(gitattributesPath, 'utf8'));
  if (!hasEolLf) {
    console.warn('warning: .gitattributes is missing an "eol=lf" rule; add one for consistent line endings');
  }
  return { configWritten: wroteConfig, agentsFile: agentsPath };
}

function runNew(kind: string, f: Map<string, string>, rootDir: string, config: EpicCreatorConfig): unknown {
  if (kind === 'epic') {
    return runNewEpic({
      rootDir, config, id: req(f, 'id'), title: req(f, 'title'),
      priority: req(f, 'priority') as 'P0' | 'P1' | 'P2' | 'P3', phase: req(f, 'phase'),
      dependsOn: csv(f, 'depends-on'), targetBranch: req(f, 'target-branch'),
      baseBranch: f.get('base-branch') ?? 'main', implementingRepo: f.get('implementing-repo'),
    });
  }
  if (kind === 'sprint') {
    return runNewSprint({
      rootDir, config, id: req(f, 'id'), title: req(f, 'title'),
      startDate: req(f, 'start-date'), targetDate: req(f, 'target-date'),
      epics: csv(f, 'epics'), goal: f.get('goal'),
    });
  }
  throw new Error(`unknown "backlog new" kind: ${kind}`);
}

function runDefect(action: string, f: Map<string, string>, rootDir: string, config: EpicCreatorConfig): unknown {
  if (action === 'add') {
    return runDefectAdd({
      rootDir, config, title: req(f, 'title'), area: req(f, 'area'),
      severity: req(f, 'severity'), fromEpic: f.get('from-epic'), today: f.get('today') ?? today(),
    });
  }
  if (action === 'list') return runDefectList({ rootDir, config, status: f.get('status') as never });
  if (action === 'batch') {
    return runDefectBatch({ rootDir, config, epicId: f.get('epic-id'), defectIds: csv(f, 'defect-ids'), title: req(f, 'title') });
  }
  throw new Error(`unknown "backlog defect" action: ${action}`);
}

function runLesson(action: string, f: Map<string, string>, rootDir: string, config: EpicCreatorConfig): unknown {
  if (action === 'add') {
    return runLessonAdd({
      rootDir, config, id: req(f, 'id'), title: req(f, 'title'), date: f.get('date') ?? today(),
      category: req(f, 'category') as never, severity: req(f, 'severity') as never, scope: req(f, 'scope') as never,
      epicId: f.get('epic-id'), taskId: f.get('task-id'), problem: f.get('problem'),
      rootCause: f.get('root-cause'), rule: f.get('rule'),
    });
  }
  if (action === 'list') return runLessonList({ rootDir, config, scope: f.get('scope') as never, unpromoted: bool(f, 'unpromoted') });
  if (action === 'promote') {
    return runLessonPromote({
      rootDir, config, lessonId: req(f, 'lesson-id'), targetRepo: req(f, 'target-repo'),
      confirmPublic: bool(f, 'confirm-public'), dryRun: bool(f, 'dry-run'),
      scratchpadDir: f.get('scratchpad-dir'), sourceRepo: f.get('source-repo'),
    });
  }
  throw new Error(`unknown "backlog lesson" action: ${action}`);
}

function runBacklog(sub: string, rest: string[], rootDir: string): unknown {
  const f = flags(rest);
  const config = loadConfig(rootDir);

  switch (sub) {
    case 'index':
      return runBacklogIndex({ rootDir, config, write: !bool(f, 'dry-run') });
    case 'check':
      return runBacklogCheck({ rootDir, config, ci: bool(f, 'ci'), today: f.get('today') ?? today() });
    case 'migrate-index':
      return runMigrateIndex({ rootDir, config, write: !bool(f, 'dry-run') });
    case 'new':
      return runNew(rest[0], f, rootDir, config);
    case 'compile':
      return runCompile({
        rootDir, config, epicId: req(f, 'epic-id'), taskId: req(f, 'task-id'),
        targetDir: f.get('target-dir'), emitFile: f.get('emit'), baseSha: f.get('base-sha'),
        allowOpenDeps: bool(f, 'allow-open-deps'),
      });
    case 'start':
      return runStart({ rootDir, config, epicId: req(f, 'epic-id'), targetDir: f.get('target-dir') });
    case 'complete':
      return runComplete({
        rootDir, config, epicId: req(f, 'epic-id'), targetDir: f.get('target-dir'),
        reportFile: f.get('report-file'), docsWaivedReason: f.get('docs-waived-reason'),
        lessonsNoneReason: f.get('lessons-none-reason'), completionRef: f.get('completion-ref'), today: f.get('today'),
      });
    case 'archive':
      return runArchive({ rootDir, config, before: f.get('before'), dryRun: bool(f, 'dry-run') });
    case 'defect':
      return runDefect(rest[0], f, rootDir, config);
    case 'lesson':
      return runLesson(rest[0], f, rootDir, config);
    case 'docs-audit':
      return runDocsAudit({
        rootDir, config, changedFiles: csv(f, 'changed-files'),
        changedCodeLines: f.get('changed-code-lines') ? Number(f.get('changed-code-lines')) : undefined,
        newFilesCount: f.get('new-files-count') ? Number(f.get('new-files-count')) : undefined,
        mode: f.get('mode'), docsWaivedReason: f.get('docs-waived-reason'), gateOverride: f.get('gate-override') as never,
      });
    case 'push':
      return runBacklogSync({ rootDir, config, direction: 'push', dryRun: bool(f, 'dry-run'), ciSkipRemote: bool(f, 'ci-skip-remote'), reconcile: bool(f, 'reconcile') });
    case 'pull':
      return runBacklogSync({ rootDir, config, direction: 'pull', dryRun: bool(f, 'dry-run'), ciSkipRemote: bool(f, 'ci-skip-remote'), reconcile: false });
    case 'upstream':
      return runUpstream({
        rootDir, pkgRepo: req(f, 'pkg-repo'), fromEpic: req(f, 'from-epic'), title: req(f, 'title'), body: req(f, 'body'),
        confirmPublic: bool(f, 'confirm-public'), dryRun: bool(f, 'dry-run'), scratchpadDir: f.get('scratchpad-dir'),
      });
    default:
      throw new Error(`unknown "backlog" subcommand: ${sub}`);
  }
}

const HELP = `epic-creator <command> [...flags]

Commands:
  init                                     write config + sync AGENTS.md managed block
  backlog index|check|migrate-index        backlog maintenance
  backlog new epic|sprint ...               scaffold an Epic or Sprint
  backlog compile|start|complete ...        Epic/TaskPacket lifecycle
  backlog archive [--before] [--dry-run]    move COMPLETED Epics into archive/
  backlog defect add|list|batch ...         backlog defects
  backlog lesson add|list|promote ...       Lessons
  backlog docs-audit ...                    docs-gate check
  backlog push|pull|upstream ...            GitHub sync
`;

export function main(argv: readonly string[], rootDir: string = process.cwd()): number {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h') {
    console.log(HELP);
    return 0;
  }

  try {
    let result: unknown;
    if (command === 'init') {
      result = runInit(rootDir);
    } else if (command === 'backlog') {
      const [sub, ...subRest] = rest;
      if (!sub || sub === '--help') {
        console.log(HELP);
        return 0;
      }
      result = runBacklog(sub, subRest, rootDir);
    } else {
      throw new Error(`unknown command: ${command}`);
    }
    console.log(JSON.stringify(result, null, 2));
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

/* c8 ignore start */
const entry = process.argv[1]?.replace(/\\/g, '/') ?? '';
if (entry.endsWith('/cli.js') || entry.endsWith('/cli.ts')) {
  process.exitCode = main(process.argv.slice(2));
}
/* c8 ignore stop */
