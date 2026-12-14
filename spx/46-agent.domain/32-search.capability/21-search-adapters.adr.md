# Agent Search Adapters

CONSTRAINS coding-agent session search across native transcript stores, selector candidacy, per-record scope and branch association, subagent attribution, and the native transcript locator boundary
TO one static, typed adapter set driven by the coding-agent harness substrates under [spx/33-harness-environment.substrate/harness-environment.spec.md](spx/33-harness-environment.substrate/harness-environment.spec.md) and one injected `TranscriptLocator` port backed in production by ripgrep through `src/lib/ripgrep/` wired at the command layer per [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md), keeping per-record working-directory/branch parsing, command evidence, and subagent attribution strictly bound to adapters that declare those evidence forms
SO THAT search stays within the native locator's I/O bound without in-process full-store scanning, remains exhaustive and harness-agnostic across every registered driver, and never treats store directory naming or unlocated transcripts as a substitute for declared transcript evidence

## Test.Mapping: locator-and-adapter-contracts

Each registered search adapter maps its harness kind to its declared native store collector, metadata reader, and declared evidence forms; the production locator interprets ripgrep outcomes deterministically and fails closed when unavailable.

| Case             | Condition                                                                    | Result                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| adapter-contract | any registered search-capable harness kind                                   | maps to its declared store collector, metadata reader, optional record reader, and declared evidence forms        |
| locator-exit     | ripgrep exits found, no match, error, or unstartable                         | found -> printed paths; no match -> empty set; error -> failure with diagnostic; unstartable -> unavailable error |
| locator-missing  | ripgrep executable cannot be started on selector vs selector-free invocation | locator-dependent selectors fail naming ripgrep with zero transcript reads; selector-free listing returns results |

## Test.Property: selector identity and locator bounds

- record-reader-branch-sequence: For every transcript whose harness adapter declares a record reader, recording the requested branch in any record matches `--branch` and reports the working directory recorded alongside it, independent of record position or field path.
- session-id-scope-independence: For every registered harness adapter and invocation product, `--session-id <id>` returns the session whose opening metadata carries `<id>`, reporting an in-product recorded working directory when present and the opening working directory otherwise; `<id>` reaches the store solely as a locator needle, never as a path component.
- needle-line-validation: For every needle selector, an empty value or one carrying a line terminator fails with a diagnostic before any locator call or store read.
- nul-path-parsing: For every NUL-separated path list ripgrep prints, including paths carrying line terminators, parsing yields the exact printed path set.
- independent-search-reach-window: For every default search invocation, the search-owned transcript modification-time reach window varies independently of `spx/46-agent.domain/21-resume.capability/resume.spec.md`'s activity window.

## Test.Compliance: locator and evidence bounds

- locator-bounds-head-reads: NEVER: a locator-dependent selector reads a transcript past its metadata head that the locator did not name for that invocation, in candidate scanning or branch-evidence collection.
- selector-free-head-only: NEVER: a selector-free search reads any transcript past its metadata head.
- branch-locator-declared-only: NEVER: a branch selector runs the locator over a store whose harness adapter declares no transcript-borne branch evidence; drivers without transcript branch metadata associate with branches solely through same-product worktree roots, never from branch existence or incidental content.
- no-project-dir-listing-for-needles: NEVER: a content or session-id selector without a branch selector lists a session-store project directory; candidacy comes solely from locator results and the store root.
- store-layout-non-filtering: ALWAYS: a session-store directory name whose encoded working directory lies outside the invocation product scope still yields its transcripts as candidates when the selector's evidence is transcript-borne.
- declared-evidence-forms-only: ALWAYS: transcript command evidence and subagent-to-parent attribution apply only to harness adapters whose transcript contract declares those evidence forms.

## Audit: search adapter architecture

- static-exhaustive-adapters: ALWAYS: the supported search-adapter vocabulary and adapter selection are static, typed, and exhaustive over the registered harness drivers.
- ripgrep-invocation-hardening: ALWAYS: the locator invocation names files only, treats the needle as a fixed string, treats every file as text, searches hidden and ignored paths, ignores user ripgrep configuration, suppresses messages, NUL-terminates paths, restricts the search to transcript files, and passes the needle as a pattern option and roots after an end-of-options marker.
- pure-locator-domain-boundary: ALWAYS: locator argument composition, output parsing, and exit-status interpretation are pure functions in the search domain; ripgrep is started only inside `src/lib/ripgrep/` behind an injected process dependency, wired at the command layer per [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md).
- injected-store-and-locator: ALWAYS: session-store filesystem operations, the transcript locator, and worktree-association dependencies cross typed dependency-injection boundaries, and tests never replace them via module mocking.
- no-session-id-scope-gate: NEVER: a product-scope check decides whether a session-id selector yields a result; scope selects only which recorded working directory the located session reports.
- no-store-layout-or-inprocess-scan: NEVER: a store-collector filter derived from directory-name encoding or an in-process scan of transcript bytes decides selector candidacy.
- no-harness-named: NEVER: this ADR names a concrete coding-agent harness, agent id, CLI binary, or harness-specific environment variable.
