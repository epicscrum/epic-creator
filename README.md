# @epicscrum/epic-creator

Opt-in Epic, Sprint, Backlog, Lessons & Docs Lifecycle Management for `@epicscrum/*` repos.

`epic-creator` is a standalone package that plugs into [`@epicscrum/agent-framework`](https://www.npmjs.com/package/@epicscrum/agent-framework). It is not bundled with the framework and must be installed explicitly — only in repos that maintain a backlog (either a central hub repo or an individual app repo).

## Requirements

- Node.js >= 20
- `@epicscrum/agent-framework` >= 2.0.1, < 3
- `zod` >= 3.25.28, < 5

## Installation

```sh
npm install @epicscrum/epic-creator @epicscrum/agent-framework zod
```

## Status

`1.0.1`. Implements the full Epic, Sprint, Backlog, Lessons & Docs lifecycle described below.

## Glossary & Hierarchy Baselines

| Level | Core Question | Sizing / Baseline | Artifact & Owner |
| --- | --- | --- | --- |
| **User Journey** | *How does a user accomplish an end-to-end goal across states and edge cases?* | Multi-step path covering happy path, empty/error states & viewports | Scoping doc / visual mockup frames — **Human / Orchestrator** |
| **User Story** | *Who needs what capability, and why — testable in plain language?* | *"As a `<role>`, I want `<capability>`, so that `<outcome>`"* + binary criteria | Section inside an **Epic** — **Human / Orchestrator** |
| **Sprint** | *What committed set of Epics are we delivering in this timebox?* | Timeboxed iteration (typically **1–2 weeks** or one release cycle) with one goal | `<root>/sprints/SPRINT-YYYY-MM-<slug>.md` — **`epic-creator`** |
| **Epic** | *What cohesive capability or feature are we shipping?* | Delivers 1+ User Stories + Docs & Lessons closeout | `<root>/epics/EPIC-<SCOPE>-XXX-<slug>.md` — **`epic-creator`** |
| **Batch** | *Which tightly-coupled tasks ship together in one reviewable PR?* | **1 PR / 1 review cycle** grouping **2–5 cohesive subtasks** (~300–800 LoC) | Single branch + PR (`TaskPacket` covering the batch) — **Orchestrator + Builder** |
| **Task** (`TaskPacket`) | *What exact, scoped change is the Builder executing right now?* | **1–3 atomic turns**, strict `allowed_files`, named `check_id`s, active lease | `.agents/a2a/tasks/<task_id>.json` — **`agent-framework`** |

Additional terms:
- **TaskBlock** — a fenced ```` ```json epic-creator:task ```` block embedded in an Epic's body describing one atomic unit of work (`allowed_files`, `acceptance_criteria`, ...).
- **Lesson** — a Markdown file under `lessons_dir` capturing a reusable finding, optionally promoted upstream as an issue.
- **Defect** — a row in `.agents/backlog-defects.md`; non-blocking defects are batched into a surgical `EPIC-VARIOUS-*` Epic.
- **Local mode** (`config.mode: "local"`) — Epic docs, task packets, claims, verdicts, and git history all live in the same repository.
- **Hub mode** (`config.mode: "hub"`, Epic `implementing_repo: "<owner>/<repo>"`) — Epic docs live in a central hub repo while task packets/claims/verdicts live in each implementing repo. Pass `--target-dir <path>` on a local workstation to inspect/write a sibling checkout; omit it in CI to verify via the `gh` CLI (packet commit existence, required check runs). Never commit local paths to config.

**Dispatch rule of thumb:**
- 1–2 low-risk files (typo, tiny bug, config tweak) → **Standalone Task (`solo`)** via `agent-framework claim --quick`. No Epic needed.
- 2–5 tightly-coupled files inside an Epic → **Batch** (1 branch, 1 PR, inline unit tests for every file).
- Shippable capability delivering 1+ User Stories → **Epic**.
- Timebox of ready Epics sharing a goal → **Sprint**.

## End-to-End Process Flow

```mermaid
flowchart TD
    S0["Stage 0: Intake\n(.agents/backlog-defects.md | upstream)"]
    S1["Stage 1: User Journeys & Scoping"]
    S2["Stage 2: Pre-Code Visual Mockup Gate\n(HTML data-visual-id / Stitch, PO Sign-Off)"]
    S3["Stage 3: Draft Epics & User Stories\n(backlog new epic + epic-creator:task blocks)"]
    S4["Stage 4: Collect Epics into Sprints\n(backlog new sprint)"]
    S5["Stage 5: Compile & Execute\n(compile -> agent-framework readiness/claim -> start -> build -> handoff -> validate -> verdict)"]
    L1["Closeout Loop A: Lessons Learned\n(.agents/lessons/ + leak-guarded promote)"]
    L2["Closeout Loop B: Docs Update Sweep\n(backlog docs-audit + Archify reminder)"]
    S6["Stage 6: Binary Complete, Sync & Monthly Archive\n(complete -> push --reconcile/pull -> monthly git mv archive)"]

    S0 --> S1 --> S2 --> S3 --> S4 --> S5
    S5 --> L1
    S5 --> L2
    L1 --> S6
    L2 --> S6
    S6 -->|"New Defect / Lesson"| S0
```

### Step-by-Step Lifecycle

1. **Plan & Define User Journeys:** Write the end-to-end journey (happy path, empty/error states, responsive viewports) before opening code.
2. **Pre-Code Visual Mockup & PO Sign-Off Gate *(UI / new pages / layout changes)*:**
   - Author a standalone HTML mockup (`.agents/docs/mockups/EPIC-<SCOPE>-XXX-mockup.html`) and/or a Stitch board covering every required state and viewport (e.g., 1st visit vs. repeat visit, empty/error states, desktop `1440×900` and mobile `390×844`).
   - Annotate each required frame with `data-visual-id` (route, viewport, storage state, fixture seed, required elements) so no state is silently skipped.
   - **PO signs off before `compile` / code dispatch.**
3. **Draft Epics with User Stories:** Run `epic-creator backlog new epic ...` to scaffold strict YAML frontmatter + required sections (*Objective & User Stories*, *Blast Radius*, *Atomic Subtasks*, *Closeout Loops*, *Binary Validation Gates*). Express per-task scope in fenced ```` ```json epic-creator:task ```` blocks.
4. **Collect Epics into Sprints:** Run `epic-creator backlog new sprint ...` with ready `QUEUED` Epics whose `depends_on` are `COMPLETED`.
5. **Compile & Hand Off to `@epicscrum/agent-framework`:**
   - `epic-creator backlog compile --epic-id <id> --task-id <task> [--target-dir <path>]` emits a schema-valid `TaskPacket` into the implementing repo (never shells out to the `agent-framework` CLI).
   - Commit the `TaskPacket` as the first commit on the task branch.
   - `agent-framework readiness <taskId> --accept | --ask="..."` (1-turn readiness check).
   - `agent-framework claim <taskId>` (acquires lease in `<git-common-dir>/agent-claims/`).
   - `epic-creator backlog start --epic-id <id> [--target-dir <path>]` (marks Epic `IN_PROGRESS` only after the packet is committed & claimed).
   - Builder implements strictly inside `allowed_files` with inline unit tests (grouped in **Batches** where appropriate).
   - `agent-framework handoff <taskId> --summary="..."`.
   - Reviewer runs `agent-framework validate --task=<taskId> --role=reviewer --json` → `agent-framework verdict <taskId> --decision=COMPLETED --report=<file>`.
6. **Mandatory Closeout Loops:**
   - **Lessons Learned (`.agents/lessons/`):** Record reusable insights via `epic-creator backlog lesson add ...` (or provide `--lessons-none-reason` ≥ 20 chars). Promote ecosystem-wide lessons with `lesson promote ... [--confirm-public]` (runs `leak-guard` first).
   - **Documentation Updates (`docs-audit`):** Run `epic-creator backlog docs-audit ...` verifying `README.md`, `CHANGELOG.md`, `docs/**`, and advisory Archify/diagram reminders on new modules (or provide `--docs-waived-reason` ≥ 20 chars). Small `solo` fixes auto-waive under `warn`; `--ci` enforces `strict`.
7. **Binary Completion Authority:**
   - `epic-creator backlog complete --epic-id <id> [--target-dir <path>] [--report-file <path>]` verifies **every** ID in `task_ids` via `verifyReportForVerdict` + commit ancestry (or the implementing repo's required `validate --ci` check run in hub CI mode).
   - Never marks an Epic `COMPLETED` from a bare `verdict.json`, a builder-produced report, or a manual GitHub card drag.

### Backlog Grooming & GitHub Projects v2 Sync

- **Markdown frontmatter is the sole git-tracked source of truth** (no hand-edited `backlog.json`).
- `backlog index` regenerates `00-EPIC-index.md` (Sections A/B/C) and `00-LESSONS-index.md` inside version-agnostic managed marker blocks.
- `backlog check [--ci]` validates frontmatter, unique IDs, cross-epic `task_id` uniqueness, acyclic `depends_on`, `COMPLETED`-depends-on invariants, managed-block parity, closeout metadata, and `.gitattributes` (`eol=lf`, hard fail in `--ci`).
- `backlog migrate-index` imports legacy hand-edited `00-EPIC-index.md` tables without losing prose.
- `backlog push|pull [--dry-run] [--ci-skip-remote] [--reconcile]` syncs idempotently with GitHub Projects v2 using hidden body markers (`<!-- epic-creator:id=... -->`). `pull` imports grooming edits only (never `COMPLETED`); `push --reconcile` detects and reverts unauthorized `Done` cards lacking verified local `COMPLETED`.

### Defects & `EPIC-VARIOUS-00X` (Twin-File Pattern)

1. **In-flight discovery (`.agents/backlog-defects.md`):** Append non-blocking bugs, drift, or polish items immediately via `epic-creator backlog defect add ...`. Never fix unrelated defects inside an active functional Epic.
2. **Batching (`EPIC-VARIOUS-00X`):** Periodically batch open items via `epic-creator backlog defect batch ...` into a surgical Epic (narrow `allowed_files`, minimal non-architectural edits).
3. **Cross-repo package defects:** File upstream issues via `epic-creator backlog upstream ... [--confirm-public]` (runs `leak-guard` first) instead of monkey-patching shared packages inside apps.

### Monthly `git mv` Archival (Not On Completion)

- **Section A** of `00-EPIC-index.md` keeps all Epics completed in the **current month** so recent deliveries stay visible.
- During the first sweep of each new month, run `epic-creator backlog archive --before YYYY-MM-01`:
  - Requires a clean git index and `.gitattributes` enforcing `eol=lf`.
  - Moves prior-month `COMPLETED` Epics into `archive/` via `git mv` (preserving git history and full canonical specs).
  - Appends condensed ledger rows to `archive/00-EPIC-archive.md` and refreshes `00-EPIC-index.md`.
- **Sections B (In-Progress) and C (Upcoming) are never archived**, regardless of age.

### Hygiene & Governance

- **Line endings:** Every repo using `epic-creator` should carry `.gitattributes` with `* text=auto eol=lf` (`init` warns and `check --ci` fails if missing).
- **Leak guard:** `lesson promote` and `upstream` scan titles, bodies, and scratchpad text for local paths, RFC1918/localhost URLs, secret token shapes, emails, and optional `EPICSCRUM_PRIVATE_TERMS`. Private source repos require `--confirm-public`.
- **Protected branches:** All status edits go through PR branches; humans retain waiver and release-tag authority.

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
| `backlog check [--ci]` | Validate backlog invariants (duplicate ids, cycles, stale index, closeout metadata, `.gitattributes`). |
| `backlog migrate-index [--dry-run]` | Backfill Epic frontmatter from a legacy index table. |
| `backlog new epic --id --title --priority --phase --target-branch [--depends-on a,b] [--base-branch] [--implementing-repo]` | Scaffold a new Epic. |
| `backlog new sprint --id --title --start-date --target-date [--epics a,b] [--goal]` | Scaffold a new Sprint. |
| `backlog compile --epic-id --task-id [--target-dir] [--emit <file>] [--base-sha] [--allow-open-deps]` | Compile a `TaskPacket` for one of an Epic's tasks. |
| `backlog start --epic-id [--target-dir]` | Mark an Epic `IN_PROGRESS` once its task packets are committed and claimed. |
| `backlog complete --epic-id [--target-dir] [--report-file] [--docs-waived-reason] [--lessons-none-reason] [--completion-ref]` | Verify every task and close out an Epic as `COMPLETED`. |
| `backlog archive [--before YYYY-MM-DD] [--dry-run]` | Move `COMPLETED` Epics older than the cutoff into `archive/`. |
| `backlog defect add\|list\|batch ...` | Manage backlog defects (Twin-File pattern + `EPIC-VARIOUS-00X`). |
| `backlog lesson add\|list\|promote ...` | Manage Lessons and promote ecosystem insights upstream. |
| `backlog docs-audit --changed-files a,b [...]` | Check that code changes have a matching docs update. |
| `backlog push\|pull [--dry-run] [--ci-skip-remote] [--reconcile]` | Sync Epic grooming fields with a GitHub Project. |
| `backlog upstream --pkg-repo --from-epic --title --body [--confirm-public] [--dry-run]` | Publish an upstream issue (leak-guarded). |

Every command exits `0` on success and `1` (with the error on stderr) on failure. Run `epic-creator --help` or `epic-creator backlog --help` for the same summary.

## Architecture

This package is a pure, zero-dependency (beyond its peers) layer of Markdown-frontmatter parsing, schema validation, and lifecycle orchestration on top of `@epicscrum/agent-framework`:

- `frontmatter.ts` — strict YAML-subset parser/serializer, line-level patcher, and idempotent `writeFileIfChanged`.
- `schemas.ts` — Zod v4 schemas for Epics, Sprints, Lessons, Defects, TaskBlocks, and package config.
- `templates.ts`, `defects.ts`, `migrate-index.ts`, `index-gen.ts` — scaffolding and backlog maintenance.
- `lessons.ts`, `github.ts`, `docs-audit.ts`, `leak-guard.ts` — Lessons lifecycle, GitHub sync/promotion, docs gating, and leak scanner.
- `compile.ts`, `start.ts`, `complete.ts`, `archive.ts` — Epic lifecycle: compiling a `TaskPacket`, starting work, verifying/closing out, and archiving.
- `cli.ts` — thin argument parsing wired to the pure functions above; `index.ts` re-exports the full public API.

## License

MIT
