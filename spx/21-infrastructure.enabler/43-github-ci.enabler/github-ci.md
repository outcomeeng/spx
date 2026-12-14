---
id: 01a27348-4dbd-7a3e-90d5-b396dbd3c3da
malleability: implementation
---

# GitHub CI Integration

PROVIDES GitHub Actions integration for deterministic verification, release publication, dependency security checks, security scorecards, and agentic verdict-mode runs — including CI entrypoints aligned with the repository's local `just check` deterministic gate, plus a GitHub Appendable journal store whose per-run artifact naming and prior-run hydration let the verification workflow durably retain agentic verification run event histories, and a Snapshot backend that publishes their projections to GitHub-native surfaces
SO THAT source and release checks, agentic verification runs, dependency policy checks, and security scorecards executing in GitHub Actions
CAN run the exact deterministic gate a developer runs locally under names aligned with the verification taxonomy, skip redundant test and packaging stages on non-test, non-skill Markdown-only changes, keep full validation and testing out of local push hooks, and durably retain agentic run event histories as Actions artifacts through the verification workflow's upload and download steps while surfacing their projections as PR comments, without the journal library holding GitHub-specific I/O

## Audit: github actions integration

- verdict-mode-workflow-names: ALWAYS: GitHub Actions verification workflows carry their verdict-mode name — Deterministic Verification for the validate-and-test lanes, Agentic Verification for the audit-and-review lanes — with the deterministic workflow's jobs and steps identifying validation and test work, and the agentic workflow carrying no spx-assigned verification-kind name.
- non-verification-build-labels: ALWAYS: package build, package-content, release-tag, dependency security, and scorecard steps use non-verification names rather than generic "verify" labels.
- just-check-parity: ALWAYS: the repository provides a `justfile` whose `check` recipe runs the full deterministic gate (`validate`, `circular`, `build`, `test` — running `spx verification test run` and `spx spec status --update --check` — `validate-published`, `circular-published`, and `package` via `pnpm pack --dry-run`) under `spx orchestration lock` locally, and the Deterministic Verification workflow invokes `just check` (one stage per job) and runs nothing a local `just check` skips.
- markdown-only-fast-path: ALWAYS: `just check` skips the `circular`, `test`, `validate-published`, `circular-published`, and `package` stages while still running `validate` (and `build` when invoked directly for artifact handoff) only when every changed path since the base commit is a non-test, non-skill Markdown file; any release tag, empty or unreadable diff, gate file (`justfile`, gate script, or workflow file), non-Markdown file, or Markdown file under `src/`, `testing/`, `methodology/`, `migration/`, `tests/`, `*/tests/`, `evals/`, `*/evals/`, `SKILL.md`, `*/SKILL.md`, `references/`, or `*/references/` runs the full gate, and push events resolve the base commit from the event's `before` commit (falling back to the full gate when absent or all zeros).
- github-journal-boundary: ALWAYS: GitHub Actions integration for agentic verdict-mode runs — the GitHub Appendable journal store whose naming and hydration back the workflow's durable retention of run event histories, and the Snapshot backend that publishes their projections — is governed under this node, not inside the journal library or a consuming verdict-mode domain.
- journal-port-consumption: ALWAYS: GitHub integration consumes the agent-run journal only through its published backend port and projection contract, adding no run-state vocabulary of its own.
