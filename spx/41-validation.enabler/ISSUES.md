# Known Issues: 41-validation.enabler

## Documentation follow-up: validation env toggles moved to config

`KNIP_VALIDATION_ENABLED` and `LITERAL_VALIDATION_ENABLED` are no longer
validation controls. Projects configure these stages through `spx.config.*`:

- `validation.knip.enabled`
- `validation.literal.enabled`

**Migration impact:** projects that enabled Knip with
`KNIP_VALIDATION_ENABLED=1` must set `validation.knip.enabled: true`. Projects
that disabled literal validation with `LITERAL_VALIDATION_ENABLED=0` must set
`validation.literal.enabled: false`.

**Current release state:** `package.json` on `origin/main` declares `0.6.8`,
tag `v0.6.8` exists, `npm view @outcomeeng/spx version` reports `0.6.7`, and
tag `v0.6.5` contains the validation config-descriptor replacement. This
repository has no root `CHANGELOG.md` artifact; release-notes generation is
itself pending under `spx/26-release.enabler/32-release-notes.enabler/`.

**Revisit condition:** include this migration note when adding a changelog,
release-notes surface, validation configuration docs, or another user-facing
validation migration notice.

## The validation pipeline property test settles no Assertion

**Evidence:** `tests/validation.property.l2.test.ts` registers the validation
pipeline's stable-verdict and additive-verdicts property cases from
`testing/harnesses/validation/pipeline.ts`. No Assertion of `validation.md`
links it.

**Impact:** The Node's test Evidence includes a test that settles no Assertion of
its spec, and the status claim keys no result to the behavior it checks.

**Settlement condition:** `validation.md` derives a Property Assertion for the
behavior the test checks, or an existing Assertion that states it, and that
Assertion links `tests/validation.property.l2.test.ts`.

## Validation warning baseline remains noisy

`pnpm run validate` passed on June 25, 2026 while emitting 89 ESLint warnings across source modules and testing helpers. The warning classes include `sonarjs/cognitive-complexity`, `@typescript-eslint/no-unnecessary-condition`, and `unicorn/prefer-code-point`.

Observed command:

```bash
pnpm run validate
```

Impact: the local gate succeeds, but the warning stream makes validation output harder to scan and can hide new warnings inside a large baseline.

Resolution condition: group the warnings by rule and owning node, then clear or deliberately downgrade them in coherent scoped changes. Keep each cleanup isolated from behavior changes and run the current local validation gate after each batch.

## PDR-11 scope does not cover testing

[`spx/41-validation.enabler/11-tool-based-validation.pdr.md`](spx/41-validation.enabler/11-tool-based-validation.pdr.md) governs aggregate-vs-leaf tool naming under the validation subtree. The same principle applies to `41-test.enabler/` (aggregate tool-agnostic, leaves name tools — pytest, vitest), but the PDR's explicit scope excludes testing.

**Resolution:** Author a sibling PDR for testing, or move this one to the Node that unites validation and testing once the tree has it. Scope: follow-up work.
