import { describe, expect, it } from "vitest";

import { observeProductionRegistryDrive } from "@testing/harnesses/verification-exec/production-registry";

describe("spx-driven verification executor compliance with the production registry", () => {
  // The production registry, not an injected one, is what the `test` type resolves: over a product
  // that declares TypeScript and installs no runner, the registry's own TypeScript language is the
  // one that reports the product directory it searched.
  it("drives the registry's own languages for the test type and names the directory that supplies no runner", async () => {
    const production = await observeProductionRegistryDrive();

    expect(production.invocation).toEqual({
      invoked: false,
      unresolvedRunner: { productDir: production.productDir },
    });
  });
});
