---
id: 01a22985-df49-7076-b97f-414f282bd239
malleability: implementation
---

# Probe Evidence Model

PROVIDES the `probe` verification type: validation of the protocol a probe run executes, the Assertions it observes, the artifacts it retains, the signed trial manifest binding a trusted `driveMode: spx` run, the areas it leaves unexercised, the findings that record a departure, and the terminal verdict
SO THAT an Author running local iteration (`driveMode: caller`) or a trusted CI verifier runner producing merge proof (`driveMode: spx`)
CAN record and seal probe runs under `--verification-type probe` as Verification Runs, refusing every malformed, unsigned, or commit-mismatched payload before it reaches the journal

## Test.Scenario: real boundary

- [agrees-with-real-repository](tests/probe-evidence-model.scenario.l2.test.ts):
  - Given one attested probe run whose protocol, assertion and artifact units and staged payloads are recorded, once against the in-memory file tree and the recording git runner and once against a temporary git repository on the real file system
  - When `finish` records `passed` for each run
  - Then both seal `passed` with the same scope units, judged paths and terminal projection

## Test.Scenario: attested run

- [probe-run-seals](tests/probe-run.scenario.l1.test.ts):
  - Given a probe run started under `--verification-type probe` on the file scope of a `probe.md` inside a Node's `probes/` directory
  - When its `protocol` unit, an `assertion` unit and an `artifact` unit are added as scope evidence, and `finish` records `passed`
  - Then the run seals `passed`, and `status` reports verification type `probe`, the sealed state and terminal status `passed`

## Test.Mapping: [probe-scope-units](tests/probe-scope-units.mapping.l1.test.ts)

A probe scope unit carries `unitKind`, its unit kind, and `subject`, a product-relative path, and the probe scope validator maps each `unitKind` value to the further fields a unit of that kind requires.

| Case        | Further field                                                                                                                                                                                            |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| protocol    | none                                                                                                                                                                                                     |
| assertion   | `slug`, the slug of the row it observes in its subject                                                                                                                                                   |
| artifact    | none                                                                                                                                                                                                     |
| manifest    | `manifest` binding `commitSha`, `skillSubtreeSha`, `sandboxImageDigest`, `harnessBinaryDigests`, `proxyPolicyDigest`, `graderCommitSha`, `canaryBundleDigest`, and `trajectoryDigests`, plus `signature` |
| unexercised | `reason`, why the run left that row or area out                                                                                                                                                          |

## Test.Mapping: [probe-terminal](tests/probe-terminal.mapping.l1.test.ts)

The probe terminal validator maps the terminal status supplied to `finish`, the run's `driveMode`, its recorded manifest standing, and the findings recorded, to what `finish` does.

| Case                 | Terminal status                         | Findings recorded | Manifest standing                                       | `finish`                                                     |
| -------------------- | --------------------------------------- | ----------------- | ------------------------------------------------------- | ------------------------------------------------------------ |
| passed-clean         | `passed`                                | none              | `driveMode: caller`, or `driveMode: spx` with valid sig | seals `passed`                                               |
| spx-missing-manifest | `passed`                                | none              | `driveMode: spx` without verified signed `manifest`     | refuses, naming the missing or unverified `manifest` unit    |
| spx-commit-mismatch  | `passed`                                | none              | `driveMode: spx` whose `commitSha` differs from HEAD    | refuses, naming the `manifest.commitSha` mismatch            |
| passed-with-finding  | `passed`                                | at least one      | any                                                     | refuses, naming `failed` as the status the evidence requires |
| failed-with-finding  | `failed`                                | at least one      | any                                                     | seals `failed`                                               |
| failed-clean         | `failed`                                | none              | any                                                     | refuses, naming `passed` as the status the evidence requires |
| foreign-status       | `approved`, `rejected` or `interrupted` | any               | any                                                     | refuses, naming `passed` and `failed`                        |

## Test.Compliance: probe payloads

- [probe-type-registered](tests/probe-payloads.compliance.l1.test.ts): ALWAYS: `probe` is a verification type of `spx verification run` that registers scope, finding and terminal validators, so `start`, `scope add`, `finding add` and `finish` accept a probe run and `status` advertises `scope add` and `finding add` for an unsealed one.
- [protocol-root](tests/probe-payloads.compliance.l1.test.ts): ALWAYS: a probe run accepts its first scope unit only when the run is file-scoped and the unit is a `protocol` unit whose subject equals the run's file scope and names a `probe.md` directly inside a directory under a Node's `probes/`, and it refuses a `protocol` unit as any later unit.
- [artifact-retained](tests/probe-payloads.compliance.l1.test.ts): ALWAYS: an `artifact` unit's `subject` names a file directly inside the directory of the run's `protocol` unit, in the probe-artifact form `<slug>.<ext>`, other than `probe.md`; the probe scope validator refuses an `artifact` unit whose `subject` lies under that directory's `runs/` or in any other subdirectory of it, and `finish` refuses a probe run that recorded no `artifact` unit, so every sealed probe run retains an artifact separate from its protocol.
- [assertion-observed](tests/probe-payloads.compliance.l1.test.ts): ALWAYS: `finish` refuses a probe run that recorded no `assertion` unit, so every sealed probe run names an Assertion it observed.
- [observed-paths](tests/probe-payloads.compliance.l1.test.ts): ALWAYS: a probe scope unit accepts the type-neutral `judgedPaths` field naming the implementation files the run observed and each lockfile its run used, and the sealed run records those files among the files it judged.
- [departure-finding](tests/probe-payloads.compliance.l1.test.ts): ALWAYS: a probe finding carries `assertionSubject` and `slug`, the `subject` and `slug` of an `assertion` unit recorded in the run; `artifactSubject`, the `subject` of an `artifact` unit recorded in the run that shows the departure; `message`; and `evidence`, holding `observed`, the observation, and `expected`, the expectation.
- [field-named-refusal](tests/probe-payloads.compliance.l1.test.ts): ALWAYS: a probe scope or finding payload that breaks the probe form is refused before any journal event appends, and the reason names the failing payload field path.
- [no-terminal-metadata](tests/probe-payloads.compliance.l1.test.ts): ALWAYS: probe `finish` refuses supplied terminal metadata, so the verdict is the terminal status alone.

## Test.Compliance: signed probe manifests

- [spx-drive-mode-manifest-required](tests/probe-signed-manifest.compliance.l1.test.ts): ALWAYS: a `probe` run whose `driveMode` is `spx` refuses `finish` with `passed` unless it recorded a `manifest` scope unit binding all eight composite tuple digests (`commitSha`, `skillSubtreeSha`, `sandboxImageDigest`, `harnessBinaryDigests`, `proxyPolicyDigest`, `graderCommitSha`, `canaryBundleDigest`, and `trajectoryDigests`) and carrying a signature verified against the configured trusted-runner public key.
- [manifest-binding-and-signature](tests/probe-signed-manifest.compliance.l1.test.ts): ALWAYS: a `manifest` scope unit is refused before any journal event appends when any of the eight digest fields is absent or malformed or when its signature fails verification against the configured trusted-runner public key, and `finish` refuses `passed` when `commitSha` differs from the run's checked-out commit or when a recorded artifact digest disagrees with the manifest's bound digests.
- [caller-drive-mode-iteration-only](tests/probe-signed-manifest.compliance.l1.test.ts): NEVER: a `probe` run recorded with `driveMode: caller` satisfies a `driveMode: spx` signed-manifest requirement or carries merge-proof standing; local workstation runs seal as `driveMode: caller` for Author iteration only.
