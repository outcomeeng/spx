import { posix } from "node:path";
import { describe, expect, it } from "vitest";

import type { KnipCommandOptions } from "@/commands/validation";
import { knipCommand } from "@/commands/validation/knip";
import { LITERAL_DISABLED_MESSAGE, literalCommand, type LiteralCommandDeps } from "@/commands/validation/literal";
import { MARKDOWN_COMMAND_OUTPUT, markdownCommand } from "@/commands/validation/markdown";
import { VALIDATION_COMMAND_OUTPUT, VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { resolveConfig } from "@/config/index";
import { METHODOLOGY_CONFIG_FIELDS, METHODOLOGY_SECTION } from "@/config/methodology";
import { NODE_STATUS_EXCLUDE_LINE_GRAMMAR } from "@/lib/node-status/exclude";
import { SPEC_TREE_CONFIG, SPEC_TREE_GRAMMAR, SPEC_TREE_METHODOLOGY_LINE } from "@/lib/spec-tree";
import {
  VALIDATION_KNIP_SUBSECTION,
  VALIDATION_LITERAL_SUBSECTION,
  VALIDATION_PATH_TOOL_SUBSECTIONS,
  VALIDATION_PATHS_SUBSECTION,
  type ValidationConfig,
  validationConfigDescriptor,
} from "@/validation/config/descriptor";
import { type KnipStageDeps, runKnipStage } from "@/validation/languages/typescript";
import { MARKDOWN_DEFAULT_DIRECTORY_NAMES } from "@/validation/steps/markdown";
import { discardValidationSubprocessOutputStreams } from "@/validation/steps/subprocess-output";
import { VALIDATION_SCOPES } from "@/validation/types";
import { arbitraryDomainLiteral, LITERAL_TEST_GENERATOR } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitrarySpecTreeLinkScenario,
  EXPLICIT_MARKDOWN_OPERAND_KIND,
  explicitMarkdownIncludeCase,
  explicitMarkdownOperandCase,
  type ExplicitMarkdownOperandKind,
  explicitMarkdownOutsideDefaultsCase,
  markdownBrokenRelativeLink,
  markdownProductRootOperand,
  markdownRepeatedHeadingUnderDistinctParents,
  specTreeExcludedNodeCase,
  type SpecTreeLinkScenario,
} from "@testing/generators/validation/markdown";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { type LiteralFixtureEnv, withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import { validationConfigSection } from "@testing/harnesses/validation/configuration";
import { createRecordingKnipCommandDeps, type KnipDiscoveryCall } from "@testing/harnesses/validation/knip-support";
import { createInMemoryMarkdownCommandDeps } from "@testing/harnesses/validation/markdown-in-memory";

type LiteralFixtureConfig = Parameters<typeof withLiteralFixtureEnv>[0];

const VALIDATION_PRODUCT_METHODOLOGY: LiteralFixtureConfig = {
  [METHODOLOGY_SECTION]: {
    [METHODOLOGY_CONFIG_FIELDS.VERSION]: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
  },
};

const [SPEC_TREE_DIRECTORY_NAME, DOCS_DIRECTORY_NAME] = MARKDOWN_DEFAULT_DIRECTORY_NAMES;

function markdownDepsFor(env: LiteralFixtureEnv) {
  return createInMemoryMarkdownCommandDeps(env.files, env.storedFiles, env.storedDirs);
}

function knipFileDepsFor(env: LiteralFixtureEnv) {
  return {
    files: env.files,
    languageDetectionDeps: env.languageDetectionDeps,
    scopeDeps: env.scopeDeps,
    knipDeps: env.knipDeps,
  };
}

function sampleSpecTreeLinkScenario(): SpecTreeLinkScenario {
  return sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
}

function markdownValidationPathsConfig(
  paths: { readonly include?: readonly string[]; readonly exclude?: readonly string[] },
): LiteralFixtureConfig {
  return {
    ...VALIDATION_PRODUCT_METHODOLOGY,
    [validationConfigDescriptor.section]: {
      [VALIDATION_PATHS_SUBSECTION]: {
        [VALIDATION_PATH_TOOL_SUBSECTIONS.MARKDOWN]: paths,
      },
    },
  };
}

/**
 * Writes a problem-free spec-tree markdown file and a docs markdown file carrying a broken relative link, both
 * composed from one generated scenario.
 */
async function writeValidSpecTreeAndBrokenDocsMarkdown(
  env: LiteralFixtureEnv,
  scenario: SpecTreeLinkScenario,
): Promise<void> {
  const validFile = markdownRepeatedHeadingUnderDistinctParents(scenario, SPEC_TREE_DIRECTORY_NAME);
  const brokenLink = markdownBrokenRelativeLink(scenario, DOCS_DIRECTORY_NAME);
  await env.writeRaw(validFile.path, validFile.content);
  await env.writeRaw(brokenLink.citingFile, brokenLink.content);
}

async function runExplicitMarkdownOperandBypassingExclude(
  kind: ExplicitMarkdownOperandKind,
): Promise<Awaited<ReturnType<typeof markdownCommand>>> {
  const { excludedDirectory, operand, brokenLink } = explicitMarkdownOperandCase(sampleSpecTreeLinkScenario(), kind);

  return await withLiteralFixtureEnv(
    markdownValidationPathsConfig({ exclude: [excludedDirectory] }),
    async (env) => {
      await env.writeRaw(brokenLink.citingFile, brokenLink.content);

      return await markdownCommand({
        cwd: env.productDir,
        files: [operand],
      }, markdownDepsFor(env));
    },
  );
}

async function runMarkdownRootScopeWithExcludedDocs(
  explicitProductRoot: boolean,
): Promise<Awaited<ReturnType<typeof markdownCommand>>> {
  const scenario = sampleSpecTreeLinkScenario();
  const files = explicitProductRoot ? [markdownProductRootOperand(scenario)] : undefined;
  return await withLiteralFixtureEnv(
    {
      ...VALIDATION_PRODUCT_METHODOLOGY,
      [validationConfigDescriptor.section]: {
        [VALIDATION_PATHS_SUBSECTION]: {
          exclude: [DOCS_DIRECTORY_NAME],
        },
      },
    },
    async (env) => {
      await writeValidSpecTreeAndBrokenDocsMarkdown(env, scenario);

      return await markdownCommand({
        cwd: env.productDir,
        files,
      }, markdownDepsFor(env));
    },
  );
}

describe("resolved validation configuration", () => {
  it("resolves literal enabled and knip disabled from descriptor defaults", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const resolved = await resolveConfig(env.productDir, [
        validationConfigDescriptor,
      ], env.files);

      expect(resolved.ok).toBe(true);
      if (resolved.ok) {
        const validationConfig = resolved.value[
          validationConfigDescriptor.section
        ] as ValidationConfig;
        expect(validationConfig.literal.enabled).toBe(true);
        expect(validationConfig.knip.enabled).toBe(false);
      }
    });
  });

  it("skips literal validation when validation.literal.enabled is false", async () => {
    await withLiteralFixtureEnv(
      validationConfigSection(VALIDATION_LITERAL_SUBSECTION, false),
      async (env) => {
        const validationCalls: Array<
          Parameters<LiteralCommandDeps["validateLiteralReuse"]>[0]
        > = [];
        await env.writeTsConfigMarker();

        const result = await literalCommand(
          { cwd: env.productDir },
          {
            ...env.literalCommandDeps,
            validateLiteralReuse: async (context) => {
              validationCalls.push(context);
              throw new Error("disabled literal validation executed");
            },
          },
        );

        expect(result.exitCode).toBe(0);
        expect(result.output).toBe(LITERAL_DISABLED_MESSAGE);
        expect(validationCalls).toEqual([]);
      },
    );
  });

  it("skips KNIP participation when resolved validation config disables it", async () => {
    await withLiteralFixtureEnv(
      validationConfigSection(VALIDATION_KNIP_SUBSECTION, false),
      async (env) => {
        const validationCalls: Parameters<
          typeof createRecordingKnipCommandDeps
        >[1] = [];
        const discoveryCalls: KnipDiscoveryCall[] = [];
        await env.writeTsConfigMarker();

        const result = await knipCommand(
          { cwd: env.productDir },
          createRecordingKnipCommandDeps(
            env.productDir,
            validationCalls,
            undefined,
            discoveryCalls,
            undefined,
            knipFileDepsFor(env),
          ),
        );

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
        expect(result.output).toBe(VALIDATION_COMMAND_OUTPUT.KNIP_DISABLED);
        expect(validationCalls).toEqual([]);
        expect(discoveryCalls).toEqual([]);
      },
    );
  });

  it("threads aggregate validation file scope to the knip stage", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const sourceFilePath = sampleGeneratedValue(LITERAL_TEST_GENERATOR.sourceFilePath());
      const commandCalls: KnipCommandOptions[] = [];
      const deps: KnipStageDeps = {
        knipCommand: async (options) => {
          commandCalls.push(options);
          return {
            exitCode: VALIDATION_EXIT_CODES.SUCCESS,
            output: VALIDATION_COMMAND_OUTPUT.KNIP_SUCCESS,
          };
        },
      };

      const result = await runKnipStage(
        {
          cwd: env.productDir,
          scope: VALIDATION_SCOPES.PRODUCTION,
          files: [sourceFilePath],
          quiet: true,
          json: true,
          outputStreams: discardValidationSubprocessOutputStreams,
        },
        deps,
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(commandCalls).toEqual([
        {
          cwd: env.productDir,
          scope: VALIDATION_SCOPES.PRODUCTION,
          files: [sourceFilePath],
          quiet: true,
          json: true,
          streamedPipelineOutput: true,
          outputStreams: discardValidationSubprocessOutputStreams,
        },
      ]);
    });
  });

  it("resolves per-tool validation path configuration through the descriptor", async () => {
    await withLiteralFixtureEnv(
      {
        [validationConfigDescriptor.section]: {
          [VALIDATION_PATHS_SUBSECTION]: {
            [VALIDATION_PATH_TOOL_SUBSECTIONS.ESLINT]: {
              include: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
            },
          },
        },
      },
      async (env) => {
        const resolved = await resolveConfig(
          env.productDir,
          [validationConfigDescriptor],
          env.files,
        );

        expect(resolved.ok).toBe(true);
        if (resolved.ok) {
          const validationConfig = resolved.value[
            validationConfigDescriptor.section
          ] as ValidationConfig;
          expect(validationConfig.paths.eslint?.include).toEqual([
            VALIDATION_PIPELINE_DATA.sourceDirectoryName,
          ]);
          expect(validationConfig.paths.knip).toBeUndefined();
        }
      },
    );
  });

  it("applies literal-specific validation paths during literal execution", async () => {
    await withLiteralFixtureEnv(
      {
        [validationConfigDescriptor.section]: {
          [VALIDATION_PATHS_SUBSECTION]: {
            [VALIDATION_PATH_TOOL_SUBSECTIONS.LITERAL]: {
              include: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
            },
          },
        },
      },
      async (env) => {
        const reuseLiteral = sampleGeneratedValue(arbitraryDomainLiteral());
        const sourceFilePath = sampleGeneratedValue(LITERAL_TEST_GENERATOR.sourceFilePath());
        const testFilePath = sampleGeneratedValue(LITERAL_TEST_GENERATOR.testFilePath());
        await env.writeTsConfigMarker();
        await env.writeSourceFile(sourceFilePath, reuseLiteral);
        await env.writeTestFile(testFilePath, reuseLiteral);

        const result = await literalCommand({
          cwd: env.productDir,
          json: true,
        }, env.literalCommandDeps);

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
        expect(JSON.parse(result.output)).toEqual({
          srcReuse: [],
          testDupe: [],
        });
      },
    );
  });

  it("applies markdown-specific validation paths during markdown execution", async () => {
    await withLiteralFixtureEnv(
      markdownValidationPathsConfig({
        include: [SPEC_TREE_CONFIG.ROOT_DIRECTORY],
      }),
      async (env) => {
        await writeValidSpecTreeAndBrokenDocsMarkdown(env, sampleSpecTreeLinkScenario());

        const result = await markdownCommand({
          cwd: env.productDir,
          quiet: true,
        }, markdownDepsFor(env));

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      },
    );
  });

  it("preserves explicit markdown root directory operands through markdown validation includes", async () => {
    await withLiteralFixtureEnv(
      markdownValidationPathsConfig({
        include: [SPEC_TREE_CONFIG.ROOT_DIRECTORY],
      }),
      async (env) => {
        const scenario = sampleSpecTreeLinkScenario();
        await writeValidSpecTreeAndBrokenDocsMarkdown(env, scenario);

        const result = await markdownCommand({
          cwd: env.productDir,
          files: [markdownProductRootOperand(scenario)],
        }, markdownDepsFor(env));

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
        expect(result.output).toContain(
          MARKDOWN_COMMAND_OUTPUT.PROBLEM_TERM,
        );
      },
    );
  });

  it("applies markdown validation excludes to automatic scope", async () => {
    const result = await runMarkdownRootScopeWithExcludedDocs(false);

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(result.output).toBe(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);
  });

  it("bypasses markdown validation excludes for an explicit product-root operand", async () => {
    const result = await runMarkdownRootScopeWithExcludedDocs(true);

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
    expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.PROBLEM_TERM);
  });

  it("preserves exact explicit markdown directory operands through markdown validation excludes", async () => {
    await withLiteralFixtureEnv(
      {
        [validationConfigDescriptor.section]: {
          [VALIDATION_PATHS_SUBSECTION]: {
            [VALIDATION_PATH_TOOL_SUBSECTIONS.MARKDOWN]: {
              exclude: [DOCS_DIRECTORY_NAME],
            },
          },
        },
      },
      async (env) => {
        const brokenLink = markdownBrokenRelativeLink(sampleSpecTreeLinkScenario(), DOCS_DIRECTORY_NAME);
        await env.writeRaw(brokenLink.citingFile, brokenLink.content);

        const result = await markdownCommand({
          cwd: env.productDir,
          files: [DOCS_DIRECTORY_NAME],
        }, markdownDepsFor(env));

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
        expect(result.output).toContain(
          MARKDOWN_COMMAND_OUTPUT.PROBLEM_TERM,
        );
      },
    );
  });

  it("does not widen explicit markdown directory operands to every markdown include", async () => {
    const includeCase = explicitMarkdownIncludeCase(sampleSpecTreeLinkScenario());
    await withLiteralFixtureEnv(
      markdownValidationPathsConfig({
        include: [includeCase.operandDirectory, includeCase.otherIncludedDirectory],
      }),
      async (env) => {
        await env.writeRaw(includeCase.problemFreeFile.path, includeCase.problemFreeFile.content);
        await env.writeRaw(includeCase.brokenLink.citingFile, includeCase.brokenLink.content);

        const result = await markdownCommand({
          cwd: env.productDir,
          files: [includeCase.operandDirectory],
        }, markdownDepsFor(env));

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
        expect(result.output).toBe(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);
      },
    );
  });

  it("does not erase explicit markdown child directories below excluded ancestors", async () => {
    const result = await runExplicitMarkdownOperandBypassingExclude(
      EXPLICIT_MARKDOWN_OPERAND_KIND.DIRECTORY,
    );

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
    expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.PROBLEM_TERM);
  });

  it("preserves explicit markdown file operands through markdown validation excludes", async () => {
    const result = await runExplicitMarkdownOperandBypassingExclude(
      EXPLICIT_MARKDOWN_OPERAND_KIND.FILE,
    );

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
    expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.PROBLEM_TERM);
  });

  it("does not widen explicit markdown directory operands to default markdown roots", async () => {
    const outsideCase = explicitMarkdownOutsideDefaultsCase(sampleSpecTreeLinkScenario());
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(outsideCase.problemFreeFile.path, outsideCase.problemFreeFile.content);
      await env.writeRaw(outsideCase.brokenLink.citingFile, outsideCase.brokenLink.content);

      const result = await markdownCommand({
        cwd: env.productDir,
        files: [outsideCase.operandDirectory],
      }, markdownDepsFor(env));

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.output).toBe(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);
    });
  });

  it("preserves explicit markdown operands through node-status excludes", async () => {
    await withLiteralFixtureEnv(VALIDATION_PRODUCT_METHODOLOGY, async (env) => {
      const excludedNode = specTreeExcludedNodeCase(sampleSpecTreeLinkScenario());
      const excludedNodePath = excludedNode.nodeDirectory;
      const [directMarkdownFile] = excludedNode.directFiles;
      const directMarkdownPath = directMarkdownFile.citingFile;
      const childMarkdownPath = excludedNode.childNodeFile.citingFile;
      await env.writeRaw(
        posix.join(SPEC_TREE_CONFIG.ROOT_DIRECTORY, SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME),
        `${excludedNode.excludeEntry}${NODE_STATUS_EXCLUDE_LINE_GRAMMAR.ENTRY_SEPARATOR}`,
      );
      for (const directFile of excludedNode.directFiles) {
        await env.writeRaw(directFile.citingFile, directFile.content);
      }
      await env.writeRaw(childMarkdownPath, excludedNode.childNodeFile.content);

      const directoryResult = await markdownCommand({
        cwd: env.productDir,
        files: [excludedNodePath],
      }, markdownDepsFor(env));
      const fileResult = await markdownCommand({
        cwd: env.productDir,
        files: [directMarkdownPath],
      }, markdownDepsFor(env));

      expect(directoryResult.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
      expect(directoryResult.output).toContain(
        MARKDOWN_COMMAND_OUTPUT.PROBLEM_TERM,
      );
      expect(directoryResult.output).toContain(childMarkdownPath);
      expect(directoryResult.output).not.toContain(directMarkdownPath);
      expect(fileResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(fileResult.output).toBe(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);
    });
  });
});
