/**
 * The command-surface boundaries of the `spx verification` command family, copied from the
 * Compliance rules rather than from `src/interfaces/cli/verify.ts` so the evidence stays
 * independent of the descriptor under test.
 *
 * @module testing/fixtures/verify/verification-surface
 */

export const VERIFICATION_SURFACE_RULE = {
  /** The single top-level command family that manages verification runs. */
  rootCommandName: "verification",
  /** Top-level verb names forbidden from managing verification runs. */
  forbiddenTopLevelVerbs: ["verify"],
  /** Journal-mechanics command names forbidden anywhere under `spx verification`. */
  forbiddenJournalMechanicsCommands: ["append-scope", "append-finding", "event", "journal"],
  /** Option flag fragments that expose journal-mechanics internals under `spx verification`. */
  forbiddenJournalOptionSubstrings: ["journal"],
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
} as const;
