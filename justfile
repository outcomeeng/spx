# Run the full deterministic verification gate, or a single named stage.
# Stages: all, validate, circular, build, test, test-shard, status-sharded, is-markdown-only, validate-published, circular-published, package.
check stage="all" *args:
    scripts/check.sh {{ stage }} {{ args }}
