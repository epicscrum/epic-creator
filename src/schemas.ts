import { z } from 'zod/v4';
import {
  CheckIdSchema,
  ModeSchema,
  RelativeGlobSchema,
  ShaSchema,
  TaskIdSchema,
} from '@epicscrum/agent-framework/schemas';

export const IsoDateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type IsoDateOnly = z.infer<typeof IsoDateOnlySchema>;

export const RepoSlugSchema = z.string().regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/);
export type RepoSlug = z.infer<typeof RepoSlugSchema>;

export const PRIORITIES = ['P0', 'P1', 'P2', 'P3'] as const;
export const PrioritySchema = z.enum(PRIORITIES);
export type Priority = z.infer<typeof PrioritySchema>;

export const EPIC_STATUSES = [
  'DRAFT',
  'QUEUED',
  'IN_PROGRESS',
  'READY_FOR_AUDIT',
  'REVISE_REQUESTED',
  'COMPLETED',
  'ARCHIVED',
] as const;
export const EpicStatusSchema = z.enum(EPIC_STATUSES);
export type EpicStatus = z.infer<typeof EpicStatusSchema>;

export const SPRINT_STATUSES = ['PLANNING', 'ACTIVE', 'COMPLETED'] as const;
export const SprintStatusSchema = z.enum(SPRINT_STATUSES);
export type SprintStatus = z.infer<typeof SprintStatusSchema>;

export const LESSON_CATEGORIES = [
  'architecture',
  'tooling',
  'testing',
  'security',
  'workflow',
  'docs',
] as const;
export const LessonCategorySchema = z.enum(LESSON_CATEGORIES);
export type LessonCategory = z.infer<typeof LessonCategorySchema>;

export const LESSON_SEVERITIES = ['low', 'medium', 'high'] as const;
export const LessonSeveritySchema = z.enum(LESSON_SEVERITIES);
export type LessonSeverity = z.infer<typeof LessonSeveritySchema>;

export const LESSON_SCOPES = ['repo', 'ecosystem'] as const;
export const LessonScopeSchema = z.enum(LESSON_SCOPES);
export type LessonScope = z.infer<typeof LessonScopeSchema>;

export const LESSON_STATUSES = ['active', 'promoted', 'archived'] as const;
export const LessonStatusSchema = z.enum(LESSON_STATUSES);
export type LessonStatus = z.infer<typeof LessonStatusSchema>;

export const GATE_MODES = ['warn', 'strict'] as const;
export const GateModeSchema = z.enum(GATE_MODES);
export type GateMode = z.infer<typeof GateModeSchema>;

export const DEFECT_STATUSES = ['OPEN', 'BATCHED', 'RESOLVED', 'WONTFIX'] as const;
export const DefectStatusSchema = z.enum(DEFECT_STATUSES);
export type DefectStatus = z.infer<typeof DefectStatusSchema>;

/** Closeout waivers must justify the skip, not just acknowledge it; 20 chars is the floor. */
export const CloseoutReasonSchema = z.string().min(20);
export type CloseoutReason = z.infer<typeof CloseoutReasonSchema>;

export const EpicFrontmatterSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    priority: PrioritySchema,
    phase: z.string(),
    status: EpicStatusSchema,
    target_branch: z.string(),
    base_branch: z.string(),
    depends_on: z.array(z.string()),
    implementing_repo: RepoSlugSchema.optional(),
    base_sha: ShaSchema.optional(),
    mode: ModeSchema.optional(),
    allowed_files: z.array(RelativeGlobSchema).optional(),
    forbidden_touches: z.array(RelativeGlobSchema).optional(),
    check_ids: z.array(CheckIdSchema).optional(),
    sprint_id: z.string().optional(),
    start_date: IsoDateOnlySchema.optional(),
    target_date: IsoDateOnlySchema.optional(),
    task_ids: z.array(TaskIdSchema).optional(),
    completed_task_ids: z.array(TaskIdSchema).optional(),
    completion_ref: z.string().optional(),
    completed_at: IsoDateOnlySchema.optional(),
    github_issue_number: z.number().int().positive().optional(),
    github_project_item_id: z.string().optional(),
    docs_updated: z.array(RelativeGlobSchema).optional(),
    docs_waived_reason: CloseoutReasonSchema.optional(),
    lessons_ids: z.array(z.string()).optional(),
    lessons_none_reason: CloseoutReasonSchema.optional(),
  })
  .strict();
export type EpicFrontmatter = z.infer<typeof EpicFrontmatterSchema>;

export const SprintFrontmatterSchema = z
  .object({
    id: z.string().regex(/^SPRINT-\d{4}-\d{2}-[a-z0-9-]+$/),
    title: z.string(),
    status: SprintStatusSchema,
    start_date: IsoDateOnlySchema,
    target_date: IsoDateOnlySchema,
    epics: z.array(z.string()),
    goal: z.string().optional(),
    completed_at: IsoDateOnlySchema.optional(),
    notes: z.string().optional(),
  })
  .strict();
export type SprintFrontmatter = z.infer<typeof SprintFrontmatterSchema>;

export const LessonFrontmatterSchema = z
  .object({
    id: z.string().regex(/^LESSON-\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/),
    title: z.string(),
    date: IsoDateOnlySchema,
    category: LessonCategorySchema,
    severity: LessonSeveritySchema,
    scope: LessonScopeSchema,
    status: LessonStatusSchema,
    epic_id: z.string().optional(),
    task_id: TaskIdSchema.optional(),
    promoted_to: z.string().optional(),
    failure_signature: z.string().optional(),
  })
  .strict();
export type LessonFrontmatter = z.infer<typeof LessonFrontmatterSchema>;

export const DefectRecordSchema = z
  .object({
    id: z.string().regex(/^DEF-\d{3,}$/),
    title: z.string(),
    area: z.string(),
    severity: z.string(),
    status: DefectStatusSchema,
    from_epic: z.string().optional(),
    batched_in: z.string().optional(),
    created_at: IsoDateOnlySchema,
  })
  .strict();
export type DefectRecord = z.infer<typeof DefectRecordSchema>;

export const TaskBlockAcceptanceCriterionSchema = z
  .object({
    id: z.string(),
    description: z.string(),
    check_id: CheckIdSchema,
    target_file: RelativeGlobSchema.optional(),
  })
  .strict();
export type TaskBlockAcceptanceCriterion = z.infer<typeof TaskBlockAcceptanceCriterionSchema>;

export const TaskBlockSchema = z
  .object({
    task_id: TaskIdSchema,
    mode: ModeSchema.optional(),
    allowed_files: z.array(RelativeGlobSchema).min(1),
    forbidden_touches: z.array(RelativeGlobSchema).optional(),
    acceptance_criteria: z.array(TaskBlockAcceptanceCriterionSchema).min(1),
  })
  .strict();
export type TaskBlock = z.infer<typeof TaskBlockSchema>;

export const DocsAuditConfigSchema = z
  .object({
    code_globs: z.array(RelativeGlobSchema),
    exclude_globs: z.array(RelativeGlobSchema),
    doc_globs: z.array(RelativeGlobSchema),
  })
  .strict();
export type DocsAuditConfig = z.infer<typeof DocsAuditConfigSchema>;

export const GitHubProjectConfigSchema = z
  .object({
    owner: z.string(),
    project_number: z.number().int().positive(),
    views: z
      .object({
        kanban: z.string().optional(),
        roadmap: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type GitHubProjectConfig = z.infer<typeof GitHubProjectConfigSchema>;

export const EpicCreatorConfigSchema = z
  .object({
    schema_version: z.literal('1.0'),
    mode: z.enum(['local', 'hub']).default('local'),
    root: z.string().default('.agents/docs'),
    defects_file: z.string().default('.agents/backlog-defects.md'),
    lessons_dir: z.string().default('.agents/lessons'),
    docs_gate: GateModeSchema.default('warn'),
    lessons_gate: GateModeSchema.default('warn'),
    docs_audit: DocsAuditConfigSchema.default({
      code_globs: ['src/**', 'cli*', 'package.json'],
      exclude_globs: ['tests/**', '**/package-lock.json', '.agents/**'],
      doc_globs: ['README.md', 'CHANGELOG.md', 'docs/**', '.agents/docs/**'],
    }),
    github_project: GitHubProjectConfigSchema.optional(),
  })
  .strict();
export type EpicCreatorConfig = z.infer<typeof EpicCreatorConfigSchema>;
