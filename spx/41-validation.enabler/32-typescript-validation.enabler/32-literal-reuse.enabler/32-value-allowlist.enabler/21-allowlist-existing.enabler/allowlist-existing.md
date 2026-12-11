# Allowlist Existing

PROVIDES the bulk-silence adoption helper — records every current literal-reuse finding's value into the product's `validation.literal.values.include` in one operation, deduplicating against existing entries and preserving the original config file format
SO THAT product repositories carrying pre-existing literal-reuse duplications
CAN absorb the existing violations into configured allowlist entries without remediating every pre-existing duplication before the stage produces signal

## Assertions

### Scenarios

- Given a product repository with one or more current findings, when the user runs `spx validation literal --allowlist-existing`, then every distinct value currently flagged is appended to `validation.literal.values.include` in the product's `spx.config.*` file (creating the file or `validation.literal.values` section if absent, deduplicating against existing entries, sorted alphabetically), and a subsequent `spx validation literal` run against the unchanged source reports zero findings ([test](tests/allowlist-existing.scenario.l1.test.ts))
- Given `validation.paths.exclude` removes files from the literal-reuse scope, when the user runs `spx validation literal --allowlist-existing`, then values found only under excluded paths are not appended to `validation.literal.values.include` ([test](tests/allowlist-existing.scenario.l1.test.ts))
- Given multiple `spx.config.*` files exist at the product directory, when `--allowlist-existing` runs, then it returns the same ambiguity error as `resolveConfig` (naming every detected file) and writes nothing ([test](tests/allowlist-existing.scenario.l1.test.ts))

### Compliance

- ALWAYS: `--allowlist-existing` writes only to `validation.literal.values.include` — never to `validation.literal.values.presets`, `validation.literal.values.exclude`, or any other section of `spx.config.*` ([test](tests/allowlist-existing.compliance.l1.test.ts))
- ALWAYS: `--allowlist-existing` preserves the detected `spx.config.*` file format and reads/writes config content through `src/config/` format APIs ([test](tests/allowlist-existing.compliance.l1.test.ts))
- ALWAYS: `--allowlist-existing` is idempotent — running it twice in succession against unchanged source yields the same `include` set ([test](tests/allowlist-existing.compliance.l1.test.ts))
- NEVER: `--allowlist-existing` removes or reorders existing `include` entries — it only appends new values, deduplicating against the existing set ([test](tests/allowlist-existing.compliance.l1.test.ts))

### Test.Scenario: real boundary

- [agrees-with-real-file-system](tests/allowlist-existing.scenario.l2.test.ts):
  - Given a product with one reused literal and a config file that holds one other section, once in memory with scripted git answers and once in a temporary git repository
  - When `spx validation literal --allowlist-existing` runs over each
  - Then both config files hold that section unchanged and the literal as the one entry of `validation.literal.values.include`
