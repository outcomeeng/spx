import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { allCommand } from "@/commands/validation/all";
import { MARKDOWN_COMMAND_OUTPUT } from "@/commands/validation/markdown";
import { VALIDATION_EXIT_CODES, VALIDATION_STAGE_DISPLAY_NAMES } from "@/commands/validation/messages";
import type { AllValidationJsonOutput } from "@/commands/validation/types";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { createNodeStatusExcludeReader } from "@/lib/node-status/exclude";
import { compareAsciiStrings } from "@/lib/state-store";
import { MARKDOWN_VALIDATION_STAGE_PARTICIPATION } from "@/validation/languages/markdown";
import { validateMarkdown } from "@/validation/steps/markdown";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitrarySpecTreeLinkScenario,
  markdownBrokenRelativeLink,
  markdownDirectoryTarget,
  markdownValidRelativeLink,
} from "@testing/generators/validation/markdown";
import { runValidationSubprocess } from "@testing/harnesses/validation/cli";
import { repositoryMarkdownProject } from "@testing/harnesses/validation/markdown";
import { writeValidationProductDeclaration } from "@testing/harnesses/validation/product";
import { MARKDOWN_HARNESS_TIMEOUT } from "@testing/harnesses/with-markdown-env";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

interface SharedMarkdownBoundaryFixture {
  readonly productDir: string;
  readonly validDir: string;
  readonly validFile: string;
  readonly brokenDir: string;
  readonly brokenFile: string;
  readonly brokenCitingFile: string;
  readonly brokenHref: string;
}

let fixture!: SharedMarkdownBoundaryFixture;
let createdTempRoot: string | undefined;

beforeAll(async () => {
  const productDir = await createTempDir("mdlint-boundary-");
  createdTempRoot = productDir;
  try {
    const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
    const validRelDir = join("spx", "valid-scope");
    const brokenRelDir = join("spx", "broken-scope");
    const validCase = markdownValidRelativeLink(scenario, validRelDir);
    for (const supporting of validCase.supportingFiles) {
      const absPath = join(productDir, supporting.path);
      await mkdir(dirname(absPath), { recursive: true });
      await writeFile(absPath, supporting.content);
    }
    const validFile = join(productDir, validCase.link.citingFile);
    await mkdir(dirname(validFile), { recursive: true });
    await writeFile(validFile, validCase.link.content);

    const brokenLink = markdownBrokenRelativeLink(scenario, brokenRelDir);
    const brokenFile = join(productDir, brokenLink.citingFile);
    await mkdir(dirname(brokenFile), { recursive: true });
    await writeFile(brokenFile, brokenLink.content);

    await writeValidationProductDeclaration(productDir);

    fixture = {
      productDir,
      validDir: join(productDir, validRelDir),
      validFile,
      brokenDir: join(productDir, brokenRelDir),
      brokenFile,
      brokenCitingFile: brokenLink.citingFile,
      brokenHref: brokenLink.href,
    };
  } catch (error) {
    createdTempRoot = undefined;
    await removeTempDir(productDir);
    throw error;
  }
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  if (createdTempRoot !== undefined) {
    await removeTempDir(createdTempRoot);
  }
});

describe("Given spx validation all runs against a real markdown product", () => {
  it("executes markdown validation as a step whose failure fails the pipeline", async () => {
    const result = await allCommand({ cwd: fixture.productDir, json: true });
    const report = JSON.parse(result.output) as AllValidationJsonOutput;

    expect(report.steps).toContainEqual(
      expect.objectContaining({
        name: VALIDATION_STAGE_DISPLAY_NAMES.MARKDOWN,
        exitCode: VALIDATION_EXIT_CODES.FAILURE,
      }),
    );
    expect(report.success).toBe(false);
    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
  }, MARKDOWN_HARNESS_TIMEOUT);

  it("passes the same pipeline once only the markdown step is skipped", async () => {
    const result = await allCommand({
      cwd: fixture.productDir,
      quiet: true,
      participationOverrides: [
        MARKDOWN_VALIDATION_STAGE_PARTICIPATION[VALIDATION_STAGE_DISPLAY_NAMES.MARKDOWN].override.flag,
      ],
    });

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
  }, MARKDOWN_HARNESS_TIMEOUT);
});

describe("Given a user runs spx validation markdown", () => {
  it("registers the command in the packaged executable's help", async () => {
    const result = await runValidationSubprocess([
      validationCliDefinition.subcommands.markdown.commandName,
      validationCliDefinition.commanderHelpOperands.longFlag,
    ]);

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(result.stdout).toContain(validationCliDefinition.subcommands.markdown.commandName);
    expect(result.stdout).toContain(validationCliDefinition.subcommands.markdown.description);
  }, MARKDOWN_HARNESS_TIMEOUT);

  it("executes markdown validation over a valid directory operand", async () => {
    const result = await runValidationSubprocess([
      validationCliDefinition.subcommands.markdown.commandName,
      fixture.validDir,
    ], { cwd: fixture.productDir });

    expect(result.stdout).toContain(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);
    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
  }, MARKDOWN_HARNESS_TIMEOUT);

  it("executes markdown validation over a direct markdown file operand", async () => {
    const result = await runValidationSubprocess([
      validationCliDefinition.subcommands.markdown.commandName,
      fixture.validFile,
    ], { cwd: fixture.productDir });

    expect(result.stdout).toContain(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);
    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
  }, MARKDOWN_HARNESS_TIMEOUT);

  it("reports the broken link of a direct markdown file operand", async () => {
    const result = await runValidationSubprocess([
      validationCliDefinition.subcommands.markdown.commandName,
      fixture.brokenFile,
    ], { cwd: fixture.productDir });

    expect(result.stderr).toContain(fixture.brokenHref);
    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
  }, MARKDOWN_HARNESS_TIMEOUT);

  it("exits with code 1 and identifies the broken link for a directory operand", async () => {
    const result = await runValidationSubprocess([
      validationCliDefinition.subcommands.markdown.commandName,
      fixture.brokenDir,
    ], { cwd: fixture.productDir });

    expect(result.stderr).toContain(fixture.brokenCitingFile);
    expect(result.stderr).toContain(fixture.brokenHref);
    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
  }, MARKDOWN_HARNESS_TIMEOUT);
});

describe("Given repository spx/EXCLUDE lists markdown-skipped nodes", () => {
  it("lists exactly the direct spec-node markdown failures exposed with node-status excludes disabled", async () => {
    const { productDir, spxDir: specTreeDir } = repositoryMarkdownProject();

    const result = await validateMarkdown({
      targets: [markdownDirectoryTarget(specTreeDir)],
      productDir,
      applyNodeStatusExcludes: false,
    });
    const failingNodeDirectories = new Set(
      result.errors.map((error) => relative(specTreeDir, dirname(error.file)).replaceAll("\\", "/")),
    );

    expect([...failingNodeDirectories].sort(compareAsciiStrings)).toEqual(
      [...createNodeStatusExcludeReader(productDir).entries()].sort(compareAsciiStrings),
    );
  }, MARKDOWN_HARNESS_TIMEOUT);
});
