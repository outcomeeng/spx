---
id: 01a271d0-a510-73d4-8af5-ea3eeb0f4e75
malleability: implementation
---

# Search

PROVIDES coding-agent session search over the agent-native transcript stores of every registered harness driver declaring search support
SO THAT users and diagnostic surfaces operating in a product worktree
CAN find agent-native sessions by handoff pickup markers, literal transcript content, agent session id, branch association, and harness kind without treating SPX handoff session files as agent sessions

## Test.Scenario: search discovery and attribution

- [bare-pool-product-root](tests/search.scenario.l1.test.ts):
  - Given `spx agent search` runs in a worktree of a bare-repository pool
  - When the default search scope resolves
  - Then the Git common-dir product root is returned rather than the local worktree root, per [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md)
- [pickup-marker-product-scoped](tests/search.scenario.l1.test.ts):
  - Given top-level transcripts across registered search-capable harness drivers inside the current product scope plus a transcript outside that scope
  - When `spx agent search --pickup-id <id>` runs
  - Then only product-scoped top-level agent sessions whose transcript contains the exact pickup marker are returned
- [json-result-fields](tests/search.scenario.l1.test.ts):
  - Given a matching search result
  - When `spx agent search --json` runs
  - Then the JSON output exposes the harness kind, agent session id, current working directory, source transcript path, modification time, updated timestamp, branch, and match reasons for that result
- [worktree-checkout-branch-association](tests/search.scenario.l1.test.ts):
  - Given a top-level session of any registered search-capable harness driver whose current working directory is inside a same-product worktree checked out on the requested branch while its transcript records no occurrence of that branch
  - When `spx agent search --branch <name> --json` runs
  - Then the session is returned with `branch` in its match reasons
- [subagent-branch-parent-attribution](tests/search.scenario.l1.test.ts):
  - Given a subagent transcript of a harness driver declaring subagent-to-parent attribution whose parent top-level session exists and whose branch metadata names the requested branch
  - When `spx agent search --branch <name> --json` runs
  - Then the parent top-level session is returned with the branch-evidence current working directory and `branch` in its match reasons, and the subagent transcript is not returned as its own row

## Test.Scenario: real boundary

- [ripgrep-locator-matches-store](tests/locator.scenario.l2.test.ts):
  - Given a temporary store holding one transcript whose text carries the needle and one whose text does not
  - When the ripgrep transcript locator runs over that store
  - Then it names exactly the first transcript
- [agrees-with-real-file-system](tests/locator.scenario.l2.test.ts):
  - Given two transcripts that carry one literal, one recorded inside the product and one outside it, once in memory with a scripted locator and scripted git answers and once in temporary agent homes that real ripgrep searches beside a temporary git repository
  - When `spx agent search --contains <literal> --json` runs over each
  - Then both return exactly the session recorded inside the product

## Test.Mapping: [search-selectors](tests/search.mapping.l1.test.ts)

Each search CLI selector maps to its exact needle, scope, adapter filter, and reach-window semantics.

| Case         | Selector                      | Behavior                                                                                                                         |
| ------------ | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| pickup-id    | `--pickup-id <id>`            | exact content search for `<PICKUP_ID><id></PICKUP_ID>`                                                                           |
| contains     | `--contains <lit>`            | literal transcript content search                                                                                                |
| session-id   | `--session-id <id>`           | locates `<id>` as needle across every search store and returns the session whose opening metadata carries `<id>`                 |
| branch       | `--branch <name>`             | associates via per-record or opening branch metadata, same-product worktree roots, accepted commands, and declared subagent refs |
| agent-filter | `--agent <kind>`              | restricts search to the selected registered harness adapter set                                                                  |
| limits       | `--limit`, `--since`, `--all` | bounds result count and transcript file modification-time reach window (`--all` removes the reach bound)                         |

## Test.Mapping: [locator-run-outcomes](tests/locator-run.mapping.l1.test.ts)

The transcript locator maps each ripgrep run exit status to its structured outcome.

| Case        | Ripgrep outcome        | Locator result                             |
| ----------- | ---------------------- | ------------------------------------------ |
| matched     | matches found          | printed transcript paths                   |
| no-match    | no matches             | empty path set                             |
| error       | non-match error exit   | locator failure carrying diagnostic output |
| unstartable | executable unstartable | unavailable diagnostic                     |

## Test.Mapping: [locator-availability](tests/locator-availability.mapping.l1.test.ts)

When ripgrep cannot be started, locator-dependent selectors fail before reading transcripts while selector-free listings succeed.

| Case          | Invocation                                                     | Outcome                                                       |
| ------------- | -------------------------------------------------------------- | ------------------------------------------------------------- |
| needle-query  | any of `--contains`, `--pickup-id`, `--branch`, `--session-id` | non-zero diagnostic naming ripgrep with zero transcript reads |
| selector-free | no needle selector                                             | returns listing results from opening metadata                 |

## Test.Mapping: [locator-runner-outcomes](tests/locator-runner.mapping.l1.test.ts)

The ripgrep process runner maps each OS process termination state to a typed run result.

| Case        | Process outcome         | Runner result                                |
| ----------- | ----------------------- | -------------------------------------------- |
| unstartable | spawn failure           | unstartable result                           |
| signaled    | terminated by OS signal | failed run whose diagnostic names the signal |
| exited      | normal process exit     | exit status and captured output              |

## Test.Property: association, identity, and reach window

- [branch-record-reader](tests/branch-association.property.l1.test.ts): A session whose harness adapter declares a transcript record reader and whose transcript records the requested branch in any record is returned by `spx agent search --branch <name>`, carrying the working directory recorded alongside that branch and `branch` among its match reasons, whichever position that branch occupies and whichever field path that record carries its working directory under.
- [store-placement-independent](tests/store-placement.property.l1.test.ts): A session whose harness adapter declares a transcript record reader and whose transcript records evidence for the requested selector is returned whichever session-store directory holds that transcript.
- [session-id-universal](tests/session-identity.property.l1.test.ts): A session whose opening metadata carries the requested id is returned by `spx agent search --session-id <id>` whichever harness adapter holds it, whichever product the invocation addresses, and whichever working directories its transcript records, reporting an in-product recorded working directory when present and its opening working directory otherwise; the session id reaches a store solely as the locator's needle, never as a path component.
- [selector-needle-line-free](tests/selector-needle.property.l1.test.ts): A selector value that is empty or carries a line terminator is rejected with a non-zero diagnostic before any store read or locator call, for every needle selector and every such value.
- [nul-terminated-paths](tests/locator-run.property.l1.test.ts): The NUL-terminated path list ripgrep prints parses to exactly the paths it printed, for every path set including paths carrying line terminators.
- [reach-window-mtime-owned](tests/reach-window.property.l1.test.ts): `spx agent search --since <duration>` admits exactly the sessions whose transcript file modification time falls within that duration; absent `--since` and `--all`, search bounds candidates by modification time to a search-owned thirty-day window independent of `spx agent resume`.

## Test.Compliance: bounds and exclusions

- [no-unrelated-branch-match](tests/branch-association.compliance.l1.test.ts): NEVER: a session whose transcript records no occurrence of the requested branch and whose recorded working directories all lie outside the invocation product, or whose transcript records the requested branch only alongside out-of-product working directories, is returned for `spx agent search --branch <name>`.
- [locator-bounds-past-head](tests/locator-bound.compliance.l1.test.ts): NEVER: a locator-dependent selector reads a transcript past its metadata head that the locator did not name for that invocation, in candidate scanning or in branch-evidence collection.
- [no-locator-on-branchless-store](tests/locator-bound.compliance.l1.test.ts): NEVER: a branch selector runs the locator over a store whose harness adapter declares no transcript-borne branch evidence.
- [content-only-skips-unlocated-heads](tests/scan-bound.compliance.l1.test.ts): NEVER: a search whose only selector is content reads a transcript's structural session metadata when the locator did not name that transcript, and `spx agent search` never reads any transcript's full content when the invocation carries no selector.
- [no-project-dir-listing](tests/store-listing.compliance.l1.test.ts): NEVER: a content or session-id selector without a branch selector lists a session-store project directory; its candidates come from the locator's result sets and the store root alone.
- [since-duration-rejected](tests/reach-window.compliance.l1.test.ts): NEVER: `spx agent search` accepts an invalid, zero, negative, non-finite, or unsafe `--since` duration; a number without a unit is rejected with a non-zero diagnostic naming the missing unit and an accepted form such as `120m`, an unreadable value with a diagnostic naming it an invalid duration, and a zero, negative, non-finite, or unsafe duration with a diagnostic naming that condition; each diagnostic carries one `Error:` prefix and is emitted before any result reaches standard output.

## Test.Compliance: search semantics

- [driver-declared-store-paths](tests/search.compliance.l1.test.ts): ALWAYS: each registered search-capable harness driver reads its session store from its declared agent-home environment variable precedence before its user-scope fallback directory.
- [product-scoped-selectors](tests/search.compliance.l1.test.ts): ALWAYS: pickup-marker, literal-content, agent-session-id, and harness-kind searches reach every worktree of the invocation's product without a branch selector; a pickup-marker or literal-content search whose adapter declares a record reader excludes a top-level session whose recorded working directories all lie outside that product, a harness-kind search excludes one whose opening working directory lies outside it, and an agent-session-id search excludes neither.
- [default-search-discipline](tests/search.compliance.l1.test.ts): ALWAYS: default search is product-scoped, excludes agent subagent transcripts, bounds output by recent-session and result-count limits, and searches only agent-native transcript stores rather than `.spx/sessions/` SPX handoff session files.
- [branch-association-sources](tests/search.compliance.l1.test.ts): ALWAYS: branch-associated search returns only top-level sessions associated with the requested branch through transcript branch metadata (per-record where a record reader is declared, opening record otherwise), same-product worktree checkout roots, accepted top-level transcript command evidence, or declared subagent branch attribution; branch existence alone never returns a session, and subagent transcripts are never returned as result rows.

## Audit: search purity

- no-harness-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or harness-specific environment variable.
