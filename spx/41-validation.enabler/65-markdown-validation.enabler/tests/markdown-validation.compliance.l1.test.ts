import { relative } from "node:path";
import { describe, expect, it } from "vitest";

import { allCommand } from "@/commands/validation/all";
import { markdownCommand } from "@/commands/validation/markdown";
import { VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { SPEC_TREE_METHODOLOGY_LINE } from "@/lib/spec-tree/config";
import { getDefaultDirectories, validateMarkdown } from "@/validation/steps/markdown";
import { MARKDOWN_LINK_SHAPE_DIAGNOSTICS } from "@/validation/steps/markdown-link-shape-rule";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitrarySpecTreeLinkScenario,
  markdownBrokenRelativeLink,
  markdownDirectoryTarget,
  markdownFileTarget,
  markdownValidRelativeLink,
  specTreeAdmittedEvidenceShapeLinks,
  specTreeBackslashSeparatedLinks,
  specTreeDecisionPathAdmittedCases,
  specTreeDecisionPathTextCases,
  specTreeDecisionPathUntrackedTextCases,
  specTreeExistingTargetLinks,
  specTreeMissingTargetLinks,
  specTreeRejectedShapeLinks,
  specTreeTreeAbsoluteEvidenceLinks,
  specTreeTreeAbsoluteLink,
} from "@testing/generators/validation/markdown";
import { arbitraryIdExcludedScenario } from "@testing/generators/validation/node-spec";
import { judgeLeadingSlugs, nodeSpecIdentityAt } from "@testing/harnesses/spec-tree/leading-slug";
import { withMarkdownTempProject } from "@testing/harnesses/validation/markdown";
import { MARKDOWN_HARNESS_TIMEOUT } from "@testing/harnesses/with-markdown-env";

describe("ALWAYS: broken links fail spx validation all", () => {
  it("fails the full pipeline when a spec-tree markdown file carries a broken link", async () => {
    await withMarkdownTempProject(async ({ productDir, spxDir, write, writeLinkCase }) => {
      const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
      await writeLinkCase(markdownValidRelativeLink(scenario, relative(productDir, spxDir)));
      const { citingFile, content } = markdownBrokenRelativeLink(scenario, relative(productDir, spxDir));
      await write(citingFile, content);

      const result = await allCommand({ cwd: productDir, quiet: true });

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
    });
  }, MARKDOWN_HARNESS_TIMEOUT);

  it("passes the full pipeline when the same markdown carries no broken link", async () => {
    await withMarkdownTempProject(async ({ productDir, spxDir, writeLinkCase }) => {
      await writeLinkCase(
        markdownValidRelativeLink(sampleGeneratedValue(arbitrarySpecTreeLinkScenario()), relative(productDir, spxDir)),
      );

      const result = await allCommand({ cwd: productDir, quiet: true });

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    });
  }, MARKDOWN_HARNESS_TIMEOUT);
});

describe("NEVER: validate directories outside spx/ and docs/ by default", () => {
  it("leaves a broken markdown file outside spx/ and docs/ unvalidated", async () => {
    await withMarkdownTempProject(async ({ docsDir, productDir, spxDir, write, writeLinkCase }) => {
      const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
      await writeLinkCase(markdownValidRelativeLink(scenario, relative(productDir, spxDir)));
      await writeLinkCase(markdownValidRelativeLink(scenario, relative(productDir, docsDir)));
      const { citingFile, content } = markdownBrokenRelativeLink(scenario, scenario.outsideDirectory);
      await write(citingFile, content);

      const result = await markdownCommand({ cwd: productDir });

      expect(getDefaultDirectories(productDir)).toEqual([spxDir, docsDir]);
      expect(result.output).not.toContain(citingFile);
      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    });
  }, MARKDOWN_HARNESS_TIMEOUT);

  it("reports the same broken markdown file once it sits inside a default directory", async () => {
    await withMarkdownTempProject(async ({ docsDir, productDir, spxDir, write, writeLinkCase }) => {
      const scenario = sampleGeneratedValue(arbitrarySpecTreeLinkScenario());
      await writeLinkCase(markdownValidRelativeLink(scenario, relative(productDir, spxDir)));
      const { citingFile, content } = markdownBrokenRelativeLink(scenario, relative(productDir, docsDir));
      await write(citingFile, content);

      const result = await markdownCommand({ cwd: productDir });

      expect(result.output).toContain(citingFile);
      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
    });
  }, MARKDOWN_HARNESS_TIMEOUT);
});

describe("Inside spx/, a ../ climb, a leading-slash anchor, a relative link into a descendant node, and a backslash-separated href each fail", () => {
  it.each(specTreeRejectedShapeLinks(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "reports $link.href by its shape, naming the file, the line, and the link",
    async ({ link, supportingFiles, diagnostic }) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, writeLinkCase }) => {
        const citingFile = await writeLinkCase({ link, supportingFiles });

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.success).toBe(false);
        expect(result.errors).toContainEqual(
          expect.objectContaining({
            file: citingFile,
            line: link.line,
            detail: expect.stringContaining(link.href),
          }),
        );
        expect(result.errors).toContainEqual(
          expect.objectContaining({
            file: citingFile,
            line: link.line,
            detail: expect.stringContaining(diagnostic),
          }),
        );
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );

  it.each(specTreeBackslashSeparatedLinks(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "reports the $slashShape path written with $spelling backslashes as $reportedHref, naming the file, the line, and the link, though every reading of it names a tracked file",
    async ({ link, supportingFiles, trackedPaths, reportedHref }) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, writeLinkCase }) => {
        const citingFile = await writeLinkCase({ link, supportingFiles, trackedPaths });

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.success).toBe(false);
        expect(result.errors).toContainEqual(
          expect.objectContaining({
            file: citingFile,
            line: link.line,
            detail: expect.stringContaining(reportedHref),
          }),
        );
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );

  it("admits a tree-absolute link to the same file", async () => {
    await withMarkdownTempProject(async ({ productDir, spxDir, writeLinkCase }) => {
      const citingFile = await writeLinkCase(
        specTreeTreeAbsoluteLink(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())),
      );

      const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

      expect(result.errors.filter((error) => error.file === citingFile)).toEqual([]);
    });
  }, MARKDOWN_HARNESS_TIMEOUT);
});

describe("Inside spx/, a link that resolves to no tracked file fails as a broken link", () => {
  it.each(specTreeMissingTargetLinks(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "reports the broken link $href naming the file, the line, and the link",
    async (link) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, write }) => {
        const citingFile = await write(link.citingFile, link.content);

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.success).toBe(false);
        expect(result.errors).toContainEqual(
          expect.objectContaining({
            file: citingFile,
            line: link.line,
            detail: expect.stringContaining(link.href),
          }),
        );
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );

  it.each(specTreeExistingTargetLinks(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "reports the broken link $link.href when its target exists but is not tracked",
    async ({ link, targetFile, targetContent }) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, track, write }) => {
        await write(targetFile, targetContent);
        const citingFile = await write(link.citingFile, link.content);
        await track([link.citingFile]);

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.success).toBe(false);
        expect(result.errors).toContainEqual(
          expect.objectContaining({
            file: citingFile,
            line: link.line,
            detail: expect.stringContaining(link.href),
          }),
        );
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );

  it.each(specTreeExistingTargetLinks(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "admits the link $link.href once its target is tracked",
    async ({ link, targetFile, targetContent }) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, track, write }) => {
        await write(targetFile, targetContent);
        const citingFile = await write(link.citingFile, link.content);
        await track([link.citingFile, targetFile]);

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.errors.filter((error) => error.file === citingFile)).toEqual([]);
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );
});

describe("Inside spx/, an assertion evidence link whose href is tree-absolute fails", () => {
  it.each(specTreeTreeAbsoluteEvidenceLinks(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "reports [$text]($link.href) with a $targetTracking target, naming the file, the line, and the link",
    async ({ link, supportingFiles, trackedPaths }) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, writeLinkCase }) => {
        const citingFile = await writeLinkCase({ link, supportingFiles, trackedPaths });

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.success).toBe(false);
        expect(
          result.errors.filter((error) => !error.detail.includes(MARKDOWN_LINK_SHAPE_DIAGNOSTICS.UNTRACKED_TARGET)),
        ).toContainEqual(
          expect.objectContaining({
            file: citingFile,
            line: link.line,
            detail: expect.stringContaining(link.href),
          }),
        );
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );

  it.each(specTreeAdmittedEvidenceShapeLinks(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "admits [$text]($link.href) to a tracked target",
    async ({ link, supportingFiles, trackedPaths }) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, writeLinkCase }) => {
        const citingFile = await writeLinkCase({ link, supportingFiles, trackedPaths });

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.errors.filter((error) => error.file === citingFile)).toEqual([]);
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );
});

describe("Inside spx/, a tracked decision's path written as text outside a link fails", () => {
  it.each(specTreeDecisionPathTextCases(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "reports the decision path on line $link.line naming the file, the line, and the path",
    async ({ link, supportingFiles, trackedPaths }) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, writeLinkCase }) => {
        const citingFile = await writeLinkCase({ link, supportingFiles, trackedPaths });

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.success).toBe(false);
        expect(result.errors).toContainEqual(
          expect.objectContaining({
            file: citingFile,
            line: link.line,
            detail: expect.stringContaining(link.href),
          }),
        );
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );

  it.each(specTreeDecisionPathAdmittedCases(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "does not report the decision path inside a fenced code block or a link (line $link.line)",
    async ({ link, supportingFiles, trackedPaths }) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, writeLinkCase }) => {
        const citingFile = await writeLinkCase({ link, supportingFiles, trackedPaths });

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.errors.filter((error) => error.file === citingFile)).toEqual([]);
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );

  it.each(specTreeDecisionPathUntrackedTextCases(sampleGeneratedValue(arbitrarySpecTreeLinkScenario())))(
    "does not report $link.href written as text when it names no tracked decision",
    async ({ link, supportingFiles, trackedPaths }) => {
      await withMarkdownTempProject(async ({ productDir, spxDir, writeLinkCase }) => {
        const citingFile = await writeLinkCase({ link, supportingFiles, trackedPaths });

        const result = await validateMarkdown({ targets: [markdownDirectoryTarget(spxDir)], productDir });

        expect(result.errors.filter((error) => error.file === citingFile)).toEqual([]);
      });
    },
    MARKDOWN_HARNESS_TIMEOUT,
  );
});

describe("Node spec id uniqueness", () => {
  it("is judged across every node spec under spx/ when a run validates only one spec file", async () => {
    const { excluded, validated } = sampleGeneratedValue(arbitraryIdExcludedScenario());
    await withMarkdownTempProject(async ({ productDir, write }) => {
      await write(excluded.path, excluded.content);
      const validatedFile = await write(validated.path, validated.content);

      const result = await validateMarkdown({ targets: [markdownFileTarget(validatedFile)], productDir });

      expect(result.success).toBe(false);
      expect(result.errors).toEqual([
        expect.objectContaining({
          file: validatedFile,
          line: validated.idLine,
          detail: expect.stringContaining(excluded.path),
        }),
      ]);
    }, SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO);
  }, MARKDOWN_HARNESS_TIMEOUT);

  it("counts the id of a spec listed in spx/EXCLUDE without reporting that spec itself", async () => {
    const { excluded, validated } = sampleGeneratedValue(arbitraryIdExcludedScenario());
    await withMarkdownTempProject(async ({ productDir, spxDir, write, writeNodeStatusExclude }) => {
      const excludedFile = await write(excluded.path, excluded.content);
      const validatedFile = await write(validated.path, validated.content);
      await writeNodeStatusExclude([excluded.nodeDirectory]);

      const result = await validateMarkdown({
        targets: [markdownDirectoryTarget(spxDir)],
        productDir,
        applyNodeStatusExcludes: true,
      });

      expect(result.success).toBe(false);
      expect(result.errors.map((error) => error.file)).not.toContain(excludedFile);
      expect(result.errors).toEqual([
        expect.objectContaining({
          file: validatedFile,
          line: validated.idLine,
          detail: expect.stringContaining(excluded.path),
        }),
      ]);
    }, SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO);
  }, MARKDOWN_HARNESS_TIMEOUT);
});

describe("slug scope", () => {
  const malformedRow = "- retry-in-5s: ALWAYS: a failed capture retries.\n";
  const canonicalSpec = "spx/21-capture.capability/capture.spec.md";
  const priorFormSpec = "spx/21-capture.enabler/capture.md";
  const nodeSpecs = [nodeSpecIdentityAt(canonicalSpec), { ...nodeSpecIdentityAt(priorFormSpec), canonical: false }];

  it.each([canonicalSpec, priorFormSpec, "spx/21-capture.capability/15-capture.pdr.md", "spx/15-levels.adr.md"])(
    "judges the leading slugs of the node spec or decision record %s under the 4.0 grammar",
    (path) => {
      expect(judgeLeadingSlugs({ path, text: malformedRow }, { selectsFourZero: true, nodeSpecs })).toHaveLength(1);
    },
  );

  it.each([
    "spx/21-capture.capability/ISSUES.md",
    "spx/21-capture.capability/PLAN.md",
    "spx/21-capture.capability/capture.outcome.md",
    "spx/21-capture.capability/knowledge/retry.md",
    "docs/capture.md",
  ])("judges no leading slug in %s, which is neither a node spec nor a decision record", (path) => {
    expect(judgeLeadingSlugs({ path, text: malformedRow }, { selectsFourZero: true, nodeSpecs })).toEqual([]);
  });

  it("judges no leading slug under a declaration that selects only the 3.x grammar", () => {
    expect(judgeLeadingSlugs({ path: canonicalSpec, text: malformedRow }, { selectsFourZero: false, nodeSpecs }))
      .toEqual([]);
  });
});
