import { describe, expect, it } from "vitest";

import { LITERAL_EXIT_CODES, literalCommand } from "@/commands/validation/literal";
import { LITERAL_DEFAULTS } from "@/validation/literal/config";
import { parseLiteralReuseResult } from "@/validation/literal/index";
import {
  LITERAL_TEST_GENERATOR,
  literalEmptyConfig,
  sampleLiteralTestValue,
} from "@testing/generators/literal/literal";
import { buildStringAssertion } from "@testing/generators/literal/snippets";
import { withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import { withRealLiteralFixtureEnv } from "@testing/harnesses/literal/harness-boundary";

describe("output-modes real boundary", () => {
  it("agrees between the in-memory fixture and a real temporary git repository when .gitignore excludes a test file", async () => {
    const inputs = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.reuseFixtureInputs());
    const ignoredDirectory = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const ignoredTestFile = `${ignoredDirectory}/ignored-repeat.test.ts`;
    const ignoredContent = [
      buildStringAssertion(inputs.reuseLiteral),
      buildStringAssertion(inputs.dupeLiteral),
    ].join("\n");

    const inMemory = await withLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      await env.writeReuseFixture(inputs);
      await env.writeGitignore(".", `${ignoredDirectory}/\n`);
      await env.writeRaw(ignoredTestFile, ignoredContent);
      const result = await literalCommand({
        cwd: env.productDir,
        config: LITERAL_DEFAULTS,
        json: true,
      }, env.literalCommandDeps);
      return {
        exitCode: result.exitCode,
        findings: parseLiteralReuseResult(JSON.parse(result.output)),
      };
    });

    const onDisk = await withRealLiteralFixtureEnv(literalEmptyConfig(), async (env) => {
      await env.writeReuseFixture(inputs);
      await env.writeGitignore(".", `${ignoredDirectory}/\n`);
      await env.writeRaw(ignoredTestFile, ignoredContent);
      const result = await literalCommand({
        cwd: env.productDir,
        config: LITERAL_DEFAULTS,
        json: true,
      });
      return {
        exitCode: result.exitCode,
        findings: parseLiteralReuseResult(JSON.parse(result.output)),
      };
    });

    expect(inMemory.exitCode).toBe(LITERAL_EXIT_CODES.FINDINGS);
    expect(onDisk).toEqual(inMemory);
    expect(onDisk.findings.srcReuse.every((finding) => finding.test.file !== ignoredTestFile)).toBe(true);
    expect(onDisk.findings.testDupe.every((finding) => finding.test.file !== ignoredTestFile)).toBe(true);
  });
});
