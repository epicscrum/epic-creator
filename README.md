# @epicscrum/epic-creator

Opt-in Epic, Sprint, Backlog, Lessons & Docs Lifecycle Management for `@epicscrum/*` repos.

`epic-creator` is a standalone package that plugs into [`@epicscrum/agent-framework`](https://www.npmjs.com/package/@epicscrum/agent-framework). It is not bundled with the framework and must be installed explicitly.

## Requirements

- Node.js >= 20
- `@epicscrum/agent-framework` >= 2.0.1, < 3
- `zod` >= 3.25.28, < 5

## Installation

```sh
npm install @epicscrum/epic-creator @epicscrum/agent-framework zod
```

## Status

`0.1.0`. The `epic-creator` CLI implements the full Epic/Sprint/Backlog/Lessons/Docs lifecycle described below.

## Glossary

- **Epic** — a Markdown file under `<root>/epics/` with strict frontmatter (`EpicFrontmatterSchema`). The unit of planning: owns a `status`, `depends_on`, and optionally `task_ids`.
- **Sprint** — a Markdown file under `<root>/sprints/` that groups Epics by a time box.
- **TaskBlock** — a fenced ` ```json epic-creator:task ` block embedded in an Epic's body describing one atomic unit of work (`allowed_files`, `acceptance_criteria`, ...).
- **TaskPacket** — the schema-valid, `@epicscrum/agent-framework` contract compiled from a TaskBlock (or Epic-level fallback) and either written to `.agents/a2a/tasks/<task_id>.json` or emitted to a file.
- **Lesson** — a Markdown file under the configured `lessons_dir` capturing a reusable finding, optionally promoted upstream as an issue.
- **Defect** — a row in the backlog defects file; defects can be batched into a surgical `EPIC-VARIOUS-*` Epic.
- **Local mode** — the Epic's docs, Epic's task packets, and the git history used to verify completion all live in the same repository (`config.mode: "local"`).
- **Hub mode** — the Epic's docs live in a "hub" repo, while task packets/claims/verdicts live in a separate **implementing repo** (`config.mode: "hub"`, Epic frontmatter `implementing_repo: "<owner>/<repo>"`). Pass `--target-dir <path>` to point lifecycle commands at a local checkout of the implementing repo; omit it to verify entirely through the `gh` CLI (packet commit existence, required check runs).

## CLI

```sh
npx epic-creator <command> [...flags]
# or, once installed:
epic-creator <command> [...flags]
```

| Command | Purpose |
| --- | --- |
| `init` | Write a default `epic-creator.config.json` and sync the `@epicscrum/epic-creator` managed block in `AGENTS.md`. Warns if `.gitattributes` has no `eol=lf` rule. |
| `backlog index [--dry-run]` | Refresh `00-EPIC-index.md` and `00-LESSONS-index.md` from frontmatter. |
| `backlog check [--ci]` | Validate backlog invariants (duplicate ids, cycles, stale index, closeout metadata). |
| `backlog migrate-index [--dry-run]` | Backfill Epic frontmatter from a legacy index table. |
| `backlog new epic --id --title --priority --phase --target-branch [--depends-on a,b] [--base-branch] [--implementing-repo]` | Scaffold a new Epic. |
| `backlog new sprint --id --title --start-date --target-date [--epics a,b] [--goal]` | Scaffold a new Sprint. |
| `backlog compile --epic-id --task-id [--target-dir] [--emit <file>] [--base-sha] [--allow-open-deps]` | Compile a `TaskPacket` for one of an Epic's tasks. |
| `backlog start --epic-id [--target-dir]` | Mark an Epic `IN_PROGRESS` once its task packets are committed and claimed. |
| `backlog complete --epic-id [--target-dir] [--report-file] [--docs-waived-reason] [--lessons-none-reason] [--completion-ref]` | Verify every task and close out an Epic as `COMPLETED`. |
| `backlog archive [--before YYYY-MM-DD] [--dry-run]` | Move `COMPLETED` Epics older than the cutoff into `archive/`. |
| `backlog defect add\|list\|batch ...` | Manage backlog defects. |
| `backlog lesson add\|list\|promote ...` | Manage Lessons. |
| `backlog docs-audit --changed-files a,b [...]` | Check that code changes have a matching docs update. |
| `backlog push\|pull [--dry-run] [--ci-skip-remote] [--reconcile]` | Sync Epic grooming fields with a GitHub Project. |
| `backlog upstream --pkg-repo --from-epic --title --body [--confirm-public] [--dry-run]` | Publish an Epic as an upstream issue. |

Every command exits `0` on success and `1` (with the error on stderr) on failure. Run `epic-creator --help` or `epic-creator backlog --help` for the same summary.

## Architecture

This package is a pure, zero-dependency (beyond its peers) layer of Markdown-frontmatter parsing, schema validation and lifecycle orchestration on top of `@epicscrum/agent-framework`:

- `frontmatter.ts` — strict YAML-subset parser/serializer and an idempotent `writeFileIfChanged`.
- `schemas.ts` — Zod v4 schemas for Epics, Sprints, Lessons, Defects, TaskBlocks and the package config.
- `templates.ts`, `defects.ts`, `migrate-index.ts`, `index-gen.ts` — scaffolding and backlog maintenance.
- `lessons.ts`, `github.ts`, `docs-audit.ts`, `leak-guard.ts` — Lessons lifecycle, GitHub sync/promotion, docs gating, and a leak scanner that runs before anything is published upstream.
- `compile.ts`, `start.ts`, `complete.ts`, `archive.ts` — the Epic lifecycle: compiling a `TaskPacket`, starting work, verifying and closing out, and archiving.
- `cli.ts` — thin argument parsing wired to the functions above; `index.ts` re-exports the full public API.

## License

MIT
