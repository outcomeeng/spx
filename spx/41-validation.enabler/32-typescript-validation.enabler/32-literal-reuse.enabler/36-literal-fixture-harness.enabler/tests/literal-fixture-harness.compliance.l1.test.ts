import { describe, expect, it } from "vitest";

import { detectTypeScript, TYPESCRIPT_MARKER } from "@/validation/discovery/index";
import { literalEmptyConfig } from "@testing/generators/literal/literal";
import { withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";

describe("withLiteralFixtureEnv compliance", () => {
  it("writes the discovery marker at the path bound to TYPESCRIPT_MARKER and detectTypeScript reports present", async () => {
    await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      await env.writeTsConfigMarker();
      expect(env.exists(TYPESCRIPT_MARKER)).toBe(true);
      const detection = detectTypeScript(env.productDir, env.languageDetectionDeps);
      expect(detection.present).toBe(true);
    });
  });
});
