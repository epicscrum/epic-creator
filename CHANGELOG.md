# Changelog

All notable changes to `@epicscrum/epic-creator` are documented in this file.

## 1.0.1

- Fix invalid `--depth=0` on `git fetch origin main` in `.github/workflows/publish.yml` guard job.
- Validate GitHub Actions OIDC trusted publishing end-to-end.

## 1.0.0

Initial stable release (`EPIC-EC-001`).

- Strict, zero-dependency YAML-frontmatter subset (`frontmatter.ts`): parsing, serialization, line-level patching and an idempotent `writeFileIfChanged`.
- Zod v4 schemas for Epics, Sprints, Lessons, Defects, TaskBlocks and the package config (`schemas.ts`).
- Backlog generation and maintenance: `index-gen.ts`, `migrate-index.ts`, `templates.ts`, `defects.ts`.
- Lessons lifecycle, GitHub Project sync and upstream promotion, docs-gate auditing, and a private-path/secret leak scanner: `lessons.ts`, `github.ts`, `docs-audit.ts`, `leak-guard.ts`.
- Epic lifecycle on top of `@epicscrum/agent-framework` (`compile.ts`, `start.ts`, `complete.ts`, `archive.ts`):
  - `compile` parses an Epic's fenced `epic-creator:task` blocks, enforces completed dependencies, and compiles a schema-valid `TaskPacket`, writing it locally, to a `--target-dir` implementing repo, to a file, or resolving `base_sha` via `gh` in hub mode.
  - `start` verifies a committed packet and a `WORKING` lease (or, in hub mode without a target dir, packet commit existence via `gh`) before marking an Epic `IN_PROGRESS`.
  - `complete` verifies every task's `COMPLETED` verdict against a real, hash-matched validation report (never a bare `verdict.json`), checks commit ancestry, and verifies the implementing repo's required `validate --ci` check in hub mode — then checks docs/Lessons closeout before marking an Epic `COMPLETED`.
  - `archive` refuses on a dirty git index or an `autocrlf`/`.gitattributes` mismatch, then `git mv`s old `COMPLETED` Epics into `archive/` with a condensed ledger.
- `cli.ts`: a thin `epic-creator` CLI (`init`, `backlog index|check|migrate-index|new|compile|start|complete|archive|defect|lesson|docs-audit|push|pull|upstream`) wiring the functions above.
