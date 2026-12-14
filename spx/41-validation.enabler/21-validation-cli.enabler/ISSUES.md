# Known Issues

## External values reach the terminal without control-byte escaping

This node's terminal output path passes values that originated outside the product's own source straight to the process streams. [`spx/13-cli.enabler/15-cli-architecture.adr.md`](spx/13-cli.enabler/15-cli-architecture.adr.md) makes escaping a property of the composed value: an externally-originated segment is escaped where it is embedded, through the `src/lib/terminal-text/` primitive, while product-authored segments keep their bytes so styling and line structure survive. This node predates that invariant and has not migrated to it.

**Unescaped sites:**

- `src/interfaces/cli/validation.ts` — the stage result output, the per-stage completion output, and the streamed stdout and stderr chunks — tool subprocess output from tsc, eslint, knip, dprint, and markdownlint, and the paths that output names

**Impact:** a value carrying an escape byte (`0x1b`) can reposition the cursor, recolor the terminal, or clear the screen; a value carrying a line feed can forge an additional diagnostic line that reads as if spx emitted it. Whoever controls the named origins controls those bytes.

**Resolution:** compose this node's terminal-destined text through `src/lib/terminal-text/`, declaring each interpolated value authored or external at the point of composition; then add the node's own compliance assertion and co-located evidence that a control-byte-bearing value renders escaped. [`spx/54-diagnose.domain`](spx/54-diagnose.domain/diagnose.spec.md) carries the migrated shape and its evidence.

**Skills:** `/apply`, `/test-typescript`, `/audit-typescript-code`.

**Revisit condition:** before the next changeset touching this node's terminal output path.

## The full-pipeline skip scenario test settles no Assertion

**Evidence:** `tests/full-pipeline-skip.scenario.l2.test.ts` registers the
validation pipeline's skip-circular and skip-literal scenario cases from
`testing/harnesses/validation/pipeline.ts`. No Assertion of `validation-cli.md`
links it.

**Impact:** The Node's test Evidence includes a test that settles no Assertion of
its spec, and the status claim keys no result to the behavior it checks.

**Settlement condition:** `validation-cli.md` derives a Scenario Assertion for
the behavior the test checks, or an existing Assertion that states it, and that
Assertion links `tests/full-pipeline-skip.scenario.l2.test.ts`.
