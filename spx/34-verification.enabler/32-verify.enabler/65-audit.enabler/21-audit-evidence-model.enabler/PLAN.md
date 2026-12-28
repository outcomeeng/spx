# Plan: audit evidence model

> Reconcile against `spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/audit.md`, [`spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/15-audit-payload.pdr.md`](spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/15-audit-payload.pdr.md), and `spx/34-verification.enabler/32-verify.enabler/PLAN.md` first. This note coordinates remaining audit evidence implementation work; shared lifecycle mechanics remain in `spx/34-verification.enabler/32-verify.enabler`.

## Pending work

1. Migrate audit run drivers and leaf skill producer callers to `spx verification run` for individual audit runs; prior-run context consumes `spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler`.

## Local Change audit contract

The contract in [`spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/15-audit-payload.pdr.md`](spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/15-audit-payload.pdr.md) declares `auditClass: coordination` and `auditKind: change`. The implementation and linked evidence cover the pair, its incompatible classifications, file-root requirements, terminal rollup, and prior-context selection.

The consumer audits one Change file and records coverage and findings through `spx verification run`. SPX's audit contract is independent of the store that keeps the Change, and verification records stay outside the Change body. The released version 0.11.0 carries the pair.

The evidence audit of the audit run projection stopped with incomplete dependency inspection and is still open. The facts stand in `spx/34-verification.enabler/32-verify.enabler/ISSUES.md`.
