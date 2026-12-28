# Plan: verification-run lifecycle

> Reconcile against `spx/34-verification.enabler/verification.md`, `spx/34-verification.enabler/PLAN.md`, and affected child node specs and decisions first. This note coordinates pending work under the materialized `spx/34-verification.enabler/32-verify.enabler` lifecycle node; it does not declare product truth.

## Remaining lifecycle work

1. Settle the entry on `status` next-actions in `spx/34-verification.enabler/32-verify.enabler/ISSUES.md` before a verification type registers only part of the evidence-action surface.
2. The work on the payloads of the review and audit types stands in `spx/34-verification.enabler/32-verify.enabler/65-review.enabler/PLAN.md` and `spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/PLAN.md`.

## Boundaries

- Run-set context projection stays out of the individual-run lifecycle; `spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler` owns it as the separate run-set layer.
- `spx journal read-set` is a raw journal substrate only; verification producers consume the run-set projection of that Node.
