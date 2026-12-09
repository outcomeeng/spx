#!/usr/bin/env bash
# The deterministic gate behind `just check`, run the same way on a developer's
# machine and by the Deterministic Verification workflow.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# The commit this change starts from: on a push, the one the branch stood at before
# it, which the workflow passes; otherwise where the branch left its base branch.
base_commit() {
  if [ "${GITHUB_EVENT_NAME:-}" = push ]; then
    git rev-parse --verify --quiet "${CHECK_PUSH_BASE:-}^{commit}"
  else
    git merge-base "origin/${GITHUB_BASE_REF:-main}" HEAD
  fi
}

# Every file that differs from that commit, uncommitted and untracked files included.
changed_files() {
  local base
  base="$(base_commit)" || return 1
  git diff --name-only --no-renames "$base" || return 1
  # A GitHub job adds files of its own, such as its tool installs.
  if [ -z "${CI:-}" ]; then
    git ls-files --others --exclude-standard
  fi
}

# Whether only Markdown changed. A release, an empty change and a change that
# cannot be read all count as more than Markdown, so they get the whole gate.
markdown_only() {
  local files file
  [ "${GITHUB_REF_TYPE:-branch}" != tag ] || return 1
  files="$(changed_files)" || return 1
  [ -n "$files" ] || return 1
  while IFS= read -r file; do
    case "$file" in
      # Markdown the tests read as input.
      src/* | testing/* | methodology/* | migration/* | */tests/* | */evals/*) return 1 ;;
      *.md) ;;
      # The gate itself, which no test reads.
      justfile | scripts/check.sh | .github/workflows/deterministic-verification.yml) ;;
      *) return 1 ;;
    esac
  done <<<"$files"
}

run_stage() {
  case "$1" in
    validate) pnpm run validate ;;
    circular) pnpm run circular ;;
    build) pnpm run build ;;
    test)
      pnpm exec tsx src/cli.ts verification test run
      pnpm exec tsx src/cli.ts spec status --update --check
      ;;
    validate-published) pnpm run validate:published ;;
    circular-published) pnpm run circular:published ;;
    package) pnpm pack --dry-run ;;
    *)
      echo "check: unknown stage: $1" >&2
      exit 2
      ;;
  esac
}

stage="${1:-all}"

case "$stage" in
  # GitHub's build job hands its output to the other jobs, so it always runs.
  validate | build)
    run_stage "$stage"
    ;;
  all)
    if markdown_only; then
      echo "check: only Markdown changed; running validate and no tests"
      run_stage validate
    elif [ -z "${CI:-}" ] && [ -z "${SPX_CHECK_LOCKED:-}" ]; then
      SPX_CHECK_LOCKED=1 exec spx orchestration lock -- scripts/check.sh all
    else
      for each in validate circular build test validate-published circular-published package; do
        run_stage "$each"
      done
    fi
    ;;
  *)
    if markdown_only; then
      echo "check: only Markdown changed; skipping $stage"
    else
      run_stage "$stage"
    fi
    ;;
esac
