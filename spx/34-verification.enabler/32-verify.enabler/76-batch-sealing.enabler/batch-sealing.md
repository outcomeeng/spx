---
id: 01a26544-37e2-76a4-b518-bcd4371f5422
---

# Batch Sealing

PROVIDES strictly sequential in-process batch sealing of caller-driven verification runs from a single structured manifest
SO THAT verifiers, advisors, and launchers sealing multi-run verification rounds
CAN submit one versioned JSON manifest with optional shared defaults, execute every valid run through the existing verification-run lifecycle handlers without spawning child processes, isolate malformed or failing entries without corrupting valid sibling runs, and collect every sealed run token and per-run diagnostic in one structured JSON report

## Assertions

### Test.Scenario: sequential batch sealing

- seals-valid-runs-sequentially:
  - Given a batch manifest at `schemaVersion` `1` carrying shared `defaults` (`change`, `verifier`) and heterogeneous entries including a changeset review and file audits (each declaring `scope`, `input`, optional `expectations`, `scopes`, optional `findings`, `terminalStatus`, and optional `terminalMetadata`, with deterministic idempotency keys derived per entry when omitted), in an in-memory file tree with a recording git runner
  - When batch sealing runs over the manifest
  - Then entries execute strictly sequentially in manifest order (`concurrency = 1`) through the existing `start`, `scope add`, `finding add`, and `finish` lifecycle handlers with zero child processes spawned, each valid entry seals a run inspectable through `status` and `list`, and the batch returns one structured JSON report carrying `schemaVersion: 1`, `total`, `sealed`, `failed: 0`, and ordered `results` where each sealed entry carries `{ index, id, status: "sealed", runToken, terminalStatus, findingCount, resolvedScope }`
- isolates-malformed-entry:
  - Given a batch manifest containing valid entries before and after an entry whose scope, evidence payload, or terminal status fails validation
  - When batch sealing runs over the manifest
  - Then both valid sibling entries seal normally and remain uncorrupted, the failing entry is recorded in `results` with `{ index, id, status: "failed", runToken, error }` (with `runToken` set to `null` if failure occurred before `start` opened a run, or the opened run token otherwise, and `error` naming the validation reason), and the report reports `failed: 1` alongside the sealed count and every sealed `runToken`

### Test.Mapping: manifest-defaults-and-sources

Batch manifest normalization resolves shared defaults and input/expectations sources into typed per-run lifecycle arguments before execution.

| Case               | Manifest entry and defaults                                                            | Normalized execution input                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| inherits-defaults  | omits `change`, `verifier`, `verificationType`, `scopeType`, or `contentNormalization` | inherits each omitted field from top-level `defaults`                                                           |
| overrides-defaults | sets a field that also appears in top-level `defaults`                                 | uses the entry's explicit field value instead of the default                                                    |
| inline-sources     | provides `input` or `expectations` as an inline JSON string or object                  | passes the inline serialized content directly to `start` without reading an external file                       |
| file-sources       | provides `input` or `expectations` as `{ "file": "<path>" }`                           | reads the referenced file path relative to the effective invocation directory and passes its content to `start` |
| omitted-entry-keys | omits `idempotencyKey` on a scope or finding payload entry inside a manifest run       | derives a deterministic per-entry idempotency key before calling `scope add` or `finding add`                   |

### Test.Compliance: envelope and isolation

- preflight-envelope-rejection: ALWAYS: malformed JSON, an unsupported or missing `schemaVersion`, a missing or empty `runs` array, an invalid `defaults` object, or duplicate non-empty entry `id` values are rejected pre-flight before any run starts, opening zero runs in storage

### Audit: module boundaries

- pure-manifest-parsing: ALWAYS: batch manifest parsing, envelope validation, defaults merging, and batch report shaping live in `src/domains/verify/batch-seal.ts` as pure functions with no filesystem, git, process, or command-layer imports
- single-validation-source: NEVER: batch sealing duplicates scope, finding, or terminal metadata validation or spawns child processes; `src/commands/verify/batch-seal.ts` delegates each entry strictly sequentially (`concurrency = 1`) through the existing verify command handlers and evidence-validator registry via injected dependencies

### Test.Scenario: real boundary

- agrees-with-real-repository:
  - Given a multi-run batch manifest holding one valid file-audit run and one malformed sibling entry, once in the in-memory file tree against the recording git runner and once in a temporary git repository on the real file system
  - When batch sealing runs over each
  - Then both seal the valid run, isolate the malformed entry with matching `results` structure and `failed: 1`, and `status` reports the sealed run token as sealed
