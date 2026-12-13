import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { allCommand } from "@/commands/validation/all";
import { MARKDOWN_COMMAND_OUTPUT, markdownCommand } from "@/commands/validation/markdown";
import { VALIDATION_EXIT_CODES, VALIDATION_STAGE_DISPLAY_NAMES } from "@/commands/validation/messages";
import type { AllValidationJsonOutput } from "@/commands/validation/types";
import { createValidationDomain } from "@/interfaces/cli/validation";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { SPEC_TREE_METHODOLOGY_LINE } from "@/lib/spec-tree";
import { MARKDOWN_VALIDATION_STAGE_PARTICIPATION, markdownValidationLanguage } from "@/validation/languages/markdown";
import {
  MARKDOWN_CONFIG_CONTROL_KEYS,
  MARKDOWN_DEFAULT_DIRECTORY_NAMES,
  MARKDOWN_VALIDATION_TARGET_DIAGNOSTICS,
  validateMarkdown,
} from "@/validation/steps/markdown";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitrarySpecTreeLinkScenario,
  markdownBrokenRelativeLink,
  markdownColonNamedBrokenLink,
  markdownDirectoryTarget,
  markdownDuplicateSiblingHeadings,
  markdownDuplicateSiblingHeadingsWithBrokenLink,
  markdownFileTarget,
  markdownMissingFragmentLink,
  markdownMissingScopePath,
  markdownRepeatedHeadingUnderDistinctParents,
  markdownSecondaryExtensionBrokenLink,
  markdownUnrelatedScopeFile,
  markdownValidFragmentLink,
  markdownValidRelativeLink,
  specTreeExcludedNodeCase,
  specTreeTreeAbsoluteLink,
} from "@testing/generators/validation/markdown";
import {
  arbitraryIdAbsentScenario,
  arbitraryIdDuplicateScenario,
  arbitraryIdMalformedScenario,
  arbitraryMigratingRootProductWithoutIdScenario,
  arbitraryNestedProductVisionIdAbsentScenario,
  arbitraryPriorFormIdAbsentScenario,
  arbitraryRootProductVisionIdAbsentScenario,
  gitTrackingRows,
} from "@testing/generators/validation/node-spec";
import {
  createInMemoryCanonicalPathResolver,
  runValidationInProcess,
} from "@testing/harnesses/validation/cli-in-memory";
import { withInMemoryMarkdownProject } from "@testing/harnesses/validation/markdown-in-memory";

describe("Given a markdown file with a valid relative link to an existing file", () => {
  it("reports no error for that link", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, writeLinkCase, validationDeps }) => {
      await writeLinkCase(
        markdownValidRelativeLink(sampleGeneratedValue(arbitrarySpecTreeLinkScenario()), relative(productDir, spxDir)),
      );

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.errors).toEqual([]);
      expect(result.success).toBe(true);
    });
  });
});

describe("Given a markdown file with a relative link to a non-existent file", () => {
  it("reports an error identifying the file, line number, and broken target", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, validationDeps }) => {
      const link = markdownBrokenRelativeLink(
        sampleGeneratedValue(arbitrarySpecTreeLinkScenario()),
        relative(productDir, spxDir),
      );
      const brokenFile = await write(link.citingFile, link.content);

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        expect.objectContaining({
          file: brokenFile,
          line: link.line,
          detail: expect.stringContaining(link.href),
        }),
      ]);
    });
  });
});

describe("Given a markdown file inside spx/ with a tree-absolute link", () => {
  it("resolves the link from the product root when spx validation markdown runs", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, writeLinkCase, commandDeps }) => {
      await writeLinkCase(specTreeTreeAbsoluteLink(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())));

      const result = await markdownCommand({ cwd: productDir }, commandDeps);

      expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);
      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    });
  });
});

describe("Given a markdown file with a valid heading fragment reference", () => {
  it("reports no error", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, writeLinkCase, validationDeps }) => {
      await writeLinkCase(
        markdownValidFragmentLink(sampleGeneratedValue(arbitrarySpecTreeLinkScenario()), relative(productDir, spxDir)),
      );

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.errors).toEqual([]);
      expect(result.success).toBe(true);
    });
  });
});

describe("Given a markdown file with a heading fragment referencing a non-existent heading", () => {
  it("reports an error", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, writeLinkCase, validationDeps }) => {
      const linkCase = markdownMissingFragmentLink(
        sampleGeneratedValue(arbitrarySpecTreeLinkScenario()),
        relative(productDir, spxDir),
      );
      const sourceFile = await writeLinkCase(linkCase);

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        expect.objectContaining({
          file: sourceFile,
          line: linkCase.link.line,
          detail: expect.stringContaining(linkCase.link.href),
        }),
      ]);
    });
  });
});

describe("Given spx/ contains duplicate sibling headings", () => {
  it("reports MD024 errors for the sibling duplicates", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, validationDeps }) => {
      const duplicates = markdownDuplicateSiblingHeadings(
        sampleGeneratedValue(arbitrarySpecTreeLinkScenario()),
        relative(productDir, spxDir),
      );
      const duplicatesFile = await write(duplicates.path, duplicates.content);

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.errors).toContainEqual(
        expect.objectContaining({
          file: duplicatesFile,
          detail: expect.stringContaining(MARKDOWN_CONFIG_CONTROL_KEYS.DUPLICATE_HEADINGS),
        }),
      );
    });
  });
});

describe("Given spx/ contains the same heading under different parent sections", () => {
  it("reports no MD024 error", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, validationDeps }) => {
      const repeated = markdownRepeatedHeadingUnderDistinctParents(
        sampleGeneratedValue(arbitrarySpecTreeLinkScenario()),
        relative(productDir, spxDir),
      );
      await write(repeated.path, repeated.content);

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.errors).toEqual([]);
      expect(result.success).toBe(true);
    });
  });
});

describe("Given docs/ contains duplicate sibling headings", () => {
  it("reports no MD024 errors for a docs directory target", async () => {
    await withInMemoryMarkdownProject(async ({ docsDir, productDir, write, validationDeps }) => {
      const duplicates = markdownDuplicateSiblingHeadings(
        sampleGeneratedValue(arbitrarySpecTreeLinkScenario()),
        relative(productDir, docsDir),
      );
      await write(duplicates.path, duplicates.content);

      const result = await validateMarkdown(
        { targets: [markdownDirectoryTarget(docsDir)], productDir },
        validationDeps,
      );

      expect(result.errors).toEqual([]);
      expect(result.success).toBe(true);
    });
  });

  it("reports no MD024 errors for a direct docs file target", async () => {
    await withInMemoryMarkdownProject(async ({ docsDir, productDir, write, validationDeps }) => {
      const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
      const duplicates = markdownDuplicateSiblingHeadings(
        scenario,
        join(relative(productDir, docsDir), scenario.docsSubdirectory),
      );
      const docsFile = await write(duplicates.path, duplicates.content);

      const result = await validateMarkdown({ targets: [markdownFileTarget(docsFile)], productDir }, validationDeps);

      expect(result.errors).toEqual([]);
      expect(result.success).toBe(true);
    });
  });
});

describe("Given docs/ contains other markdown errors", () => {
  it("still reports those non-MD024 errors", async () => {
    await withInMemoryMarkdownProject(async ({ docsDir, productDir, write, validationDeps }) => {
      const link = markdownDuplicateSiblingHeadingsWithBrokenLink(
        sampleGeneratedValue(arbitrarySpecTreeLinkScenario()),
        relative(productDir, docsDir),
      );
      const docsFile = await write(link.citingFile, link.content);

      const result = await validateMarkdown(
        { targets: [markdownDirectoryTarget(docsDir)], productDir },
        validationDeps,
      );

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        expect.objectContaining({ file: docsFile, line: link.line, detail: expect.stringContaining(link.href) }),
      ]);
    });
  });
});

describe("Given spx/EXCLUDE lists a node path", () => {
  it("skips direct markdown files in that node while child-node markdown files remain in scope", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, writeNodeStatusExclude, validationDeps }) => {
      const excluded = specTreeExcludedNodeCase(sampleGeneratedValue(arbitrarySpecTreeLinkScenario()));
      await writeNodeStatusExclude([excluded.excludeEntry]);
      const directFiles = await Promise.all(excluded.directFiles.map((link) => write(link.citingFile, link.content)));
      const childFile = await write(excluded.childNodeFile.citingFile, excluded.childNodeFile.content);

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);
      const reportedFiles = result.errors.map((error) => error.file);

      for (const directFile of directFiles) expect(reportedFiles).not.toContain(directFile);
      expect(reportedFiles).toContain(childFile);
    });
  });

  it("skips direct markdown files when the excluded node itself is the directory target", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, write, writeNodeStatusExclude, validationDeps }) => {
      const excluded = specTreeExcludedNodeCase(sampleGeneratedValue(arbitrarySpecTreeLinkScenario()));
      await writeNodeStatusExclude([excluded.excludeEntry]);
      const directFiles = await Promise.all(excluded.directFiles.map((link) => write(link.citingFile, link.content)));
      const childFile = await write(excluded.childNodeFile.citingFile, excluded.childNodeFile.content);

      const result = await validateMarkdown({
        targets: [markdownDirectoryTarget(join(productDir, excluded.nodeDirectory))],
        productDir,
      }, validationDeps);
      const reportedFiles = result.errors.map((error) => error.file);

      for (const directFile of directFiles) expect(reportedFiles).not.toContain(directFile);
      expect(reportedFiles).toContain(childFile);
    });
  });
});

describe("Given a declared-state node with [test] links to files that do not exist yet is listed in spx/EXCLUDE", () => {
  it("does not report those broken links in the node's direct markdown files", async () => {
    await withInMemoryMarkdownProject(
      async ({ productDir, spxDir, write, writeLinkCase, writeNodeStatusExclude, validationDeps }) => {
        const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
        await writeLinkCase(markdownValidRelativeLink(scenario, relative(productDir, spxDir)));
        const excluded = specTreeExcludedNodeCase(scenario);
        await write(
          join(excluded.nodeDirectory, "declared.md"),
          [
            "# Declared Outcome",
            "",
            "- Given context, when action, then result ([test](tests/declared.unit.test.ts))",
            "- Given other context, when other action, then other result ([test](tests/declared.integration.test.ts))",
            "",
          ].join("\n"),
        );
        await writeNodeStatusExclude([excluded.excludeEntry]);

        const result = await validateMarkdown(
          { targets: [markdownDirectoryTarget(spxDir)], productDir },
          validationDeps,
        );

        expect(result.errors).toEqual([]);
        expect(result.success).toBe(true);
      },
    );
  });
});

describe("Given a directory scope contains a broken .markdown file and no broken .md file", () => {
  it("reports no error for the directory and reports the broken link for the direct .markdown file", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, validationDeps }) => {
      const link = markdownSecondaryExtensionBrokenLink(
        sampleGeneratedValue(arbitrarySpecTreeLinkScenario()),
        relative(productDir, spxDir),
      );
      const markdownExtensionFile = await write(link.citingFile, link.content);

      const directoryResult = await validateMarkdown(
        { targets: [markdownDirectoryTarget(spxDir)], productDir },
        validationDeps,
      );
      const directFileResult = await validateMarkdown({
        targets: [markdownFileTarget(markdownExtensionFile)],
        productDir,
      }, validationDeps);

      expect(directoryResult.errors).toEqual([]);
      expect(directoryResult.success).toBe(true);
      expect(directFileResult.success).toBe(false);
      expect(directFileResult.errors).toEqual([
        expect.objectContaining({
          file: markdownExtensionFile,
          line: link.line,
          detail: expect.stringContaining(link.href),
        }),
      ]);
    });
  });
});

describe("Given a markdown file path contains a colon", () => {
  it("reports the file, line number, and rule detail instead of dropping the error", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, validationDeps }) => {
      const link = markdownColonNamedBrokenLink(
        sampleGeneratedValue(arbitrarySpecTreeLinkScenario()),
        relative(productDir, spxDir),
      );
      const colonFile = await write(link.citingFile, link.content);

      const result = await validateMarkdown({ targets: [markdownFileTarget(colonFile)], productDir }, validationDeps);

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        expect.objectContaining({
          file: colonFile,
          line: link.line,
          detail: expect.stringContaining(link.href),
        }),
      ]);
    });
  });
});

describe("Given a validated markdown directory", () => {
  it("leaves its file set unchanged with no config files or generated artifacts added", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, writeLinkCase, listEntries, validationDeps }) => {
      const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
      await writeLinkCase(specTreeTreeAbsoluteLink(scenario));
      await writeLinkCase(markdownValidRelativeLink(scenario, scenario.nodeDirectory));
      const [specTreeDirectory] = MARKDOWN_DEFAULT_DIRECTORY_NAMES;
      const validatedDirectory = join(productDir, specTreeDirectory);
      const entriesBefore = listEntries(validatedDirectory);

      await validateMarkdown({ targets: [markdownDirectoryTarget(validatedDirectory)], productDir }, validationDeps);

      expect(listEntries(validatedDirectory)).toEqual(entriesBefore);
    });
  });
});

describe.each(gitTrackingRows())(
  "Given a canonical-form node spec whose front matter carries no id and $tracking",
  ({ tracked }) => {
    it("reports an error naming the file", async () => {
      const { spec } = sampleGeneratedValue(arbitraryIdAbsentScenario());
      await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, trackUnrelatedFile, validationDeps }) => {
        if (tracked) await trackUnrelatedFile();
        const specFile = await write(spec.path, spec.content);

        const result = await validateMarkdown(
          { targets: [markdownDirectoryTarget(spxDir)], productDir },
          validationDeps,
        );

        expect(result.success).toBe(false);
        expect(result.errors).toEqual([expect.objectContaining({ file: specFile })]);
      }, SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO);
    });
  },
);

describe.each(gitTrackingRows())(
  "Given a node spec whose id is not a UUIDv7 in canonical lowercase hyphenated form and $tracking",
  ({ tracked }) => {
    it("reports an error naming the file, the line of the id, and the value", async () => {
      const { spec, id } = sampleGeneratedValue(arbitraryIdMalformedScenario());
      await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, trackUnrelatedFile, validationDeps }) => {
        if (tracked) await trackUnrelatedFile();
        const specFile = await write(spec.path, spec.content);

        const result = await validateMarkdown(
          { targets: [markdownDirectoryTarget(spxDir)], productDir },
          validationDeps,
        );

        expect(result.success).toBe(false);
        expect(result.errors).toEqual([
          expect.objectContaining({ file: specFile, line: spec.idLine, detail: expect.stringContaining(id) }),
        ]);
      }, SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO);
    });
  },
);

describe.each(gitTrackingRows())("Given two node specs inside spx/ that carry one id and $tracking", ({ tracked }) => {
  it("reports an error for each spec naming the file, the line of the id, and the other spec's path", async () => {
    const { first, second } = sampleGeneratedValue(arbitraryIdDuplicateScenario());
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, track, validationDeps }) => {
      const firstFile = await write(first.path, first.content);
      if (tracked) await track([first.path]);
      const secondFile = await write(second.path, second.content);

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.success).toBe(false);
      expect(result.errors).toHaveLength(2);
      expect(result.errors).toContainEqual(
        expect.objectContaining({ file: firstFile, line: first.idLine, detail: expect.stringContaining(second.path) }),
      );
      expect(result.errors).toContainEqual(
        expect.objectContaining({ file: secondFile, line: second.idLine, detail: expect.stringContaining(first.path) }),
      );
    }, SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO);
  });
});

describe("Given a prior-form node spec with no id", () => {
  it("reports no error for the missing id", async () => {
    const { spec } = sampleGeneratedValue(arbitraryPriorFormIdAbsentScenario());
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, validationDeps }) => {
      await write(spec.path, spec.content);

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.errors).toEqual([]);
      expect(result.success).toBe(true);
    });
  });
});

describe("Given a 4.0 Product Vision whose front matter carries no id", () => {
  it("reports an error naming a nested .product Product Vision file", async () => {
    const { spec } = sampleGeneratedValue(arbitraryNestedProductVisionIdAbsentScenario());
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, validationDeps }) => {
      const specFile = await write(spec.path, spec.content);

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([expect.objectContaining({ file: specFile })]);
    }, SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO);
  });

  it("reports an error naming a root .product.md declaring kind: product under pure 4.0 and migrating 4.0", async () => {
    const { spec } = sampleGeneratedValue(arbitraryRootProductVisionIdAbsentScenario());
    for (const migratingFrom of [undefined, SPEC_TREE_METHODOLOGY_LINE.THREE_TWO]) {
      await withInMemoryMarkdownProject(
        async ({ productDir, spxDir, write, validationDeps }) => {
          const specFile = await write(spec.path, spec.content);

          const result = await validateMarkdown(
            { targets: [markdownDirectoryTarget(spxDir)], productDir },
            validationDeps,
          );

          expect(result.success).toBe(false);
          expect(result.errors).toEqual([expect.objectContaining({ file: specFile })]);
        },
        SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO,
        migratingFrom,
      );
    }
  });

  it("reports an error naming a root .product.md without kind: product under pure 4.0", async () => {
    const { spec } = sampleGeneratedValue(arbitraryMigratingRootProductWithoutIdScenario());
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, validationDeps }) => {
      await write(spec.path, spec.content);

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir }, validationDeps);

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([expect.objectContaining({ detail: expect.stringContaining(spec.path) })]);
    }, SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO);
  });
});

describe("Given a 3.x root .product.md without kind: product or id under a migrating declaration", () => {
  it("reports no error for the missing id", async () => {
    const { spec } = sampleGeneratedValue(arbitraryMigratingRootProductWithoutIdScenario());
    await withInMemoryMarkdownProject(
      async ({ productDir, spxDir, write, validationDeps }) => {
        await write(spec.path, spec.content);

        const result = await validateMarkdown(
          { targets: [markdownDirectoryTarget(spxDir)], productDir },
          validationDeps,
        );

        expect(result.errors).toEqual([]);
        expect(result.success).toBe(true);
      },
      SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO,
      SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
    );
  });
});

describe("Given spx/ and docs/ directories exist", () => {
  it("validates both directories when spx validation markdown runs with no arguments", async () => {
    await withInMemoryMarkdownProject(async ({ docsDir, productDir, spxDir, write, writeLinkCase, commandDeps }) => {
      const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
      await writeLinkCase(markdownValidRelativeLink(scenario, relative(productDir, spxDir)));
      await writeLinkCase(markdownValidRelativeLink(scenario, relative(productDir, docsDir)));
      const specTreeBroken = markdownBrokenRelativeLink(scenario, relative(productDir, spxDir));
      const docsBroken = markdownBrokenRelativeLink(scenario, relative(productDir, docsDir));
      await write(specTreeBroken.citingFile, specTreeBroken.content);
      await write(docsBroken.citingFile, docsBroken.content);

      const result = await markdownCommand({ cwd: productDir }, commandDeps);

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
      expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.PROBLEM_TERM);
      expect(result.output).toContain(specTreeBroken.citingFile);
      expect(result.output).toContain(docsBroken.citingFile);
    });
  });
});

describe("Given spx/ is supplied as a positional operand", () => {
  it("validates only the specified directory", async () => {
    await withInMemoryMarkdownProject(async ({ docsDir, productDir, spxDir, write, writeLinkCase, commandDeps }) => {
      const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
      await writeLinkCase(markdownValidRelativeLink(scenario, relative(productDir, spxDir)));
      const docsBroken = markdownBrokenRelativeLink(scenario, relative(productDir, docsDir));
      await write(docsBroken.citingFile, docsBroken.content);

      const result = await markdownCommand({ cwd: productDir, files: [spxDir] }, commandDeps);

      expect(result.output).not.toContain(docsBroken.citingFile);
      expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);
      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    });
  });
});

describe("Given a file scope contains a missing markdown file path", () => {
  it("reports the skipped scope and exits 0 when no markdown target remains", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, commandDeps }) => {
      const missingFile = join(
        productDir,
        markdownMissingScopePath(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())),
      );

      const result = await markdownCommand({ cwd: productDir, files: [missingFile] }, commandDeps);

      expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.SKIPPED_FILE_SCOPE_PREFIX);
      expect(result.output).toContain(MARKDOWN_VALIDATION_TARGET_DIAGNOSTICS.MISSING_OR_UNRELATED_SCOPE);
      expect(result.output).toContain(missingFile);
      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    });
  });
});

describe("Given a file scope contains a path that is neither an existing directory nor a markdown file", () => {
  it("reports the skipped scope and exits 0 when no markdown target remains", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, write, commandDeps }) => {
      const unrelated = markdownUnrelatedScopeFile(sampleGeneratedValue(arbitrarySpecTreeLinkScenario()));
      const unrelatedFile = await write(unrelated.path, unrelated.content);

      const result = await markdownCommand({ cwd: productDir, files: [unrelatedFile] }, commandDeps);

      expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.SKIPPED_FILE_SCOPE_PREFIX);
      expect(result.output).toContain(MARKDOWN_VALIDATION_TARGET_DIAGNOSTICS.MISSING_OR_UNRELATED_SCOPE);
      expect(result.output).toContain(unrelatedFile);
      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    });
  });
});

describe("Given file scope contains both a valid markdown target and an unrelated file", () => {
  it("validates the markdown target and reports the skipped unrelated file", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, writeLinkCase, commandDeps }) => {
      const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
      const sourceFile = await writeLinkCase(markdownValidRelativeLink(scenario, relative(productDir, spxDir)));
      const unrelated = markdownUnrelatedScopeFile(scenario);
      const unrelatedFile = await write(unrelated.path, unrelated.content);

      const result = await markdownCommand({ cwd: productDir, files: [sourceFile, unrelatedFile] }, commandDeps);

      expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);
      expect(result.output).toContain(MARKDOWN_COMMAND_OUTPUT.SKIPPED_FILE_SCOPE_PREFIX);
      expect(result.output).toContain(unrelatedFile);
      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    });
  });
});

describe("Given a directory whose Markdown fails validation when spx validation all runs", () => {
  it("executes markdown validation as a pipeline step whose failure fails the pipeline and passes once skipped", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, spxDir, write, commandDeps }) => {
      const broken = markdownBrokenRelativeLink(
        sampleGeneratedValue(arbitrarySpecTreeLinkScenario()),
        relative(productDir, spxDir),
      );
      await write(broken.citingFile, broken.content);

      const markdownStage = markdownValidationLanguage.stages[0];
      const stages = [
        {
          ...markdownStage,
          run: (context: { readonly cwd: string; readonly files?: readonly string[]; readonly quiet?: boolean }) =>
            markdownCommand(
              { cwd: context.cwd, files: context.files ? [...context.files] : undefined, quiet: context.quiet },
              commandDeps,
            ),
        },
      ];

      const failingResult = await allCommand({ cwd: productDir, json: true }, { stages });
      const report = JSON.parse(failingResult.output) as AllValidationJsonOutput;

      expect(report.steps).toContainEqual(
        expect.objectContaining({
          name: VALIDATION_STAGE_DISPLAY_NAMES.MARKDOWN,
          exitCode: VALIDATION_EXIT_CODES.FAILURE,
        }),
      );
      expect(report.success).toBe(false);
      expect(failingResult.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);

      const skippedResult = await allCommand(
        {
          cwd: productDir,
          quiet: true,
          participationOverrides: [
            MARKDOWN_VALIDATION_STAGE_PARTICIPATION[VALIDATION_STAGE_DISPLAY_NAMES.MARKDOWN].override.flag,
          ],
        },
        { stages },
      );

      expect(skippedResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    });
  });
});

describe("Given the spx CLI when a user runs spx validation markdown", () => {
  it("registers the command and executes markdown validation over valid and broken operands in memory", async () => {
    await withInMemoryMarkdownProject(async ({ productDir, write, writeLinkCase, commandDeps }) => {
      const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
      const validRelDir = join("spx", "valid-scope");
      const brokenRelDir = join("spx", "in-memory-broken-scope");
      const validFile = await writeLinkCase(markdownValidRelativeLink(scenario, validRelDir));
      const brokenLink = markdownBrokenRelativeLink(scenario, brokenRelDir);
      const brokenFile = await write(brokenLink.citingFile, brokenLink.content);

      const domain = createValidationDomain({
        resolveCanonicalPath: createInMemoryCanonicalPathResolver({ [productDir]: productDir }),
        commandHandlers: {
          markdown: (options) => markdownCommand(options, commandDeps),
        },
      });
      const cliContext = {
        domain,
        processCwd: () => productDir,
        resolveProductDir: () => ({ productDir, isGitRepo: true }),
      };

      const helpResult = await runValidationInProcess(
        [
          validationCliDefinition.subcommands.markdown.commandName,
          validationCliDefinition.commanderHelpOperands.longFlag,
        ],
        cliContext,
      );
      expect(helpResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(helpResult.stdout).toContain(validationCliDefinition.subcommands.markdown.commandName);
      expect(helpResult.stdout).toContain(validationCliDefinition.subcommands.markdown.description);

      const validDirResult = await runValidationInProcess(
        [validationCliDefinition.subcommands.markdown.commandName, validRelDir],
        cliContext,
      );
      expect(validDirResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(validDirResult.stdout).toContain(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);

      const validFileResult = await runValidationInProcess(
        [validationCliDefinition.subcommands.markdown.commandName, relative(productDir, validFile)],
        cliContext,
      );
      expect(validFileResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(validFileResult.stdout).toContain(MARKDOWN_COMMAND_OUTPUT.NO_ISSUES);

      const brokenFileResult = await runValidationInProcess(
        [validationCliDefinition.subcommands.markdown.commandName, relative(productDir, brokenFile)],
        cliContext,
      );
      expect(brokenFileResult.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
      expect(brokenFileResult.stderr).toContain(brokenLink.href);
    });
  });
});
