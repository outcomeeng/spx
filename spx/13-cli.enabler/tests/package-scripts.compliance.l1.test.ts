import { describe, expect, it } from "vitest";

import {
  BUILD_INVOCATION,
  FORMAT_CHECK_INVOCATION,
  FORMAT_INVOCATION,
  PACKAGED_CLI_INVOCATION,
  PREPARE_HOOK_INVOCATION,
  PREPUBLISH_HOOK_INVOCATION,
  SOURCE_CLI_INVOCATION,
  VITEST_RUN_INVOCATION,
} from "@/interfaces/cli/invocation";
import packageJson from "@root/package.json";

const scripts: Record<string, string> = packageJson.scripts;

describe("package scripts — CLI boundary compliance", () => {
  it("development validation scripts execute the source CLI explicitly", () => {
    const expectations: Record<string, string> = {
      typecheck: `${SOURCE_CLI_INVOCATION} validation typescript`,
      "typecheck:production": `${SOURCE_CLI_INVOCATION} validation typescript --scope production`,
      lint: `${SOURCE_CLI_INVOCATION} validation lint`,
      "lint:fix": `${SOURCE_CLI_INVOCATION} validation lint --fix`,
      "lint:production": `${SOURCE_CLI_INVOCATION} validation lint --scope production`,
      validate: `${SOURCE_CLI_INVOCATION} validation all --skip-circular`,
      "validate:production": `${SOURCE_CLI_INVOCATION} validation all --scope production --skip-circular`,
      knip: `${SOURCE_CLI_INVOCATION} validation knip`,
      circular: `${SOURCE_CLI_INVOCATION} validation circular`,
    };

    for (const [scriptName, command] of Object.entries(expectations)) {
      expect(scripts[scriptName]).toBe(command);
    }
  });

  it("publish validation runs only through the packaged executable after build", () => {
    expect(scripts["validate:published"]).toBe(
      `${PACKAGED_CLI_INVOCATION} validation all --scope production --skip-circular`,
    );
    expect(scripts["circular:published"]).toBe(`${PACKAGED_CLI_INVOCATION} validation circular --scope production`);
    expect(scripts["publish:check"]).toBe(
      `pnpm run validate && pnpm run circular && ${BUILD_INVOCATION} && ${VITEST_RUN_INVOCATION} && pnpm run validate:published && pnpm run circular:published`,
    );
    expect(scripts.prepublishOnly).toBe(PREPUBLISH_HOOK_INVOCATION);
    expect(scripts.prepare).toBe(PREPARE_HOOK_INVOCATION);
  });

  it("the default test script builds before running CLI subprocess tests", () => {
    expect(scripts.test).toBe(`${BUILD_INVOCATION} && ${VITEST_RUN_INVOCATION}`);
  });

  it("format scripts invoke dprint", () => {
    expect(scripts.format).toBe(FORMAT_INVOCATION);
    expect(scripts["format:check"]).toBe(FORMAT_CHECK_INVOCATION);
  });

  it("no package script invokes Prettier", () => {
    const invoking = Object.entries(scripts).filter(([, command]) => /prettier/i.test(command)).map(([name]) => name);

    expect(Object.keys(scripts).length).toBeGreaterThan(0);
    expect(invoking).toEqual([]);
  });
});
