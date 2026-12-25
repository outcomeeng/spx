import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { createNodeStatusExcludeReader } from "@/lib/node-status/exclude";
import { compareAsciiStrings } from "@/lib/state-store";
import { validateMarkdown } from "@/validation/steps/markdown";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitrarySpecTreeLinkScenario,
  markdownBrokenRelativeLink,
  markdownDirectoryTarget,
} from "@testing/generators/validation/markdown";
import { runValidationSubprocess } from "@testing/harnesses/validation/cli";
import { repositoryMarkdownProject } from "@testing/harnesses/validation/markdown";
import { writeValidationProductDeclaration } from "@testing/harnesses/validation/product";
import { MARKDOWN_HARNESS_TIMEOUT } from "@testing/harnesses/with-markdown-env";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

interface SharedMarkdownBoundaryFixture {
  readonly productDir: string;
  readonly brokenDir: string;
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
    const brokenRelDir = join("spx", "boundary-broken-scope");
    const brokenLink = markdownBrokenRelativeLink(scenario, brokenRelDir);
    const brokenFile = join(productDir, brokenLink.citingFile);
    await mkdir(dirname(brokenFile), { recursive: true });
    await writeFile(brokenFile, brokenLink.content);
    await writeValidationProductDeclaration(productDir);

    fixture = {
      productDir,
      brokenDir: join(productDir, brokenRelDir),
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

describe("markdown validation real-boundary agreement", () => {
  it("exits with code 1 and identifies the broken link via the packaged executable", async () => {
    const result = await runValidationSubprocess(
      [validationCliDefinition.subcommands.markdown.commandName, fixture.brokenDir],
      { cwd: fixture.productDir },
    );

    expect(result.stderr).toContain(fixture.brokenCitingFile);
    expect(result.stderr).toContain(fixture.brokenHref);
    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
  }, MARKDOWN_HARNESS_TIMEOUT);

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
