import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  AGENT_NAME_EXEMPT_PLACEMENTS,
  AGENT_NAME_LITERAL_CONTEXTS,
  AGENT_NAMES,
  arbitraryExemptAgentNameFixture,
  arbitraryViolatingAgentNameFixture,
} from "@testing/generators/agent-environment/agent-names";
import { findAgentNameLiterals } from "@testing/harnesses/agent-environment/agent-names";

describe("agent-names-in-registry-only", () => {
  it.each(AGENT_NAME_LITERAL_CONTEXTS)("rejects a source file that holds a name as a literal: %s", (context) => {
    fc.assert(
      fc.property(arbitraryViolatingAgentNameFixture(context), (fixture) => {
        const found = findAgentNameLiterals([fixture.file], AGENT_NAMES);

        expect(found.map(({ path, literal }) => ({ path, literal }))).toEqual([
          { path: fixture.file.path, literal: fixture.name },
        ]);
      }),
    );
  });

  it.each(AGENT_NAME_EXEMPT_PLACEMENTS)("leaves a name the rule does not judge: %s", (placement) => {
    fc.assert(
      fc.property(arbitraryExemptAgentNameFixture(placement), (fixture) => {
        expect(findAgentNameLiterals([fixture.file], AGENT_NAMES)).toEqual([]);
      }),
    );
  });
});
