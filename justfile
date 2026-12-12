# The deterministic gate. GitHub runs this same recipe, one stage per job, and a
# change to Markdown alone runs no tests. The stages are validate, circular,
# build, test, validate-published, circular-published and package.

# Run the deterministic gate, or one stage of it
check stage="all":
    @scripts/check.sh {{ stage }}
