import { describe, expect, it } from "vitest";

import { LITERAL_EXIT_CODES, literalCommand } from "@/commands/validation/literal";
import { detectTypeScript } from "@/validation/discovery/index";
import { LITERAL_DEFAULTS } from "@/validation/literal/config";
import { parseLiteralReuseResult } from "@/validation/literal/index";
import {
  LITERAL_TEST_GENERATOR,
  LITERAL_TEST_GENERATOR_COUNTS,
  literalEmptyConfig,
  type LiteralReuseFixtureInputs,
  sampleLiteralTestValue,
} from "@testing/generators/literal/literal";
import { buildStringAssertion, buildStringDeclaration } from "@testing/generators/literal/snippets";
import { type LiteralFixtureEnv, withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";

describe("withLiteralFixtureEnv", () => {
  it("materializes an in-memory project and provides productDir to the callback", async () => {
    let captured = "";
    await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      captured = env.productDir;
      expect(env.exists()).toBe(true);
    });
    expect(captured.length).toBeGreaterThan(LITERAL_TEST_GENERATOR_COUNTS.none);
  });

  it("writeTsConfigMarker creates the discovery marker so detectTypeScript reports present", async () => {
    await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      await env.writeTsConfigMarker();
      const detection = detectTypeScript(env.productDir, env.languageDetectionDeps);
      expect(detection.present).toBe(true);
    });
  });

  it("writeSourceFile writes a file whose content includes the supplied value", async () => {
    const value = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const sourcePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
    await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      await env.writeSourceFile(sourcePath, value);
      const content = await env.readFile(sourcePath);
      expect(content).toBe(buildStringDeclaration(value));
    });
  });

  it("writeTestFile writes a file whose content includes the supplied value", async () => {
    const value = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const testPath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.testFilePath());
    await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      await env.writeTestFile(testPath, value);
      const content = await env.readFile(testPath);
      expect(content).toBe(buildStringAssertion(value));
    });
  });

  it("writeReuseFixture produces project state that yields one srcReuse and one testDupe via literalCommand", async () => {
    const inputs: LiteralReuseFixtureInputs = sampleLiteralTestValue(
      LITERAL_TEST_GENERATOR.reuseFixtureInputs(),
    );
    await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      await env.writeReuseFixture(inputs);
      const result = await literalCommand({
        cwd: env.productDir,
        config: LITERAL_DEFAULTS,
        json: true,
      }, env.literalCommandDeps);
      const parsed = parseLiteralReuseResult(JSON.parse(result.output));
      expect(result.exitCode).toBe(LITERAL_EXIT_CODES.FINDINGS);
      expect(parsed.srcReuse).toHaveLength(LITERAL_TEST_GENERATOR_COUNTS.one);
      expect(parsed.testDupe).toHaveLength(LITERAL_TEST_GENERATOR_COUNTS.two);
      expect(parsed.srcReuse[0]?.value).toBe(inputs.reuseLiteral);
      expect(parsed.testDupe.map((finding) => finding.value)).toEqual([
        inputs.dupeLiteral,
        inputs.dupeLiteral,
      ]);
    });
  });

  it("writeSourceReuseFixture produces project state that yields one srcReuse via literalCommand", async () => {
    const inputs = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceReuseFixtureInputs());
    await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      await env.writeSourceReuseFixture(inputs);
      const result = await literalCommand({
        cwd: env.productDir,
        config: LITERAL_DEFAULTS,
        json: true,
      }, env.literalCommandDeps);
      const parsed = parseLiteralReuseResult(JSON.parse(result.output));
      expect(result.exitCode).toBe(LITERAL_EXIT_CODES.FINDINGS);
      expect(parsed.srcReuse).toHaveLength(LITERAL_TEST_GENERATOR_COUNTS.one);
      expect(parsed.srcReuse[0]?.value).toBe(inputs.literal);
    });
  });

  it("writePathScopedSourceReuseFixture materializes included and excluded source-reuse inputs", async () => {
    const inputs = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.pathScopedSourceReuseFixtureInputs());
    await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      await env.writePathScopedSourceReuseFixture(inputs);

      expect(inputs.included.sourceFile.startsWith(inputs.excludedPathPrefix)).toBe(false);
      expect(inputs.included.testFile.startsWith(inputs.excludedPathPrefix)).toBe(false);
      expect(inputs.excluded.sourceFile.startsWith(inputs.excludedPathPrefix)).toBe(true);
      expect(inputs.excluded.testFile.startsWith(inputs.excludedPathPrefix)).toBe(true);
      await expect(env.readFile(inputs.included.sourceFile)).resolves.toContain(inputs.included.literal);
      await expect(env.readFile(inputs.included.testFile)).resolves.toContain(inputs.included.literal);
      await expect(env.readFile(inputs.excluded.sourceFile)).resolves.toContain(inputs.excluded.literal);
      await expect(env.readFile(inputs.excluded.testFile)).resolves.toContain(inputs.excluded.literal);
    });
  });

  it("disposes the project state when the callback returns normally", async () => {
    let capturedEnv: LiteralFixtureEnv | undefined;
    await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      capturedEnv = env;
      expect(env.exists()).toBe(true);
    });
    expect(capturedEnv?.exists()).toBe(false);
  });

  it("disposes the project state and rethrows when the callback throws", async () => {
    let capturedEnv: LiteralFixtureEnv | undefined;
    const thrownMessage = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    await expect(
      withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
        capturedEnv = env;
        throw new Error(thrownMessage);
      }),
    ).rejects.toThrow(thrownMessage);
    expect(capturedEnv?.exists()).toBe(false);
  });

  it("concurrent invocations receive distinct productDirs and isolated filesystem state", async () => {
    const sentinelPath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.testFilePath());
    const sentinelValue = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const observations: Array<{ productDir: string; sentinelExists: boolean }> = [];
    await Promise.all([
      withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
        await env.writeTestFile(sentinelPath, sentinelValue);
        observations.push({
          productDir: env.productDir,
          sentinelExists: env.exists(sentinelPath),
        });
      }),
      withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
        observations.push({
          productDir: env.productDir,
          sentinelExists: env.exists(sentinelPath),
        });
      }),
    ]);
    expect(observations).toHaveLength(LITERAL_TEST_GENERATOR_COUNTS.two);
    expect(observations[0]?.productDir).not.toBe(observations[1]?.productDir);
    const withSentinel = observations.filter((o) => o.sentinelExists);
    expect(withSentinel).toHaveLength(LITERAL_TEST_GENERATOR_COUNTS.one);
  });
});
