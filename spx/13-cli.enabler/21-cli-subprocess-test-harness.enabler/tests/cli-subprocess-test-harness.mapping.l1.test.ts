import { isAbsolute, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { CLI_TIMEOUTS_MS, cliPathFor, NODE_EXECUTABLE, PRODUCT_ROOT, VERSION_FLAG } from "@testing/harnesses/constants";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("CLI subprocess test harness mapping", () => {
  it("maps cli-path to the packaged executable `bin/spx.js` under the product root", () => {
    expect(isAbsolute(PRODUCT_ROOT)).toBe(true);
    const cliPath = cliPathFor(PRODUCT_ROOT);
    expect(isAbsolute(cliPath)).toBe(true);
    expect(relative(PRODUCT_ROOT, cliPath)).toMatch(/^bin\/spx\.js$/u);
  });

  it("maps node-executable to `node`", () => {
    expect(NODE_EXECUTABLE).toMatch(/^node$/u);
  });

  it("maps version-flag to `--version`", () => {
    expect(VERSION_FLAG).toMatch(/^--version$/u);
  });

  it("maps timeout-tiers to the status-check average below process start, below end-to-end, and none above VITEST_TEST_TIMEOUT", () => {
    expect(CLI_TIMEOUTS_MS.STATUS_CHECK_AVG).toBeLessThan(CLI_TIMEOUTS_MS.PROCESS_START);
    expect(CLI_TIMEOUTS_MS.PROCESS_START).toBeLessThan(CLI_TIMEOUTS_MS.E2E);
    for (const tier of Object.values(CLI_TIMEOUTS_MS)) {
      expect(tier).toBeLessThanOrEqual(VITEST_TEST_TIMEOUT);
    }
  });
});
