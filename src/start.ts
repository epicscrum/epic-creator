import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readClaim } from '@epicscrum/agent-framework/claims';
import { isPacketCommitted, packetRelPath } from '@epicscrum/agent-framework/tasks';
import { parseFrontmatter, patchFrontmatterKeys, writeFileIfChanged } from './frontmatter.js';
import { makeDefaultRunner } from './github.js';
import type { GhRunner } from './github.js';
import { runBacklogIndex } from './index-gen.js';
import { EpicFrontmatterSchema } from './schemas.js';
import type { EpicCreatorConfig } from './schemas.js';

export interface RunStartOptions {
  rootDir: string;
  config: EpicCreatorConfig;
  epicId: string;
  targetDir?: string;
  runner?: GhRunner;
}

export interface RunStartResult {
  epicId: string;
  taskIds: string[];
}

export function runStart(opts: RunStartOptions): RunStartResult {
  const epicPath = join(opts.rootDir, opts.config.root, 'epics', `${opts.epicId}.md`);
  const raw = readFileSync(epicPath, 'utf8');
  const { data } = parseFrontmatter(raw);
  const epic = EpicFrontmatterSchema.parse(data);
  const taskIds = epic.task_ids ?? [];
  if (taskIds.length === 0) {
    throw new Error(`Epic "${opts.epicId}" has no task_ids to start`);
  }

  if (opts.config.mode === 'local' || opts.targetDir) {
    const repoDir = opts.targetDir ?? opts.rootDir;
    let anyWorking = false;
    for (const taskId of taskIds) {
      if (!isPacketCommitted(repoDir, taskId)) {
        throw new Error(`task packet for "${taskId}" is not committed in ${repoDir}`);
      }
      const claim = readClaim(repoDir, taskId);
      if (claim?.state === 'WORKING') anyWorking = true;
    }
    if (!anyWorking) {
      throw new Error(`no task under Epic "${opts.epicId}" has a WORKING lease`);
    }
  } else {
    if (!epic.implementing_repo) {
      throw new Error(`Epic "${opts.epicId}" has no implementing_repo; cannot verify packets in hub mode`);
    }
    const runner = opts.runner ?? makeDefaultRunner(opts.rootDir);
    for (const taskId of taskIds) {
      try {
        runner(['api', `repos/${epic.implementing_repo}/contents/${packetRelPath(taskId)}`]);
      } catch (err) {
        throw new Error(
          `task packet for "${taskId}" is not committed in ${epic.implementing_repo}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
  }

  writeFileIfChanged(epicPath, patchFrontmatterKeys(raw, { status: 'IN_PROGRESS' }));
  runBacklogIndex({ rootDir: opts.rootDir, config: opts.config, write: true });

  return { epicId: opts.epicId, taskIds };
}
