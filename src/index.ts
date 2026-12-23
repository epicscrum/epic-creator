import { z } from 'zod/v4';

export {
  FrontmatterError,
  parseFrontmatter,
  serializeFrontmatter,
  patchFrontmatterKeys,
  writeFileIfChanged,
} from './frontmatter.js';
export type { FrontmatterValue, ParsedFrontmatter } from './frontmatter.js';

export {
  CloseoutReasonSchema,
  DefectRecordSchema,
  DefectStatusSchema,
  DocsAuditConfigSchema,
  EpicCreatorConfigSchema,
  EpicFrontmatterSchema,
  EpicStatusSchema,
  GateModeSchema,
  GitHubProjectConfigSchema,
  IsoDateOnlySchema,
  LessonCategorySchema,
  LessonFrontmatterSchema,
  LessonScopeSchema,
  LessonSeveritySchema,
  LessonStatusSchema,
  PrioritySchema,
  RepoSlugSchema,
  SprintFrontmatterSchema,
  SprintStatusSchema,
  TaskBlockAcceptanceCriterionSchema,
  TaskBlockSchema,
} from './schemas.js';
export type {
  CloseoutReason,
  DefectRecord,
  DefectStatus,
  DocsAuditConfig,
  EpicCreatorConfig,
  EpicFrontmatter,
  EpicStatus,
  GateMode,
  GitHubProjectConfig,
  IsoDateOnly,
  LessonCategory,
  LessonFrontmatter,
  LessonScope,
  LessonSeverity,
  LessonStatus,
  Priority,
  RepoSlug,
  SprintFrontmatter,
  SprintStatus,
  TaskBlock,
  TaskBlockAcceptanceCriterion,
} from './schemas.js';

export {
  extractManagedBlockBody,
  renderEpicIndex,
  renderLessonsIndex,
  runBacklogCheck,
  runBacklogIndex,
} from './index-gen.js';
export type {
  RunBacklogCheckOptions,
  RunBacklogCheckResult,
  RunBacklogIndexOptions,
  RunBacklogIndexResult,
} from './index-gen.js';

export { parseLegacyEpicTable, runMigrateIndex } from './migrate-index.js';
export type { LegacyEpicRow, RunMigrateIndexOptions, RunMigrateIndexResult } from './migrate-index.js';

export { renderEpicTemplate, renderSprintTemplate, runNewEpic, runNewSprint } from './templates.js';
export type {
  EpicTemplateOptions,
  NewFileResult,
  RunNewEpicOptions,
  RunNewSprintOptions,
  SprintTemplateOptions,
} from './templates.js';

export { parseDefectsFile, runDefectAdd, runDefectBatch, runDefectList } from './defects.js';
export type {
  RunDefectAddOptions,
  RunDefectBatchOptions,
  RunDefectBatchResult,
  RunDefectListOptions,
} from './defects.js';

export { assertNoLeaks, scanForLeaks } from './leak-guard.js';
export type { LeakFinding, LeakScanResult } from './leak-guard.js';

export { matchGlob, runDocsAudit } from './docs-audit.js';
export type { DocsAuditStatus, RunDocsAuditOptions, RunDocsAuditResult } from './docs-audit.js';

export {
  GhError,
  checkRepoIsPrivate,
  createOrUpdateIssue,
  findIssueByMarker,
  idempotencyMarker,
  makeDefaultRunner,
  runBacklogSync,
  runUpstream,
} from './github.js';
export type {
  CreateOrUpdateIssueOptions,
  CreateOrUpdateIssueResult,
  GhRunner,
  IssueRef,
  RunBacklogSyncOptions,
  RunBacklogSyncResult,
  RunUpstreamOptions,
} from './github.js';

export { runLessonAdd, runLessonList, runLessonPromote } from './lessons.js';
export type {
  RunLessonAddOptions,
  RunLessonListOptions,
  RunLessonPromoteOptions,
  RunLessonPromoteResult,
} from './lessons.js';

export { extractTaskBlocks, runCompile } from './compile.js';
export type { RunCompileOptions, RunCompileResult } from './compile.js';

export { runStart } from './start.js';
export type { RunStartOptions, RunStartResult } from './start.js';

export { runComplete } from './complete.js';
export type { RunCompleteOptions, RunCompleteResult } from './complete.js';

export { runArchive } from './archive.js';
export type { RunArchiveOptions, RunArchiveResult } from './archive.js';

export { main } from './cli.js';

export const EPIC_CREATOR_VERSION = '1.0.1';

const PeerContractSchema = z.object({
  agentFramework: z.string(),
  zod: z.string(),
});

export type PeerContract = z.infer<typeof PeerContractSchema>;

export const PEER_CONTRACT: PeerContract = PeerContractSchema.parse({
  agentFramework: '>=2.0.1 <3',
  zod: '>=3.25.28 <5',
});
