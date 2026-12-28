# Issues: run set orchestration

## Three texts give earlier findings to the session that judges

**Evidence:** `15-run-set-orchestration.pdr.md` says that a run-set projection gives a verification
producer the context of prior runs, so that the producer can compare its run with them, and its rules
filter prior context "before presenting context to a producer". `21-run-set-architecture.adr.md` says
that prior context is filtered "before producer context is returned", and that no command is added.
`run-set-orchestration.md` says that payloads and workflows "restore prior-run context", and that prior
context passes a selector "before a producer receives context".
The [review run-set connection](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/32-review-run-projection.enabler/21-review-run-set-connection.adr.md)
says the reverse for reviews: the comparison follows the seal, and a Reviewer receives no finding and no
verdict of an earlier review. No command calls `readRunSetContext` in `src/commands/verify/run-set.ts`,
so no session receives earlier findings.

**Impact:** whoever builds on the three texts hands a Reviewer the findings of earlier reviews, and the
sorting of findings into active, resolved, and reopened, which is built, reaches nobody.

**Settlement condition:** both decisions and the spec say that the comparison follows the seal and goes to
no session that judges, and a command prints it for a sealed run.
