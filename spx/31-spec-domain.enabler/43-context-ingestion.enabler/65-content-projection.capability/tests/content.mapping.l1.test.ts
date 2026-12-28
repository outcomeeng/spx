import { describe, expect, it } from "vitest";

import { METHODOLOGY_SECTION } from "@/config/methodology";
import {
  DECISION_KINDS,
  KIND_REGISTRY,
  NODE_KINDS,
  projectSpecContextDocument,
  SPEC_CONTEXT_MODE,
  SPEC_TREE_CONFIG,
  type SpecContextKindRegistry,
} from "@/lib/spec-tree";
import {
  generatedMethodologyVersionFormSections,
  generatedMigratingMethodology,
} from "@testing/generators/config/descriptors";
import { arbitraryFixtureAuthoredLine } from "@testing/generators/methodology/tree";
import { kindOpeningCasesWithOtherKeyword, openingLineCases } from "@testing/generators/spec-tree/digest-paragraphs";
import { kindOpeningCases, VARIANT_KIND, variantParentCases } from "@testing/generators/spec-tree/kind-grammar";
import {
  decisionStatementParagraph,
  freeDecisionPath,
  freeNodeSpecPath,
  openingParagraph,
} from "@testing/generators/spec-tree/rich-context";
import { sampleSpecTreeTestValue, SPEC_TREE_TEST_GENERATOR } from "@testing/generators/spec-tree/spec-tree";
import { contextShowEntries, documentAt, methodologyDeclaredConfig } from "@testing/harnesses/spec/context";
import { withInMemoryContextEnv, withInMemoryRichContextEnv } from "@testing/harnesses/spec/in-memory-context";
import { selectSnapshotNode } from "@testing/harnesses/spec/node-selection";

describe("spec context Digest paragraphs", () => {
  it.each(NODE_KINDS)("maps a %s node to the paragraph its kind registry's opening keyword opens", async (kind) => {
    await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const slug = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
      const specPath = freeNodeSpecPath(env.fixture, kind, slug);
      const opening = openingParagraph(KIND_REGISTRY[kind].opening, slug);
      // Every other kind's opening and a prose paragraph precede this kind's
      // opening, so only the keyword the registry resolves for this kind can
      // select the expected paragraph.
      const otherOpenings = NODE_KINDS.filter((other) => other !== kind).map((other) =>
        openingParagraph(KIND_REGISTRY[other].opening, slug)
      );
      await env.writeRaw(
        specPath,
        `# ${slug}\n\n${
          [...otherOpenings, decisionStatementParagraph(slug), opening].join("\n")
        }\nA later paragraph.\n`,
      );
      const entries = await contextShowEntries({ ...env.collaborators, targets: [], cwd: env.productDir });
      expect(documentAt(entries, specPath)?.content).toBe(opening);
    });
  });

  it.each(NODE_KINDS)(
    "maps a %s node to the paragraph the given kind registry's keyword opens, not the static registry's",
    async (kind) => {
      await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
        await env.materialize();
        // The given registry rotates the openings across node kinds, so each
        // kind resolves another kind's keyword and the static keyword for this
        // kind selects a different paragraph than the given one.
        const registry = Object.fromEntries(
          NODE_KINDS.map((each, index) => [
            each,
            { opening: KIND_REGISTRY[NODE_KINDS[(index + 1) % NODE_KINDS.length]].opening },
          ]),
        ) as SpecContextKindRegistry;
        const keyword = registry[kind]?.opening;
        expect(keyword).not.toBe(KIND_REGISTRY[kind].opening);
        const slug = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
        // Every fixture node spec carries every kind's opening, so each one
        // resolves a Digest under the rotated registry as well.
        for (const node of (await env.readFilesystemSnapshot()).allNodes) {
          if (node.ref?.path === undefined) continue;
          await env.writeRaw(
            node.ref.path,
            `# ${node.slug}\n\n${
              NODE_KINDS.map((each) => openingParagraph(KIND_REGISTRY[each].opening, node.slug)).join("\n")
            }`,
          );
        }
        const specPath = freeNodeSpecPath(env.fixture, kind, slug);
        const opening = openingParagraph(String(keyword), slug);
        const otherOpenings = NODE_KINDS.map((other) => KIND_REGISTRY[other].opening)
          .filter((other) => other !== keyword)
          .map((other) => openingParagraph(other, slug));
        await env.writeRaw(specPath, `# ${slug}\n\n${[...otherOpenings, opening].join("\n")}`);
        const entries = await contextShowEntries({
          ...env.collaborators,
          targets: [],
          cwd: env.productDir,
          fileSystem: {
            ...env.collaborators.fileSystem,
            resolveKindRegistry: async () => ({ ok: true, value: registry }),
          },
        });
        expect(documentAt(entries, specPath)?.content).toBe(opening);
      });
    },
  );

  it.each(kindOpeningCases())(
    "maps a $label node of either grammar to the paragraph its kind's stated keyword opens, behind every other keyword's",
    async ({ kind, expectedOpening }) => {
      const selection = await selectSnapshotNode([kind], KIND_REGISTRY);
      const slug = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
      const opening = openingParagraph(expectedOpening, slug);
      const otherOpenings = kindOpeningCases()
        .filter((other) => other.expectedOpening !== expectedOpening)
        .map((other) => openingParagraph(other.expectedOpening, slug));
      expect(projectSpecContextDocument(selection, [...otherOpenings, opening].join("\n"))).toMatchObject({
        content: opening,
      });
    },
  );

  it.each(kindOpeningCasesWithOtherKeyword())(
    "maps a $label node of either grammar to the paragraph the given registry's keyword opens, behind its stated keyword's",
    async ({ kind, expectedOpening, otherKeyword }) => {
      const selection = await selectSnapshotNode([kind], { [kind]: { opening: otherKeyword } });
      const slug = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
      const opening = openingParagraph(otherKeyword, slug);
      expect(
        projectSpecContextDocument(selection, `${openingParagraph(expectedOpening, slug)}\n${opening}`),
      ).toMatchObject({ content: opening });
    },
  );

  it.each(variantParentCases())(
    "maps a variant node to the paragraph its parent kind's stated keyword opens: $label",
    async ({ parentKind }) => {
      const parent = kindOpeningCases().find(({ kind }) => kind === parentKind);
      expect(parent).toBeDefined();
      if (parent === undefined) return;
      const selection = await selectSnapshotNode([parentKind, VARIANT_KIND], KIND_REGISTRY);
      const slug = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
      const opening = openingParagraph(parent.expectedOpening, slug);
      const otherOpenings = kindOpeningCases()
        .filter((other) => other.expectedOpening !== parent.expectedOpening)
        .map((other) => openingParagraph(other.expectedOpening, slug));
      expect(projectSpecContextDocument(selection, [...otherOpenings, opening].join("\n"))).toMatchObject({
        content: opening,
      });
    },
  );

  it.each(DECISION_KINDS)(
    "maps a %s decision to its decision statement under every methodology version declaration",
    async (kind) => {
      // Each accepted version form, and an open migration whose source differs
      // from its target: the statement is selected the same way under each.
      const sections = [
        ...Object.values(generatedMethodologyVersionFormSections(arbitraryFixtureAuthoredLine()).sections),
        generatedMigratingMethodology(arbitraryFixtureAuthoredLine()).section,
      ];
      for (const section of sections) {
        await withInMemoryContextEnv(
          { ...methodologyDeclaredConfig(), [METHODOLOGY_SECTION]: section },
          async (env) => {
            await env.materialize();
            const slug = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
            const decisionPath = freeDecisionPath(env.fixture, kind, slug);
            const statement = decisionStatementParagraph(slug);
            await env.writeRaw(decisionPath, `# ${slug}\n\n${statement}\n## Rationale\n\nBecause.\n`);
            const entries = await contextShowEntries({ ...env.collaborators, targets: [], cwd: env.productDir });
            expect(documentAt(entries, decisionPath)?.content, JSON.stringify(section)).toBe(statement);
          },
        );
      }
    },
  );

  it("maps a product nested below the root to Full in a projection that gives every node a Digest", async () => {
    const selection = await selectSnapshotNode([SPEC_TREE_CONFIG.PRODUCT.KIND], KIND_REGISTRY);
    const source = decisionStatementParagraph(sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug()));
    expect(selection.mode).toBe(SPEC_CONTEXT_MODE.FULL);
    expect(projectSpecContextDocument(selection, source)).toMatchObject({ content: source });
  });

  it("maps a projected product document to Full wherever it is projected and never to a Digest", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      // Wherever the product is projected it carries its complete source; no
      // call renders it as an opening paragraph.
      for (
        const targets of [[], [paths.targetId], [paths.rootDirectory]]
      ) {
        const entries = await contextShowEntries({ ...env.collaborators, targets, cwd: env.productDir });
        expect(documentAt(entries, paths.productPath)?.content, JSON.stringify(targets))
          .toBe(paths.sourceText[paths.productPath]);
      }
    });
  });
});

describe.each(kindOpeningCasesWithOtherKeyword())(
  "spec context opening lines of a $label node",
  ({ kind, expectedOpening, otherKeyword }) => {
    it.each(openingLineCases(expectedOpening, otherKeyword))(
      "maps the arrangement $label to its Digest",
      async ({ body, expected }) => {
        const selection = await selectSnapshotNode([kind], KIND_REGISTRY);
        if (expected === undefined) {
          expect(() => projectSpecContextDocument(selection, body)).toThrow(selection.path);
          return;
        }
        expect(projectSpecContextDocument(selection, body)).toMatchObject({ content: expected });
      },
    );
  },
);
