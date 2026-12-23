import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { DocsAuditConfig, EpicCreatorConfig, GateMode } from './schemas.js';

function globToRegex(pattern: string): RegExp {
  const norm = pattern.replace(/\\/g, '/');
  let re = '^';
  for (let i = 0; i < norm.length; i += 1) {
    const ch = norm[i];
    if (ch === '*') {
      if (norm[i + 1] === '*') {
        if (norm[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else {
        re += '[^/]*';
      }
    } else if (ch === '?') {
      re += '[^/]';
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      re += `\\${ch}`;
    } else {
      re += ch;
    }
  }
  return new RegExp(`${re}$`);
}

function matchesAny(filePath: string, patterns: readonly string[]): boolean {
  const norm = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  return patterns.some((pattern) => globToRegex(pattern).test(norm));
}

/** Matches a repo-relative path against a glob pattern (`**`, `*`, `?`). */
export function matchGlob(filePath: string, pattern: string): boolean {
  return matchesAny(filePath, [pattern]);
}

export interface RunDocsAuditOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  changedFiles: readonly string[];
  changedCodeLines?: number;
  newFilesCount?: number;
  mode?: string;
  docsWaivedReason?: string;
  gateOverride?: GateMode;
}

export type DocsAuditStatus = 'updated' | 'waived_with_reason' | 'missing';

export interface RunDocsAuditResult {
  status: DocsAuditStatus;
  exitCode: 0 | 1;
  reason?: string;
  archifyReminder: boolean;
  warning?: string;
}

function isCodeFile(file: string, config: DocsAuditConfig): boolean {
  return matchesAny(file, config.code_globs) && !matchesAny(file, config.exclude_globs);
}

function isDocFile(file: string, config: DocsAuditConfig): boolean {
  return matchesAny(file, config.doc_globs);
}

/** Advisory-only: flags a brand-new top-level directory so the author remembers to diagram it. */
function hasNewTopLevelModule(rootDir: string, changedFiles: readonly string[]): boolean {
  for (const file of changedFiles) {
    const [first] = file.split(/[\\/]/);
    if (!first || first === '.') continue;
    if (!existsSync(join(rootDir, first))) return true;
  }
  return false;
}

export function runDocsAudit(opts: RunDocsAuditOptions): RunDocsAuditResult {
  const { config, changedFiles } = opts;
  const effectiveGate: GateMode = opts.gateOverride ?? config.docs_gate;
  const codeFiles = changedFiles.filter((file) => isCodeFile(file, config.docs_audit));
  const docFiles = changedFiles.filter((file) => isDocFile(file, config.docs_audit));
  const archifyReminder =
    (opts.newFilesCount ?? 0) > 0 && hasNewTopLevelModule(opts.rootDir, changedFiles);

  if (codeFiles.length === 0 || docFiles.length > 0) {
    return { status: 'updated', exitCode: 0, archifyReminder };
  }

  if (
    opts.mode === 'solo' &&
    (opts.changedCodeLines ?? Infinity) <= 20 &&
    (opts.newFilesCount ?? 0) === 0 &&
    effectiveGate === 'warn'
  ) {
    return { status: 'waived_with_reason', exitCode: 0, reason: 'trivial', archifyReminder };
  }

  if (opts.docsWaivedReason && opts.docsWaivedReason.length >= 20) {
    return { status: 'waived_with_reason', exitCode: 0, reason: opts.docsWaivedReason, archifyReminder };
  }

  if (effectiveGate === 'strict') {
    return { status: 'missing', exitCode: 1, archifyReminder };
  }
  return {
    status: 'missing',
    exitCode: 0,
    archifyReminder,
    warning: 'code changed without a matching docs update; gate is in warn mode',
  };
}
