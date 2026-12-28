# Open Issues

## The table of run command paths leaves out `spx verification run batch`

The table `run-command-paths` of [`spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md) says that `spx verification run` exposes one command path for each caller action and lists eleven of them. `spx verification run batch` is not among them.

**Evidence:** the assertion `batch-command-surface` in `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler/record-run.md` declares `spx verification run batch --manifest <file|stdin>`, and `src/interfaces/cli/verify.ts` registers it.

**Impact:** a reader who takes the table as the whole command surface does not learn that a caller can seal several runs from one manifest.

**Settlement condition:** the table names `spx verification run batch` as a case, and the test evidence of the table covers it.
