import { describe, expect, it } from "vitest";

import { cliPathFor, PRODUCT_ROOT } from "@testing/harnesses/constants";

describe("CLI subprocess test harness compliance", () => {
  it("never exposes a source CLI entrypoint as the packaged executable path", () => {
    const cliPath = cliPathFor(PRODUCT_ROOT);
    expect(cliPath.startsWith(PRODUCT_ROOT)).toBe(true);
    expect(cliPath).toMatch(/bin\/spx\.js$/u);
    expect(cliPath).not.toMatch(/src\/cli\.ts$/u);
  });
});
