# Run the full deterministic verification gate, or a single named stage.
# Stages: all, validate, circular, build, test, test-shard, status-sharded, is-light-run, validate-published, circular-published, package.
check stage="all" *args:
    .github/check.sh {{ stage }} {{ args }}
