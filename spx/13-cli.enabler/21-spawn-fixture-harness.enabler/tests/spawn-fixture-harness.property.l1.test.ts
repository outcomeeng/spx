import { describe, expect, it } from "vitest";

import {
  arbitraryUnknownSignalName,
  SPAWN_FIXTURE_EXPECTED_UNKNOWN_EXIT_CODE,
} from "@testing/generators/process-lifecycle/spawn-fixture";
import { resolveSpawnFixtureExitCode } from "@testing/harnesses/process-lifecycle/spawn-fixture-exit";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";

describe("Property: spawn fixture signal exit resolution", () => {
  it("returns exit code -1 for every signal name absent from Node's signal table", () => {
    assertProperty(
      arbitraryUnknownSignalName(),
      (signalName) => {
        expect(resolveSpawnFixtureExitCode(null, signalName)).toBe(SPAWN_FIXTURE_EXPECTED_UNKNOWN_EXIT_CODE);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
