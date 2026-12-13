---
id: 01a271d0-a510-73d4-8af5-ea3d71ba1819
malleability: implementation
---

# Resume

PROVIDES fast discovery and resume launch of recent coding-agent sessions across every registered harness driver declaring resume support, scoped to the current worktree or to an explicitly recorded branch for drivers whose transcript metadata carries branch identity
SO THAT users working in Git worktrees
CAN continue the right coding-agent conversation through `spx agent resume` after a terminal restart, without recalling which harness or session it was

## Test.Scenario: resume discovery and launch

- [worktree-scoped-discovery](tests/driver-resume.scenario.l1.test.ts):
  - Given `spx agent resume` runs from a subdirectory of a Git worktree
  - When candidates are discovered across registered harness drivers
  - Then sessions whose recorded working directory resolves inside the same local worktree root are included and sessions from sibling worktrees are excluded
- [branch-scoped-discovery](tests/driver-resume.scenario.l1.test.ts):
  - Given `spx agent resume --branch <name>` runs
  - When candidates are discovered
  - Then sessions from drivers declaring branch metadata whose initial recorded branch equals `<name>` are included regardless of worktree, while sessions from drivers without recorded branch identity are excluded
- [interactive-picker-launch](tests/driver-resume.scenario.l1.test.ts):
  - Given matching sessions from multiple registered harness drivers exist
  - When `spx agent resume` runs in an interactive terminal
  - Then the user can choose one candidate and SPX launches that candidate through its harness driver's native resume command
- [record-reader-worktree-inclusion](tests/record-scope.scenario.l1.test.ts):
  - Given a session of a harness driver declaring a working-directory record reader whose opening metadata records a working directory outside the invocation worktree while a working-directory record within the bounded metadata head or activity tail resolves inside the same local worktree root
  - When `spx agent resume` runs in worktree scope
  - Then the session is included and its candidate working directory is the newest such in-scope record

## Test.Mapping: [resume-modes-and-windows](tests/resume.mapping.l1.test.ts)

Resume mode flags, scope composition, activity window, and conflicting mode flags map to deterministic discovery and presentation behavior.

| Case              | Input flags                                        | Behavior                                                                                                         |
| ----------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| output-modes      | default, `--latest`, `--list`, `--json`            | default opens picker, `--latest` launches newest match, `--list` prints text list, `--json` prints JSON matches  |
| scope-composition | worktree or `--branch <name>` with any output mode | every scope composes orthogonally with default, `--latest`, `--list`, and `--json`                               |
| activity-window   | default window or explicit `--since <duration>`    | default window applies when omitted; explicit `--since` admits only newest parseable tail activity inside window |
| conflicting-modes | more than one mutually exclusive mode flag         | non-zero diagnostic telling the user to choose one resume mode with zero native harness launch                   |

## Test.Mapping: [resume-scope-and-launch](tests/driver-resume.mapping.l1.test.ts)

Resume scope selects eligible registered harness drivers, and each candidate maps to its harness driver's declared native resume command launched from the candidate's resolved working directory.

| Case           | Input                  | Result                                                                                                        |
| -------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| worktree-scope | no scope flag          | selects sessions from every registered resume-capable driver in the current worktree                          |
| branch-scope   | `--branch <name>`      | selects sessions matching initial recorded branch from branch-capable drivers and excludes branchless drivers |
| native-launch  | any selected candidate | launches from the candidate's resolved working directory using its registered harness driver's launch command |

## Test.Mapping: [working-directory-records](tests/record-scope.mapping.l1.test.ts)

Where a registered harness adapter declares a working-directory record reader, supported record shapes map to filesystem working-directory paths.

| Case       | Record shape                                   | Resolved working directory                  |
| ---------- | ---------------------------------------------- | ------------------------------------------- |
| plain-path | record carrying a plain-path working directory | that filesystem path                        |
| file-uri   | record carrying a file-URI working directory   | the file URI decoded to its filesystem path |

## Test.Compliance: eligibility and bounds

- [per-harness-candidate-cap](tests/driver-resume.compliance.l1.test.ts): ALWAYS: within the active scope and activity window, at most the five sessions with the newest known transcript activity per registered harness driver are shown; without explicit `--since`, sessions without a parseable transcript activity timestamp fill remaining per-driver slots after timestamped sessions, while explicit `--since` excludes them.
- [mtime-window-prefilter](tests/resume.compliance.l1.test.ts): ALWAYS: only sessions whose file modification time falls within the active recent-session window are read, so a session whose file is older than the window or carries a future modification time does not surface.
- [since-duration-validation](tests/resume.compliance.l1.test.ts): ALWAYS: `--since <duration>` accepts a positive duration parsed by the declared duration-parser dependency; a number without a unit is rejected with a non-zero diagnostic naming the missing unit and an accepted form such as `120m`, an unreadable value with a diagnostic naming it an invalid duration, and a zero, negative, non-finite, or unsafe duration with a diagnostic naming that condition; each diagnostic carries one `Error:` prefix, and no native launch happens.
- [stderr-control-byte-escaping](tests/resume.compliance.l1.test.ts): ALWAYS: a caught error's message reaches standard error with every C0 control byte and DEL rendered as its `\xNN` escape and under one `Error:` prefix, so a message carrying a terminal command or forged line renders inert and no second diagnostic line appears.
- [explicit-since-tail-timestamp](tests/resume.compliance.l1.test.ts): ALWAYS: when `--since` is explicit, file modification time only bounds transcript reads; candidate eligibility is decided by the newest parseable timestamp in the bounded transcript tail, and activity before the cutoff does not surface.
- [single-scope-reference-resolution](tests/resume.compliance.l1.test.ts): ALWAYS: candidate discovery resolves the active scope's reference once — the invocation worktree root for worktree scope, the target name for branch scope — and classifies each candidate from its own recorded working directory or branch, never resolving a worktree root per candidate.
- [bounded-head-tail-parsing](tests/resume.compliance.l1.test.ts): ALWAYS: a candidate is identified from its transcript's opening metadata, and its activity timestamp is identified from a bounded transcript tail scan when present, never by parsing the whole transcript.
- [record-reader-bounded-window](tests/record-scope.compliance.l1.test.ts): ALWAYS: worktree-scope classification reads working-directory records within the bounded metadata head and activity tail where the harness adapter declares a working-directory record reader, and includes a session when its opening recorded working directory or any such record resolves inside the invocation worktree root.
- [session-id-deduplication](tests/resume.compliance.l1.test.ts): ALWAYS: sessions sharing one session id collapse to a single candidate, the source with the newest transcript activity.

## Test.Compliance: harness contracts and TTY

- [top-level-interactive-only](tests/resume.compliance.l1.test.ts): ALWAYS: resume candidates include only top-level interactive transcripts eligible for each harness driver's interactive resume command, excluding non-interactive execution transcripts and subagent-thread transcripts.
- [source-path-resumable-sessions](tests/driver-resume.compliance.l1.test.ts): ALWAYS: for a harness driver whose resume contract targets a versioned opening session row and source file path, candidates carry the opening session id and recorded working directory, launch from the exact discovered source path, and honor explicit activity windows from the bounded tail without requiring the opening row to remain in the tail.
- [driver-declared-store-paths](tests/driver-resume.compliance.l1.test.ts): ALWAYS: each registered harness driver's session store is read from its declared agent-home environment variable precedence before its user-scope fallback directory.
- [no-branchless-store-enumeration](tests/driver-resume.compliance.l1.test.ts): NEVER: branch-scoped discovery enumerates a session store for a harness driver whose transcript metadata carries no branch identity.
- [tty-required-for-picker](tests/resume-cli.compliance.l1.test.ts): ALWAYS: when default interactive resume mode runs without stdout or stdin attached to a TTY, `spx agent resume` writes a diagnostic to stderr naming that an interactive terminal is required, writes nothing to stdout, and exits non-zero per [spx/13-cli.enabler/21-terminal-ui.adr.md](spx/13-cli.enabler/21-terminal-ui.adr.md).

## Test.Scenario: real boundary

- [agrees-with-real-file-system](tests/resume.scenario.l2.test.ts):
  - Given one transcript per resume-capable registered harness driver recorded inside a worktree and one of each recorded outside it, once in memory with scripted git answers and once in temporary agent homes beside a temporary git worktree
  - When `spx agent resume --list` runs from a subdirectory of that worktree over each
  - Then both list exactly the sessions recorded inside the worktree

## Audit: test infrastructure and purity

- transcript-store: ALWAYS: `testing/harnesses/agent/` owns the in-memory transcript store this Node's level-1 tests inject, which serves directory listings, modification times, transcript heads, tails, and whole texts; a test of this Node that builds its own fails.
- no-harness-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or harness-specific environment variable.
