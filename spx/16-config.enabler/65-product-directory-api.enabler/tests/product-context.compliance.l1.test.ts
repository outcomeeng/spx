import { describe, expect, it } from "vitest";

import { arbitraryProductContextCase } from "@testing/generators/config/product-context";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { parseProductContextJsonConfig, productContextTestingConfig } from "@testing/harnesses/product-context/cli";
import { observeDirtyCallerProductContextInMemory } from "@testing/harnesses/product-context/in-memory";

describe("product context compliance", () => {
  it("resolves config from -C target instead of a dirty unrelated caller worktree", async () => {
    const scenario = sampleGeneratedValue(arbitraryProductContextCase());
    const { productDir, result } = await observeDirtyCallerProductContextInMemory(scenario);

    expect(result.exitCodes).toEqual([0]);
    expect(result.stderr).toHaveLength(0);
    expect(productContextTestingConfig(parseProductContextJsonConfig(result.stdout, productDir))).toEqual(
      scenario.testing.expected,
    );
  });
});
