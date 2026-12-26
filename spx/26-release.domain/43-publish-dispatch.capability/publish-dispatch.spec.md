---
id: 01a2b33f-f0dc-721d-8b6d-ffca420b4b26
---

# Publish Dispatch

PROVIDES governed publication of a release, from the check of its tag against the package version to a provenance-bearing publish that carries the release's generated notes and documentation
SO THAT a tagged release
CAN reach its registry with verified provenance, its release notes, and its updated documentation

## Assertions

### Test.Scenario: tag and artifacts

- tag-names-version:
  - Given a release tag and the package version
  - When publish dispatch verifies them
  - Then it proceeds only when the tag equals the package version prefixed with `v`, as tag `v1.2.3` does for version `1.2.3`, and fails otherwise
- tag-without-commit:
  - Given a release tag that names no commit in the product repository
  - When `spx release publish` resolves the tagged commit
  - Then publication fails
- changelog-at-tag:
  - Given a product checkout whose changelog file differs from the changelog committed at the release tag
  - When `spx release publish` reads the release artifacts
  - Then the changelog it validates is the one committed at the tagged commit, whatever the checkout's changelog file holds
- changelog-is-directory:
  - Given a configured changelog path that names a committed directory
  - When `spx release publish` reads the changelog at the release tag
  - Then publication fails

### Test.Scenario: publication

- package-then-release:
  - Given a verified release tag, committed generated release artifacts, and registry publication authority
  - When `spx release publish` completes
  - Then the package registry contains the release with provenance, and GitHub exposes one release for that tag whose title names the tag, whose target is the tagged commit containing the generated documentation, and whose body equals the exact validated changelog section for the released version
- repeat-reconciles:
  - Given the package registry already contains the same release identity while the matching GitHub Release is absent or carries different generated content
  - When `spx release publish` is invoked again
  - Then it performs no duplicate package publication and reconciles the GitHub Release to the exact validated changelog section
- other-release-in-registry:
  - Given the package registry contains the release version under a name, version, or commit that does not match the verified release
  - When `spx release publish` runs
  - Then publication fails and the GitHub Release remains unchanged
- failure-reported:
  - Given a publication that fails
  - When `spx release publish` reports the failure
  - Then standard error carries the failure message escaped and unabridged, and the process exits non-zero

### Test.Compliance: package and hosted release

- registry-record-confirmed: ALWAYS: package publication confirmation compares an existing registry record with the verified package name, version, tagged commit identity, and provenance requirements before treating the package as published
- confirmation-reads: ALWAYS: a fresh publication's confirmation classifies each read before it waits: no record yet, or a record matching the verified name, version, and tagged commit but carrying no provenance, is re-read under a bounded backoff, while a record naming another name, version, or commit fails at once with the differing field named, and an exhausted backoff fails the publication with the hosted release unchanged
- exact-changelog-section: ALWAYS: changelog-section extraction returns the exact validated section for the verified release version and rejects changelogs that omit that version or define it more than once
- hosted-release-reconciled: ALWAYS: GitHub Release reconciliation derives the tag, title, target commit, and body from verified release inputs and occurs only after package confirmation succeeds

### Test.Compliance: authority

- workflow-authority: ALWAYS: the publication workflow installs the packaged CLI's runtime dependencies and invokes `spx release publish` with the tag that triggered the run, only after deterministic verification, and grants the publication job `contents: write` and `id-token: write`, while every other job retains read-only repository contents
- unfinished-command-fails: NEVER: a package-registry or repository-host command that cannot be spawned or is terminated by a signal is treated as a completed run; publication fails, while a completed command reports its own exit code
- changelog-path-contained: NEVER: a configured changelog path that escapes the product directory or names the directory itself is read at the release tag; publication rejects it, while a path inside the product directory maps to its committed tree path
- tagged-checkout-only: NEVER: a package publication is attempted from a product checkout whose head is not the tagged commit; `spx release publish` fails before any package-registry or repository-host request

### Audit: outcome of a dispatch

- build-provenance: ALWAYS: the package reaches the registry through its trusted publishing, with build provenance; a publish call without the provenance request, or one that uses a stored registry token, fails.
- published-and-exposed: ALWAYS: a dispatch that reports success has confirmed the package with provenance and reconciled exactly one GitHub Release for the tag; a path to success that skips one of the two fails.
- repeat-converges: ALWAYS: a repeated dispatch with the same verified inputs ends in the same registry and GitHub state; a second publish call for a package the registry already holds fails.

### Audit: orchestration

- injected-publishers: ALWAYS: the orchestration receives release data, the changelog section, both publishers and the wait between attempts as inputs; a timer, or a publisher it builds itself, fails.
- transport-with-backend: ALWAYS: calls of the package registry and of the repository host stand with their backends, behind the injected publishers; such a call in `src/domains/release/` or `src/commands/release/` fails.
- no-prose-in-publication: NEVER: publication calls a model, writes release prose again, or takes the text of a GitHub Release from anywhere but the validated changelog section; each such step fails.
- no-logic-in-workflow: NEVER: a workflow script checks release identity, extracts the changelog section, classifies retries or reconciles the GitHub Release itself; each such script fails, since `spx release publish` owns all four.
- no-module-substitution: NEVER: a test replaces a module or the file system in place of the injected publishers; each such replacement fails.
