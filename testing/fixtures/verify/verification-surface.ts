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
} as const;
