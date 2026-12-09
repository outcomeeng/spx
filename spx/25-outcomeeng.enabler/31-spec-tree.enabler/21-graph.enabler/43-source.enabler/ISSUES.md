# Issues

## Source-graph containment property fails on some generated inputs

`spx/25-outcomeeng.enabler/31-spec-tree.enabler/21-graph.enabler/43-source.enabler/tests/source.compliance.l1.test.ts`
— "rejects fact paths that escape or never enter the product directory" — failed after
34 runs under seed `2488147906` and passed on the next run with a fresh seed. The seed
has not been replayed at the head that moved this entry here. To replay it:

```bash
SPX_PROPERTY_SEED=2488147906 tsx src/cli.ts test spx/25-outcomeeng.enabler/31-spec-tree.enabler/21-graph.enabler/43-source.enabler
```

**Impact:** the containment property holds for most generated paths and fails for a shape
the generator reaches rarely, so the gate passes or fails depending on the seed. Either
the containment rule rejects a path it should accept, or it accepts one it should reject;
the seed names the exact case.

**Resolution:** replay the seed, read the shrunk counterexample, and decide whether the
defect is in the containment rule under `src/outcomeeng/spec-tree/graph/source/` or in the
generator's path domain. Fix the owning side and keep the counterexample as a scenario
alongside the property.
