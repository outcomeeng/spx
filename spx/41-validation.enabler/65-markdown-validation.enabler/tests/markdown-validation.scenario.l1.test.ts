import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { MARKDOWN_COMMAND_OUTPUT, markdownCommand } from "@/commands/validation/markdown";
import { VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { SPEC_TREE_METHODOLOGY_LINE } from "@/lib/spec-tree";
import {
  MARKDOWN_CONFIG_CONTROL_KEYS,
  MARKDOWN_DEFAULT_DIRECTORY_NAMES,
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
  markdownRepeatedHeadingUnderDistinctParents,
  markdownSecondaryExtensionBrokenLink,
  markdownValidFragmentLink,
  markdownValidRelativeLink,
  specTreeExcludedNodeCase,
  specTreeTreeAbsoluteLink,
} from "@testing/generators/validation/markdown";
import {
  arbitraryIdAbsentScenario,
  arbitraryIdDuplicateScenario,
  arbitraryIdMalformedScenario,
  arbitraryPriorFormIdAbsentScenario,
  gitTrackingRows,
} from "@testing/generators/validation/node-spec";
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
