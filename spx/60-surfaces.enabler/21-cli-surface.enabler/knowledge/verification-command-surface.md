---
type: Decision Rationale
description: Why every verification activity shares one noun-grouped command family, and why the event stream of a run goes to standard error, moved from the rationale of the verification command-surface PDR and of the module structure ADR.
generated: { by: agent:spx-maintainer, at: 2026-11-15T17:00:00Z }
---

# Verification command surface

This entry holds the basis of [`spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md).

Verification runs share one CLI vocabulary even when their judgment and driver differ. The noun-grouped family keeps caller actions separate from journal mechanics, while the verification-type noun slot remains available whether SPX executes a runner directly or drives an agent harness.

The event stream of the local backend goes to standard error, so a caller parses one JSON result from standard output while the run stays observable.
