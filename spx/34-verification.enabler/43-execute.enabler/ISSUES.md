# Issues: execute

## The shard parity case compares resolved outcomes and not status claims

**Evidence:** the scenario on shard runs in [`execute.md`](execute.md) promises status claims that are byte-identical to those of a single unsharded run after `spx spec status --update --check`. The case "folds imported shard bundles at a different checkout root into byte-identical status claims vs an unsharded run" of `tests/execute.compliance.l2.test.ts` compares the results of `resolveOutcome` for the two checkouts. It writes and compares no `spx.status.json`, and no line expects the outcome `passed`.

**Impact:** an import that loses the read paths of a shard passes the case. Two checkouts whose outcomes both resolve to `not-run` pass it too.

**Settlement condition:** the case projects the status claims in both checkouts, compares the bytes of the two `spx.status.json` files, and expects `passed` for the unsharded run.
