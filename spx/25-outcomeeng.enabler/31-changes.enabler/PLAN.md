# Local Change draft prototype

Implement the operator-approved local draft capability and its CLI, with coordination/change audit classification under `spx/34-verification.enabler/32-verify.enabler/65-audit.enabler`.

## Structure

The changes node is the current holding path for Change semantics. Draft persistence is a capability; its create/list/delete contract is interface behavior; command grammar is surface behavior. Configured target-kind migration remains governed by `spx/PLAN.md`; this change uses supported enabler suffixes.

The first-half composition horizon contains the governing Change-store PDR at 21, draft architecture at 26, local draft capability at 32, and CLI consumer at 43. The architecture consumes the PDR's draft/backend distinction. The draft capability consumes those decisions; the CLI consumes the draft operations and descriptors. Later independent Change capabilities remain unassigned.

## Activities

1. Preserve the repaired CLI evidence and establish the final checkpoint's validation. On 2026-09-14, build and source validation passed, and `spx test --recursive spx/25-outcomeeng.enabler/31-changes.enabler spx/34-verification.enabler/32-verify.enabler` passed all 254 tests in 52 files. The CLI harness uses the real in-process command boundary, input stream, handlers, and temporary storage with unchanged property domains and timeout limits. The explicit subtree command covers inert JSON fixtures that the changed-file selector cannot trace through runtime file reads.
2. Complete changeset review and the remaining delivery checks on a clean committed subject. Three subjects are recorded in git history alone. The operator-approved prototype evidence deferrals stand in the issues file of `spx/25-outcomeeng.enabler/31-changes.enabler`, last in git at f32f78448. Shared verification-harness maintenance and audit execution limitations stand in the issues file of `spx/34-verification.enabler/32-verify.enabler`, last in git at 04c308743. Preserve the actual rejected or incomplete audit results when reporting readiness; the operator's delivery exception supplies the disposition for those recorded findings.
3. Merge through `/merge` and release the CLI capability before the separate plugin consumer enables the commands.

The separate plugins Product consumes the released commands in its agreed eight-file Change skill prototype. This SPX change creates no hosted Change backend, canonical `.spx/changes/` store, session migration, eval, or Python implementation script.

Publication keeps unfinished drafts and intermediate audit output separate from the shared Change. Audit evidence may use local or private hosted storage through environment-configured verification backends. This change adds no confidentiality gate or access-control capability; ordinary file-safety checks still protect draft operations against overwrite and path escape.
