import { describe, expect, it } from "vitest";

import { SPEC_CONTEXT_TARGET_DIAGNOSTIC_PREFIX } from "@/interfaces/cli/spec-context-contract";
import { SPEC_CONTEXT_TARGET_FAILURE_KIND } from "@/lib/spec-tree";
import { contextListFailure, contextListManifest } from "@testing/harnesses/spec/context";
import { withLinkedContextEnv } from "@testing/harnesses/spec/real-context";

describe("Scenario: context operands at the real boundary", () => {
  it("identifies the node whose spec a link points to, and leaves a link out of the product unresolved", async () => {
    await withLinkedContextEnv(async (env, links) => {
      const manifest = await contextListManifest({ targets: [links.insideLink], cwd: env.productDir });
      const failure = await contextListFailure({ targets: [links.escapingLink], cwd: env.productDir });

      expect(new Set(manifest.entries.flatMap((entry) => entry.selections.map(({ target }) => target)))).toEqual(
        new Set([links.nodeTarget]),
      );
      expect(failure).toContain(SPEC_CONTEXT_TARGET_DIAGNOSTIC_PREFIX[SPEC_CONTEXT_TARGET_FAILURE_KIND.UNRESOLVED]);
      expect(failure).toContain(links.escapingLink);
    });
  });
});
