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

export const EPIC_CREATOR_VERSION = '0.1.0';

const PeerContractSchema = z.object({
  agentFramework: z.string(),
  zod: z.string(),
});

export type PeerContract = z.infer<typeof PeerContractSchema>;

export const PEER_CONTRACT: PeerContract = PeerContractSchema.parse({
  agentFramework: '>=2.0.1 <3',
  zod: '>=3.25.28 <5',
});
