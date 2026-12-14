import { describe, it } from "vitest";

import {
  assertSessionEnvironmentErroredSnapshotMapping,
  assertSessionEnvironmentSnapshotMapping,
} from "@testing/harnesses/diagnose/worktree-snapshot-consumers";

describe("the session-environment snapshot mapping derives the current worktree occupancy", () => {
  it(
    "maps occupancy and identity combinations to session-environment verdicts",
    assertSessionEnvironmentSnapshotMapping,
  );

  it(
    "classifies a failed worktree pool snapshot as unknown",
    assertSessionEnvironmentErroredSnapshotMapping,
  );
});
