/**
 * The command-surface boundaries, spec-declared CLI vocabulary, and expected output
 * contract of the `spx verification` command family, written from the governing rules
 * rather than imported from `src/` so the evidence stays independent of the program
 * under test.
 *
 * @module testing/fixtures/verify/verification-surface
 */

export const VERIFICATION_SURFACE_RULE = {
  /** Process exit code of a successful CLI invocation; any other code is a rejection. */
  okExitCode: 0,
  /** The single top-level command family that manages verification runs. */
  rootCommandName: "verification",
  /** Spec-declared subcommand and option vocabulary under `spx verification run`. */
  runCommandName: "run",
  listCommandName: "list",
  compareCommandName: "compare",
  changeFlag: "--change",
  runFlag: "--run",
  inputFlag: "--input",
  verificationTypeFlag: "--verification-type",
  stdinInputSource: "stdin",
  /** Spec-declared file-comparison status words reported by `spx verification run compare`. */
  comparisonPathStatus: {
    changed: "changed",
    unchanged: "unchanged",
  },
  /** Registered verification-type keys in `spx verification run list` reports, sorted ASCII. */
  verificationTypes: ["audit", "probe", "review", "test"],
  /** Diagnostic selector labels and semantic refusal messages checked on `compare` lookup/validation failures. */
  lookupDiagnosticFields: {
    run: "run=",
    change: "change=",
    target: "target=",
  },
  comparisonErrors: {
    runNotInChange: "the Change records no verification run with this run token",
    runAmbiguous: "the Change records more than one verification run with this run token",
    headCommitAbsent: "the run records no head commit, so the paths it judged have no content identity",
  },
  /** Exact sorted option flags declared directly on the root CLI program. */
  allowedRootProgramOptions: ["--directory", "-C"],
  /** Exact sorted names and aliases of every top-level command registered on the CLI program. */
  allowedRootCommandTokens: [
    "agent",
    "compact",
    "config",
    "diagnose",
    "draft",
    "hook",
    "journal",
    "orchestration",
    "release",
    "session",
    "spec",
    "test",
    "v",
    "validation",
    "verification",
    "verification-context",
    "worktree",
  ],
  /** Top-level verb names forbidden from managing verification runs. */
  forbiddenTopLevelVerbs: ["verify"],
  /** Journal-mechanics command names forbidden anywhere under `spx verification`. */
  forbiddenJournalMechanicsCommands: ["append-scope", "append-finding", "event", "journal"],
  /** Option flag fragments that expose journal-mechanics internals under `spx verification`. */
  forbiddenJournalOptionSubstrings: ["journal", "event"],
  /** Exact option flag names that expose append mechanics under `spx verification`. */
  forbiddenJournalOptionNames: ["--append"],
  /** Option flag prefixes that expose append mechanics under `spx verification`. */
  forbiddenJournalOptionPrefixes: ["--append-"],
  /** Exact sorted leaf command paths declared under `spx verification` by its governing rules. */
  allowedCommandPaths: [
    "verification input inspect",
    "verification run batch",
    "verification run compare",
    "verification run finding add",
    "verification run finish",
    "verification run input",
    "verification run list",
    "verification run paths",
    "verification run reconcile",
    "verification run render",
    "verification run scope add",
    "verification run start",
    "verification run status",
    "verification test import-shards",
    "verification test run",
  ],
  /** Exact declared positional arguments for every command (non-leaf and leaf) under `spx verification`. */
  allowedCommandArguments: {
    verification: [],
    "verification input": [],
    "verification input inspect": ["<path>"],
    "verification run": [],
    "verification run batch": [],
    "verification run compare": [],
    "verification run finding": [],
    "verification run finding add": [],
    "verification run finish": [],
    "verification run input": [],
    "verification run list": [],
    "verification run paths": [],
    "verification run reconcile": [],
    "verification run render": [],
    "verification run scope": [],
    "verification run scope add": [],
    "verification run start": [],
    "verification run status": [],
    "verification test": [],
    "verification test import-shards": ["<dir>", "[paths...]"],
    "verification test run": ["[paths...]"],
  },
} as const;
