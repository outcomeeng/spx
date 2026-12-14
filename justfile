# Run the full deterministic verification gate, or a single named stage.
# Stages: all, validate, circular, build, test, validate-published, circular-published, package.
check stage="all":
    scripts/check.sh {{ stage }}
