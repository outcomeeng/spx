/**
 * The Verifier kinds `spx verification run start --verifier <kind>:<id>` accepts, as the Compliance rule of
 * `record-run` states them, copied from the rule rather than from the registry that validates them, and
 * kinds close to an accepted one that the command refuses.
 */
export const VERIFIER_KIND_RULE = {
  accepted: ["person", "agent"],
  refused: ["persons", "agents", "Person", "Agent"],
} as const;
