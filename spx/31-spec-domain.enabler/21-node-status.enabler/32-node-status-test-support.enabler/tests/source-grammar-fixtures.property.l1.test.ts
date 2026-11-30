import { readdir } from "node:fs/promises";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { GIT_NULL_DELIMITED_FLAG, GIT_NULL_RECORD_SEPARATOR } from "@/lib/git/name-status";
import { GIT_STATUS_PORCELAIN_ARGS } from "@/lib/git/root";
import { NODE_STATUS_CLAIM_SECTION, NODE_STATUS_EVIDENCE_OUTCOME, NODE_STATUS_MALLEABILITY } from "@/lib/node-status";
import {
  createFilesystemSpecTreeSource,
  readSpecTree,
  SPEC_CONTEXT_SELECTED_METADATA_KEY,
  SPEC_TREE_AUDIT_TAG_TEXT,
  SPEC_TREE_CONFIG,
  SPEC_TREE_EVIDENCE_KEY_KIND,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_VERIFICATION_TYPE,
  type SpecTreeEvidenceReference,
  splitSpecContextFrontMatter,
} from "@/lib/spec-tree";
import { compareAsciiStrings } from "@/lib/state-store";
import { NODE_STATUS_TEST_GENERATOR, SOURCE_GRAMMAR_AUDIT_FORM } from "@testing/generators/node-status/node-status";
import { GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-constants";
import {
  runFixtureGit,
  type SourceGrammarNodeRepository,
  withClassificationTree,
  withSourceGrammarNodeRepository,
} from "@testing/harnesses/node-status/node-status";
import {
  assertProperty,
  PROPERTY_CLASSIFICATION,
  propertyTestEnvelopeTimeoutMs,
} from "@testing/harnesses/property/property";

const SPEC_TREE_PREFIX = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}${SPEC_TREE_GRAMMAR.PATH_SEPARATOR}`;

/** The evidence references the spec-tree reader reads from the repository node's spec under its declaration. */
async function readNodeReferences(
  repository: SourceGrammarNodeRepository,
): Promise<readonly SpecTreeEvidenceReference[]> {
  const snapshot = await readSpecTree({
    source: createFilesystemSpecTreeSource({ productDir: repository.env.productDir }),
  });
  const node = snapshot.allNodes.find((candidate) => candidate.id === repository.nodeId);
  if (node === undefined) throw new Error(`The spec-tree reader reads no node ${repository.nodeId}`);
  return node.evidenceReferences;
}

function auditReferences(references: readonly SpecTreeEvidenceReference[]): readonly SpecTreeEvidenceReference[] {
  return references.filter((reference) => reference.verificationType === SPEC_TREE_VERIFICATION_TYPE.AUDIT);
}

/** Every path git's index holds in the product directory, read NUL-terminated. */
async function indexedPaths(productDir: string): Promise<readonly string[]> {
  const listing = await runFixtureGit(productDir, [GIT_TEST_SUBCOMMANDS.LS_FILES, GIT_NULL_DELIMITED_FLAG], {
    stripFinalNewline: false,
  });
  return listing.split(GIT_NULL_RECORD_SEPARATOR).filter((path) => path.length > 0);
}

describe("source-grammar fixtures", () => {
  it(
    "source-grammar-node-fixtures: the spec carries the node's audit-tag form and declared Malleability",
    async () => {
      await assertProperty(
        NODE_STATUS_TEST_GENERATOR.sourceGrammarFixture(),
        async ({ node, declaration }) => {
          await withSourceGrammarNodeRepository(node, declaration, async (repository) => {
            const specText = await repository.env.readFile(repository.specPath);
            const { frontMatter } = splitSpecContextFrontMatter(specText, repository.specPath);
            const audits = auditReferences(await readNodeReferences(repository));

            if (node.facts.malleability === undefined) {
              expect(frontMatter).toBeUndefined();
            } else {
              expect((parse(frontMatter ?? "") as Record<string, unknown>)[SPEC_CONTEXT_SELECTED_METADATA_KEY]).toBe(
                node.facts.malleability,
              );
            }
            expect(repository.declaredMalleability).toBe(
              node.facts.malleability ?? NODE_STATUS_MALLEABILITY.IMPLEMENTATION,
            );

            switch (node.facts.auditForm) {
              case SOURCE_GRAMMAR_AUDIT_FORM.NONE:
                expect(audits).toEqual([]);
                break;
              case SOURCE_GRAMMAR_AUDIT_FORM.LINKED_TAG:
                expect(audits.map((reference) => reference.key)).toEqual([
                  { kind: SPEC_TREE_EVIDENCE_KEY_KIND.SLUG, slug: node.ruleSlug },
                ]);
                expect(specText).toContain(`[${SPEC_TREE_AUDIT_TAG_TEXT.CURRENT}](`);
                break;
              case SOURCE_GRAMMAR_AUDIT_FORM.PATHLESS_REVIEW:
                expect(audits.map((reference) => reference.key.kind)).toEqual([SPEC_TREE_EVIDENCE_KEY_KIND.UNKEYED]);
                expect(specText).toContain(`[${SPEC_TREE_AUDIT_TAG_TEXT.LEGACY}]`);
                break;
              default:
                expect(audits.map((reference) => reference.key.kind)).toEqual([SPEC_TREE_EVIDENCE_KEY_KIND.UNKEYED]);
                expect(specText).toContain(`[${SPEC_TREE_AUDIT_TAG_TEXT.CURRENT}]`);
            }
          });
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
    propertyTestEnvelopeTimeoutMs(PROPERTY_CLASSIFICATION.SMALL_L1),
  );

  it(
    "source-grammar-node-repositories: the repository commits the node, its passing test and subjects, and its resolvers answer passed",
    async () => {
      await assertProperty(
        NODE_STATUS_TEST_GENERATOR.sourceGrammarRepository(),
        async ({ node, declaration }) => {
          await withSourceGrammarNodeRepository(node, declaration, async (repository) => {
            const productDir = repository.env.productDir;
            const indexed = await indexedPaths(productDir);
            const workingChanges = await runFixtureGit(productDir, [...GIT_STATUS_PORCELAIN_ARGS]);
            const references = await readNodeReferences(repository);
            const testReferences = references.filter(
              (reference) => reference.verificationType === SPEC_TREE_VERIFICATION_TYPE.TEST,
            );
            const keyedAudits = auditReferences(references).flatMap((reference) =>
              reference.key.kind === SPEC_TREE_EVIDENCE_KEY_KIND.SLUG ? [reference.key.slug] : []
            );
            const specText = await repository.env.readFile(repository.specPath);

            expect(repository.testPaths).toHaveLength(1);
            for (const path of [repository.specPath, ...repository.testPaths, ...repository.subjectPaths]) {
              expect(indexed).toContain(path);
            }
            expect(workingChanges).toBe("");
            expect(testReferences.map((reference) => reference.key)).toEqual(
              repository.testPaths.map((path) => ({ kind: SPEC_TREE_EVIDENCE_KEY_KIND.PATH, path })),
            );
            expect(repository.auditRuleSlugs).toEqual(keyedAudits);
            expect(
              specText.includes(`[${SPEC_TREE_AUDIT_TAG_TEXT.CURRENT}`)
                || specText.includes(`[${SPEC_TREE_AUDIT_TAG_TEXT.LEGACY}]`),
            ).toBe(
              node.facts.auditForm !== SOURCE_GRAMMAR_AUDIT_FORM.NONE,
            );

            const resolvers = repository.passingResolvers();
            const outcomes = await resolvers.resolveOutcome(repository.nodeId, repository.testPaths);
            const attributed = await resolvers.resolveAttributedResults(repository.nodeId, {
              auditRuleSlugs: repository.auditRuleSlugs,
              evidenceKinds: [NODE_STATUS_CLAIM_SECTION.TEST],
            });
            expect(Object.values(outcomes)).toEqual(
              repository.testPaths.map(() => NODE_STATUS_EVIDENCE_OUTCOME.PASSED),
            );
            expect(Object.keys(attributed.audit ?? {})).toEqual(repository.auditRuleSlugs);
            expect(Object.keys(attributed.evidence ?? {})).toEqual([NODE_STATUS_CLAIM_SECTION.TEST]);
            for (
              const result of [...Object.values(attributed.audit ?? {}), ...Object.values(attributed.evidence ?? {})]
            ) {
              expect(result?.verdict).toBe(NODE_STATUS_EVIDENCE_OUTCOME.PASSED);
            }
          });
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
    propertyTestEnvelopeTimeoutMs(PROPERTY_CLASSIFICATION.SMALL_L1),
  );

  it(
    "tracking-scope: trackSpecTree and commitProjection index every declared spec-tree file and nothing outside spx/",
    async () => {
      await assertProperty(
        NODE_STATUS_TEST_GENERATOR.classificationTree(),
        async (fixture) => {
          await withClassificationTree(fixture, async ({ env, expectations, commitProjection }) => {
            const declared = [
              ...expectations.flatMap((expectation) => [
                [
                  SPEC_TREE_CONFIG.ROOT_DIRECTORY,
                  expectation.nodeId,
                  `${expectation.slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`,
                ]
                  .join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
                ...expectation.evidencePaths,
              ]),
              ...(expectations.some((expectation) => expectation.facts.isExcluded)
                ? [`${SPEC_TREE_PREFIX}${SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME}`]
                : []),
            ].sort(compareAsciiStrings);
            const outsideEntries = (await readdir(env.productDir)).filter(
              (entry) => entry !== SPEC_TREE_CONFIG.ROOT_DIRECTORY && !entry.startsWith("."),
            );
            expect(outsideEntries).not.toEqual([]);

            const tracked = await indexedPaths(env.productDir);
            expect(tracked.filter((path) => !path.startsWith(SPEC_TREE_PREFIX))).toEqual([]);
            expect([...tracked].sort(compareAsciiStrings)).toEqual(declared);

            await commitProjection();

            const committed = await indexedPaths(env.productDir);
            expect(committed.filter((path) => !path.startsWith(SPEC_TREE_PREFIX))).toEqual([]);
            for (const path of declared) expect(committed).toContain(path);
          });
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
    propertyTestEnvelopeTimeoutMs(PROPERTY_CLASSIFICATION.SMALL_L1),
  );
});
