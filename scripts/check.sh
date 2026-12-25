#!/usr/bin/env bash
set -euo pipefail

# Deterministic verification gate shared by local `just check` and CI.
# Stages: all, validate, circular, build, test, test-shard, status-sharded,
# is-markdown-only, validate-published, circular-published, package.

ZERO_SHA="0000000000000000000000000000000000000000"

stage="${1:-all}"
shift || true
case "$stage" in
  all|validate|circular|build|test|test-shard|status-sharded|is-markdown-only|validate-published|circular-published|package)
    ;;
  *)
    echo "Unknown check stage: $stage" >&2
    echo "Valid stages: all, validate, circular, build, test, test-shard, status-sharded, is-markdown-only, validate-published, circular-published, package" >&2
    exit 2
    ;;
esac

LIGHT_CHANGE="no test and no build reads the changed files"

# Succeeds when every changed path is Markdown outside the gated folders or one of four settings
# files at the root. The list is fixed: status claims miss what a child process reads, so a list
# built from them would skip tests that are needed.
markdown_only() {
  # Release tags always run the full gate.
  if [ "${GITHUB_REF_TYPE:-}" = "tag" ]; then
    return 1
  fi

  local base=""
  if [ "${GITHUB_EVENT_NAME:-}" = "push" ]; then
    local push_base="${CHECK_PUSH_BASE:-}"
    if [ -z "$push_base" ] || [ "$push_base" = "$ZERO_SHA" ]; then
      return 1
    fi
    base="$(git rev-parse --verify "${push_base}^{commit}" 2>/dev/null || true)"
  else
    base="$(git merge-base "origin/${GITHUB_BASE_REF:-main}" HEAD 2>/dev/null || true)"
  fi

  if [ -z "$base" ]; then
    return 1
  fi

  local tracked_out=""
  local untracked_out=""
  if [ -z "${CI:-}" ]; then
    if ! tracked_out="$(git -c core.quotepath=false diff --name-only --no-renames "$base" 2>/dev/null)"; then
      return 1
    fi
    if ! untracked_out="$(git -c core.quotepath=false ls-files --others --exclude-standard 2>/dev/null)"; then
      return 1
    fi
  else
    if ! tracked_out="$(git -c core.quotepath=false diff --name-only --no-renames "$base" HEAD 2>/dev/null)"; then
      return 1
    fi
  fi

  local combined=""
  if [ -n "$tracked_out" ] && [ -n "$untracked_out" ]; then
    combined="${tracked_out}"$'\n'"${untracked_out}"
  elif [ -n "$tracked_out" ]; then
    combined="$tracked_out"
  else
    combined="$untracked_out"
  fi

  local found=0
  local path=""
  while IFS= read -r path; do
    [ -z "$path" ] && continue
    found=1
    case "$path" in
      spx/*|src/*|testing/*|methodology/*|migration/*|tests/*|*/tests/*|evals/*|*/evals/*|SKILL.md|*/SKILL.md|references/*|*/references/*)
        return 1
        ;;
      .claude/settings.json|.pi/claude-plugins.json|.editorconfig|renovate.json)
        ;;
      *.md)
        ;;
      *)
        return 1
        ;;
    esac
  done <<< "$combined"

  if [ "$found" -eq 0 ]; then
    return 1
  fi

  return 0
}

run_validate() {
  pnpm run validate
}

run_circular() {
  if markdown_only; then
    echo "Skipping circular: $LIGHT_CHANGE."
    return 0
  fi
  pnpm run circular
}

run_build() {
  pnpm run build
}

run_test() {
  if markdown_only; then
    echo "Skipping test: $LIGHT_CHANGE."
    return 0
  fi
  pnpm exec tsx src/cli.ts verification test run
  pnpm exec tsx src/cli.ts spec status --update --check
}

run_test_shard() {
  if [ "$#" -ne 2 ]; then
    echo "Usage: scripts/check.sh test-shard <index>/<total> <export-dir>" >&2
    exit 2
  fi
  if markdown_only; then
    echo "Skipping test-shard: $LIGHT_CHANGE."
    return 0
  fi
  pnpm exec tsx src/cli.ts verification test run --shard "$1" --export-dir "$2"
}

run_status_sharded() {
  if [ "$#" -ne 2 ]; then
    echo "Usage: scripts/check.sh status-sharded <import-dir> <total>" >&2
    exit 2
  fi
  pnpm exec tsx src/cli.ts verification test import-shards "$1" --expect-shards "$2"
  pnpm exec tsx src/cli.ts spec status --update --check
}

run_is_markdown_only() {
  if markdown_only; then
    echo "true"
  else
    echo "false"
  fi
}

run_validate_published() {
  if markdown_only; then
    echo "Skipping validate-published: $LIGHT_CHANGE."
    return 0
  fi
  pnpm run validate:published
}

run_circular_published() {
  if markdown_only; then
    echo "Skipping circular-published: $LIGHT_CHANGE."
    return 0
  fi
  pnpm run circular:published
}

run_package() {
  if markdown_only; then
    echo "Skipping package: $LIGHT_CHANGE."
    return 0
  fi
  pnpm pack --dry-run
}

if [ "$stage" = "all" ] && [ -z "${CI:-}" ] && [ "${SPX_CHECK_LOCKED:-0}" != "1" ]; then
  if ! markdown_only; then
    export SPX_CHECK_LOCKED=1
    exec spx orchestration lock -- "$0" all
  fi
fi

case "$stage" in
  validate)
    run_validate
    ;;
  circular)
    run_circular
    ;;
  build)
    run_build
    ;;
  test)
    run_test
    ;;
  test-shard)
    run_test_shard "$@"
    ;;
  status-sharded)
    run_status_sharded "$@"
    ;;
  is-markdown-only)
    run_is_markdown_only
    ;;
  validate-published)
    run_validate_published
    ;;
  circular-published)
    run_circular_published
    ;;
  package)
    run_package
    ;;
  all)
    run_validate
    if markdown_only; then
      echo "Skipping circular, build, test, validate-published, circular-published, and package: $LIGHT_CHANGE."
      exit 0
    fi
    run_circular
    run_build
    run_test
    run_validate_published
    run_circular_published
    run_package
    ;;
esac
