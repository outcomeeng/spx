import { join, posix } from "node:path";

import type * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { detectWorktreeProductRoot } from "@/lib/git/root";
import { listTrackedPaths } from "@/lib/git/tracked-paths";
import {
  NODE_STATUS_CLAIM_SHAPE,
  NODE_STATUS_EVIDENCE_OUTCOME,
  NODE_STATUS_EXCLUDE_LINE_GRAMMAR,
  NODE_STATUS_FIELD,
  NODE_STATUS_VERIFICATION_MECHANISM,
} from "@/lib/node-status";
import {
  recognizeSpecTreeFilesystemEntry,
  SPEC_TREE_CONFIG,
  SPEC_TREE_ENTRY_TYPE,
  SPEC_TREE_FILESYSTEM_RECORD_TYPE,
  SPEC_TREE_GRAMMAR,
} from "@/lib/spec-tree";
import { compareAsciiStrings } from "@/lib/state-store";
import { TEST_RUN_STATE_STATUS } from "@/test/run-state";
import { CLASSIFICATION_SPEC, CLASSIFICATION_TEST } from "@testing/fixtures/node-status/payloads";
import {
  NODE_STATUS_READABLE_SLUGS,
  NODE_STATUS_TEST_GENERATOR,
  VARIANT_PARTITION,
} from "@testing/generators/node-status/node-status";
import {
  readVersion1NodeStatus,
  withClassificationTree,
  withStatusWriterTree,
} from "@testing/harnesses/node-status/node-status";
import { assertProperty, PROPERTY_CLASSIFICATION, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import { migratingRecognitionOptions } from "@testing/harnesses/spec-tree/filename-grammar";

const readableSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

type GeneratedNodeName = {
  readonly slug?: string | undefined;
  readonly directoryPath?: string | undefined;
  readonly expectsSlug: boolean;
  readonly expectsDirectory: boolean;
};

type GeneratorNodeNamesEntry = readonly fc.Arbitrary<readonly GeneratedNodeName[]>[] | undefined;

function nodeDirectoryPath(...segments: readonly string[]): string {
  return [SPEC_TREE_CONFIG.ROOT_DIRECTORY, ...segments].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
}

function pairedNodeNames(
  nodes: readonly { readonly slug: string; readonly dirName: string }[],
): readonly GeneratedNodeName[] {
  return nodes.map(({ slug, dirName }) => ({
    slug,
    directoryPath: nodeDirectoryPath(dirName),
    expectsSlug: true,
    expectsDirectory: true,
  }));
}

function assertReadableSlug(slug: string | undefined): void {
  expect(NODE_STATUS_READABLE_SLUGS).toContain(slug);
  expect(slug).toMatch(readableSlugPattern);
}

function assertReadableNodeName(name: GeneratedNodeName): void {
  expect(name.expectsSlug || name.expectsDirectory).toBe(true);
  if (name.expectsSlug) {
    assertReadableSlug(name.slug);
  }
  if (name.expectsDirectory) {
    expect(name.directoryPath).toBeDefined();
    const entry = recognizeSpecTreeFilesystemEntry({
      type: SPEC_TREE_FILESYSTEM_RECORD_TYPE.DIRECTORY,
      relativePath: name.directoryPath ?? "",
    }, migratingRecognitionOptions());
    expect(entry?.type).toBe(SPEC_TREE_ENTRY_TYPE.NODE);
    const directorySlug = entry?.type === SPEC_TREE_ENTRY_TYPE.NODE ? entry.slug : undefined;
    assertReadableSlug(directorySlug);
    if (name.expectsSlug) {
      expect(directorySlug).toBe(name.slug);
    }
  }
}

const nodeNameGenerators: Readonly<Record<keyof typeof NODE_STATUS_TEST_GENERATOR, GeneratorNodeNamesEntry>> = {
  classificationTree: [
    NODE_STATUS_TEST_GENERATOR.classificationTree().map((fixture) => pairedNodeNames(fixture.nodes)),
  ],
  classificationTreeWithVerificationReferences: [
    NODE_STATUS_TEST_GENERATOR.classificationTreeWithVerificationReferences().map((fixture) =>
      pairedNodeNames(fixture.nodes)
    ),
  ],
  delegationTree: [
    NODE_STATUS_TEST_GENERATOR.delegationTree().map((fixture) => pairedNodeNames(fixture.nodes)),
  ],
  statusWriterTree: [
    NODE_STATUS_TEST_GENERATOR.statusWriterTree().map((fixture) => pairedNodeNames(fixture.nodes)),
  ],
  statusWriterTreeUnderMethodology: Object.values(NODE_STATUS_CLAIM_SHAPE).map((shape) =>
    NODE_STATUS_TEST_GENERATOR.statusWriterTreeUnderMethodology(shape).map(({ tree }) => pairedNodeNames(tree.nodes))
  ),
  untrackedNodeStatusPath: [
    NODE_STATUS_TEST_GENERATOR.untrackedNodeStatusPath().map((statusPath) => [
      { directoryPath: posix.dirname(statusPath), expectsSlug: false, expectsDirectory: true },
    ]),
  ],
  pinnedNode: [
    NODE_STATUS_TEST_GENERATOR.pinnedNode().map((node) => pairedNodeNames([node])),
  ],
  nestedPinnedNode: [
    NODE_STATUS_TEST_GENERATOR.nestedPinnedNode().map((node) => [
      {
        slug: node.slug,
        directoryPath: nodeDirectoryPath(
          ...(node.ancestor === undefined ? [] : [node.ancestor.dirName]),
          node.dirName,
        ),
        expectsSlug: true,
        expectsDirectory: true,
      },
      {
        slug: node.ancestor?.slug,
        directoryPath: node.ancestor === undefined ? undefined : nodeDirectoryPath(node.ancestor.dirName),
        expectsSlug: true,
        expectsDirectory: true,
      },
    ]),
  ],
  variantParent: Object.values(VARIANT_PARTITION).map((partition) =>
    NODE_STATUS_TEST_GENERATOR.variantParent(partition).map((parent) => [
      {
        slug: parent.parentSlug,
        directoryPath: nodeDirectoryPath(parent.parentDirName),
        expectsSlug: true,
        expectsDirectory: true,
      },
      ...parent.variants.map((variant) => ({
        slug: variant.slug,
        directoryPath: nodeDirectoryPath(parent.parentDirName, variant.dirName),
        expectsSlug: true,
        expectsDirectory: true,
      })),
    ])
  ),
  claimComparison: [
    NODE_STATUS_TEST_GENERATOR.claimComparison().map((fixture) =>
      fixture.nodeIds.map((nodeId) => ({ slug: nodeId, expectsSlug: true, expectsDirectory: false }))
    ),
  ],
  pinCurrencyCheckout: [
    NODE_STATUS_TEST_GENERATOR.pinCurrencyCheckout().map(({ node }) => pairedNodeNames([node])),
  ],
  productName: [
    NODE_STATUS_TEST_GENERATOR.productName().map((
      name,
    ) => [{ slug: name, expectsSlug: true, expectsDirectory: false }]),
  ],
  statusReference: undefined,
  evidenceOutcome: undefined,
  contradictingEvidenceOutcome: undefined,
  stagedTrackedFiles: undefined,
  nonSuccessGitExit: undefined,
  gitRunnerFailure: undefined,
  trackedFile: undefined,
  trackedFileSet: undefined,
  trackedPathProbe: undefined,
  methodologyVersion: undefined,
  methodologyVersionWithShape: undefined,
  recordedRunSets: undefined,
  trackedPathInclusionCase: undefined,
  commitId: undefined,
  committedClaimDrift: undefined,
  recordedVerdict: undefined,
};

describe("node-status test support", () => {
  it("materializes generated classification facts and resolves recorded evidence", async () => {
    let sawPassedRun = false;
    let sawFailedRun = false;
    let sawExcludedNode = false;
    let sawNodeWithoutEvidence = false;

    await assertProperty(
      NODE_STATUS_TEST_GENERATOR.classificationTree(),
      async (fixture) => {
        await withClassificationTree(
          fixture,
          async ({ env, target, expectations, recordedOutcomeResolver, recordOutcomeEvidence }) => {
            expect(expectations.map((expectation) => expectation.nodeId)).toStrictEqual(
              fixture.nodes.map((node) => node.dirName),
            );

            for (const node of fixture.nodes) {
              const expectation = expectations.find((candidate) => candidate.nodeId === node.dirName);
              expect(expectation?.facts).toStrictEqual(node.facts);
              const specText = await env.readFile(
                nodeDirectoryPath(node.dirName, `${node.slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`),
              );
              expect(specText).toBe(CLASSIFICATION_SPEC);
              expect(node.evidenceReference !== undefined).toBe(node.facts.hasVerificationReferences);
              expect(expectation?.evidencePaths).toStrictEqual(
                node.evidenceReference === undefined ? [] : [nodeDirectoryPath(node.dirName, node.evidenceReference)],
              );
              for (const evidencePath of expectation?.evidencePaths ?? []) {
                expect(await env.readFile(evidencePath)).toBe(CLASSIFICATION_TEST);
              }
            }
            sawNodeWithoutEvidence = sawNodeWithoutEvidence
              || fixture.nodes.some((node) => node.evidenceReference === undefined);

            const excludedNodeIds = fixture.nodes.filter((node) => node.facts.isExcluded).map((node) => node.dirName);
            const excludeFilePath = nodeDirectoryPath(SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME);
            if (excludedNodeIds.length > 0) {
              sawExcludedNode = true;
              const excludeFile = await env.readFile(excludeFilePath);
              expect(
                excludeFile.split(NODE_STATUS_EXCLUDE_LINE_GRAMMAR.ENTRY_SEPARATOR).filter((line) => line.length > 0)
                  .sort(compareAsciiStrings),
              ).toStrictEqual(excludedNodeIds.sort(compareAsciiStrings));
            } else {
              await expect(env.readFile(excludeFilePath)).rejects.toThrow();
            }

            const trackedSpecTreePaths = [...await listTrackedPaths(env.productDir, target.gitDependencies) ?? []]
              .filter((path) =>
                path.startsWith(`${SPEC_TREE_CONFIG.ROOT_DIRECTORY}${SPEC_TREE_GRAMMAR.PATH_SEPARATOR}`)
              );
            const materializedPaths = [
              ...fixture.nodes.flatMap((node) => [
                nodeDirectoryPath(node.dirName, `${node.slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`),
                ...(node.evidenceReference === undefined
                  ? []
                  : [nodeDirectoryPath(node.dirName, node.evidenceReference)]),
              ]),
              ...(excludedNodeIds.length > 0 ? [excludeFilePath] : []),
            ];
            expect([...trackedSpecTreePaths].sort(compareAsciiStrings)).toStrictEqual(
              materializedPaths.sort(compareAsciiStrings),
            );

            const resolverBeforeRecording = recordedOutcomeResolver();
            for (const expectation of expectations) {
              await expect(resolverBeforeRecording(expectation.nodeId, expectation.evidencePaths)).resolves
                .toStrictEqual(
                  Object.fromEntries(
                    expectation.evidencePaths.map((path) => [path, NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN]),
                  ),
                );
            }

            const { resolveOutcome, runs } = await recordOutcomeEvidence();
            expect(runs.map((run) => run.nodeId).sort(compareAsciiStrings)).toStrictEqual(
              fixture.nodes
                .filter((node) => node.facts.hasVerificationReferences && !node.facts.isExcluded)
                .map((node) => node.dirName)
                .sort(compareAsciiStrings),
            );
            for (const run of runs) {
              const node = fixture.nodes.find((candidate) => candidate.dirName === run.nodeId);
              expect(run.result.dispatch.reports.flatMap((report) => report.testPaths)).toStrictEqual(
                run.evidencePaths,
              );
              expect(run.runnerCalls).not.toHaveLength(0);
              expect(run.result.recorded.status).toBe(
                node?.facts.expectedEvidenceOutcome === NODE_STATUS_EVIDENCE_OUTCOME.PASSED
                  ? TEST_RUN_STATE_STATUS.PASSED
                  : TEST_RUN_STATE_STATUS.FAILED,
              );
            }
            sawPassedRun = sawPassedRun
              || runs.some((run) => run.result.recorded.status === TEST_RUN_STATE_STATUS.PASSED);
            sawFailedRun = sawFailedRun
              || runs.some((run) => run.result.recorded.status === TEST_RUN_STATE_STATUS.FAILED);

            const resolverAfterRecording = recordedOutcomeResolver();
            for (const expectation of expectations) {
              const expectedOutcomes = Object.fromEntries(
                expectation.evidencePaths.map((path) => [path, expectation.facts.expectedEvidenceOutcome]),
              );
              await expect(resolveOutcome(expectation.nodeId, expectation.evidencePaths)).resolves.toStrictEqual(
                expectedOutcomes,
              );
              await expect(resolverAfterRecording(expectation.nodeId, expectation.evidencePaths)).resolves
                .toStrictEqual(expectedOutcomes);
            }

            const [recordedRun] = runs;
            const [recordedPath] = recordedRun?.evidencePaths ?? [];
            if (recordedRun !== undefined && recordedPath !== undefined) {
              const editedTestPayload = `${CLASSIFICATION_TEST}${CLASSIFICATION_TEST}`;
              await env.writeNode(recordedPath, editedTestPayload);
              await expect(recordedOutcomeResolver()(recordedRun.nodeId, recordedRun.evidencePaths)).resolves
                .toStrictEqual({});

              const { resolveOutcome: resolveAfterEdit } = await recordOutcomeEvidence();
              await env.writeNode(recordedPath, `${editedTestPayload}${CLASSIFICATION_TEST}`);
              await expect(resolveAfterEdit(recordedRun.nodeId, recordedRun.evidencePaths)).resolves.toStrictEqual({});
            }
          },
        );
      },
      { level: PROPERTY_LEVEL.L1 },
    );

    expect(sawPassedRun).toBe(true);
    expect(sawFailedRun).toBe(true);
    expect(sawExcludedNode).toBe(true);
    expect(sawNodeWithoutEvidence).toBe(true);
  });

  it(
    "materializes generated status-writer trees outside any git repository with their committed claims and EXCLUDE membership",
    async () => {
      let sawExcludedNode = false;
      let sawLinkedCommittedClaim = false;
      let sawUnlinkedClaim = false;

      await assertProperty(
        NODE_STATUS_TEST_GENERATOR.statusWriterTree(),
        async (fixture) => {
          await withStatusWriterTree(fixture, async ({ env, target, expectations }) => {
            const worktreeRoot = await detectWorktreeProductRoot(env.productDir, target.gitDependencies);
            expect(worktreeRoot.isGitRepo).toBe(false);
            expect(expectations.map((expectation) => expectation.nodeId)).toStrictEqual(
              fixture.nodes.map((node) => node.dirName),
            );

            for (const node of fixture.nodes) {
              const expectation = expectations.find((candidate) => candidate.nodeId === node.dirName);
              const specPath = nodeDirectoryPath(
                node.dirName,
                `${node.slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`,
              );
              expect(await env.readFile(specPath)).toBe(CLASSIFICATION_SPEC);
              expect(expectation?.evidencePaths).toStrictEqual(
                node.references.map(({ reference }) => nodeDirectoryPath(node.dirName, reference)),
              );
              for (const evidencePath of expectation?.evidencePaths ?? []) {
                expect(await env.readFile(evidencePath)).toBe(CLASSIFICATION_TEST);
              }
              if (node.unlinkedClaim !== undefined) {
                sawUnlinkedClaim = true;
                const unlinkedPath = nodeDirectoryPath(node.dirName, node.unlinkedClaim.reference);
                await expect(env.readFile(unlinkedPath)).rejects.toThrow();
              }

              const committedClaims = [
                ...node.references.flatMap(({ reference, committedOutcome }) =>
                  committedOutcome === undefined
                    ? []
                    : [[nodeDirectoryPath(node.dirName, reference), committedOutcome] as const]
                ),
                ...(node.unlinkedClaim === undefined
                  ? []
                  : [
                    [
                      nodeDirectoryPath(node.dirName, node.unlinkedClaim.reference),
                      node.unlinkedClaim.outcome,
                    ] as const,
                  ]),
              ];
              const committedRecord = readVersion1NodeStatus(
                join(env.productDir, SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName),
                env.files,
              )?.[NODE_STATUS_FIELD.VERIFICATION][NODE_STATUS_VERIFICATION_MECHANISM.TEST];
              expect(
                committedRecord === undefined ? undefined : Object.fromEntries(
                  Object.entries(committedRecord).filter(([key]) => key !== NODE_STATUS_FIELD.OVERALL),
                ),
              ).toStrictEqual(committedClaims.length === 0 ? undefined : Object.fromEntries(committedClaims));
            }
            sawLinkedCommittedClaim = sawLinkedCommittedClaim
              || fixture.nodes.some((node) =>
                node.references.some((reference) => reference.committedOutcome !== undefined)
              );

            const excludedNodeIds = fixture.nodes.filter((node) => node.isExcluded).map((node) => node.dirName);
            const excludeFilePath = nodeDirectoryPath(SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME);
            if (excludedNodeIds.length > 0) {
              sawExcludedNode = true;
              const excludeFile = await env.readFile(excludeFilePath);
              expect(
                excludeFile.split(NODE_STATUS_EXCLUDE_LINE_GRAMMAR.ENTRY_SEPARATOR).filter((line) => line.length > 0)
                  .sort(compareAsciiStrings),
              ).toStrictEqual(excludedNodeIds.sort(compareAsciiStrings));
            } else {
              await expect(env.readFile(excludeFilePath)).rejects.toThrow();
            }
          });
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );

      expect(sawExcludedNode).toBe(true);
      expect(sawLinkedCommittedClaim).toBe(true);
      expect(sawUnlinkedClaim).toBe(true);
    },
  );

  it(
    "answers the status-writer controlled resolver for consulted references and omits covered-but-stale ones",
    async () => {
      let sawStaleReference = false;
      let sawAnsweredReference = false;

      await assertProperty(
        NODE_STATUS_TEST_GENERATOR.statusWriterTree(),
        async (fixture) => {
          await withStatusWriterTree(fixture, async ({ expectations, resolveOutcome }) => {
            for (const node of fixture.nodes) {
              const expectation = expectations.find((candidate) => candidate.nodeId === node.dirName);
              await expect(resolveOutcome(node.dirName, expectation?.evidencePaths ?? [])).resolves.toStrictEqual(
                Object.fromEntries(
                  node.references.flatMap(({ reference, resolverOutcome }) =>
                    resolverOutcome === undefined
                      ? []
                      : [[nodeDirectoryPath(node.dirName, reference), resolverOutcome] as const]
                  ),
                ),
              );
              await expect(resolveOutcome(node.dirName, [])).resolves.toStrictEqual({});
              const [firstReference] = node.references;
              const [firstEvidencePath] = expectation?.evidencePaths ?? [];
              if (firstReference !== undefined && firstEvidencePath !== undefined) {
                await expect(resolveOutcome(node.dirName, [firstEvidencePath])).resolves.toStrictEqual(
                  firstReference.resolverOutcome === undefined
                    ? {}
                    : { [firstEvidencePath]: firstReference.resolverOutcome },
                );
              }
            }
            sawStaleReference = sawStaleReference
              || fixture.nodes.some((node) =>
                node.references.some((reference) => reference.resolverOutcome === undefined)
              );
            sawAnsweredReference = sawAnsweredReference
              || fixture.nodes.some((node) =>
                node.references.some((reference) => reference.resolverOutcome !== undefined)
              );
          });
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );

      expect(sawStaleReference).toBe(true);
      expect(sawAnsweredReference).toBe(true);
    },
  );

  it("generates delegation trees that span every consultation class", () => {
    assertProperty(
      NODE_STATUS_TEST_GENERATOR.delegationTree(),
      (fixture) => {
        expect(new Set(fixture.nodes.map((node) => node.dirName)).size).toBe(fixture.nodes.length);
        const testOutcomeStage = fixture.nodes.filter(
          (node) =>
            node.facts.hasVerificationReferences && node.evidenceReference !== undefined && !node.facts.isExcluded,
        );
        const declared = fixture.nodes.filter(
          (node) => !node.facts.hasVerificationReferences && node.evidenceReference === undefined,
        );
        const specified = fixture.nodes.filter(
          (node) =>
            node.facts.hasVerificationReferences && node.evidenceReference !== undefined && node.facts.isExcluded,
        );
        expect(testOutcomeStage).toHaveLength(1);
        expect(declared).toHaveLength(1);
        expect(specified).toHaveLength(1);
        expect(fixture.nodes).toHaveLength(testOutcomeStage.length + declared.length + specified.length);
        expect(specified[0]?.facts.expectedEvidenceOutcome).toBe(NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN);
        expect(testOutcomeStage[0]?.facts.expectedEvidenceOutcome).not.toBe(NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN);

        for (const node of [...testOutcomeStage, ...specified]) {
          const evidenceEntry = recognizeSpecTreeFilesystemEntry({
            type: SPEC_TREE_FILESYSTEM_RECORD_TYPE.FILE,
            parentId: node.dirName,
            relativePath: nodeDirectoryPath(node.dirName, node.evidenceReference ?? ""),
          }, migratingRecognitionOptions());
          expect(evidenceEntry?.type).toBe(SPEC_TREE_ENTRY_TYPE.EVIDENCE);
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("keeps the readable slug domain free of punctuation and consecutive hyphens and classifies every generator", () => {
    expect(NODE_STATUS_READABLE_SLUGS).not.toHaveLength(0);
    for (const domainSlug of NODE_STATUS_READABLE_SLUGS) {
      expect(domainSlug).toMatch(readableSlugPattern);
    }
    expect(Object.keys(nodeNameGenerators).sort(compareAsciiStrings)).toStrictEqual(
      Object.keys(NODE_STATUS_TEST_GENERATOR).sort(compareAsciiStrings),
    );
  });

  it.each(
    Object.entries(nodeNameGenerators).flatMap(([name, arbitraries]) =>
      arbitraries === undefined ? [] : [[name, arbitraries] as const]
    ),
  )("generates node slugs from the readable slug domain: %s", (_name, arbitraries) => {
    for (const arbitrary of arbitraries) {
      assertProperty(
        arbitrary,
        (names) => {
          expect(names).not.toHaveLength(0);
          for (const name of names) {
            assertReadableNodeName(name);
          }
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    }
  });
});
