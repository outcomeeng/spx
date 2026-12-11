import { describe, expect, it } from "vitest";

import { LITERAL_EXIT_CODES } from "@/commands/validation/literal";
import { allowlistExisting } from "@/validation/literal/allowlist-existing";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import {
  buildConfigWithForeignSection,
  readLiteralAllowlist,
  readProductConfigSections,
  sampleForeignSection,
} from "@testing/harnesses/literal-reuse/allowlist-existing";
import { withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import { withRealLiteralFixtureEnv } from "@testing/harnesses/literal/harness-boundary";

describe("allowlist-existing real boundary", () => {
  it("agrees between the in-memory fixture and a real temporary git repository", async () => {
    const fixture = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceReuseFixtureInputs());
    const foreign = sampleForeignSection();
    const config = buildConfigWithForeignSection(foreign.key, foreign.body);

    const inMemory = await withLiteralFixtureEnv(config, async (env) => {
      await env.writeSourceReuseFixture(fixture);
      const result = await allowlistExisting(env.allowlistOptions);
      const parsed = await readProductConfigSections(env);
      return {
        exitCode: result.exitCode,
        foreignSection: parsed[foreign.key],
        include: readLiteralAllowlist(parsed).include,
      };
    });

    const onDisk = await withRealLiteralFixtureEnv(config, async (env) => {
      await env.writeSourceReuseFixture(fixture);
      const result = await allowlistExisting({ productDir: env.productDir });
      const parsed = await readProductConfigSections(env);
      return {
        exitCode: result.exitCode,
        foreignSection: parsed[foreign.key],
        include: readLiteralAllowlist(parsed).include,
      };
    });

    expect(inMemory.exitCode).toBe(LITERAL_EXIT_CODES.OK);
    expect(onDisk).toEqual(inMemory);
    expect(onDisk.foreignSection).toEqual(foreign.body);
    expect(onDisk.include).toEqual([fixture.literal]);
  });
});
