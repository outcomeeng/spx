import { join, posix } from "node:path";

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
import {
  assertProperty,
  PROPERTY_CLASSIFICATION,
  PROPERTY_LEVEL,
  PROPERTY_SIZE,
} from "@testing/harnesses/property/property";
import { migratingRecognitionOptions } from "@testing/harnesses/spec-tree/filename-grammar";

describe("node-status test support", () => {
  it("materializes generated classification facts and resolves recorded evidence", async () => {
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
                [
                  SPEC_TREE_CONFIG.ROOT_DIRECTORY,
                  node.dirName,
                  `${node.slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`,
                ]
                  .join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
              );
              expect(specText).toBe(CLASSIFICATION_SPEC);
              expect(node.evidenceReference !== undefined).toBe(node.facts.hasVerificationReferences);
              expect(expectation?.evidencePaths).toStrictEqual(
                node.evidenceReference === undefined
                  ? []
                  : [
                    [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName, node.evidenceReference].join(
                      SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
                    ),
                  ],
              );
              for (const evidencePath of expectation?.evidencePaths ?? []) {
                expect(await env.readFile(evidencePath)).toBe(CLASSIFICATION_TEST);
              }
            }

            const excludedNodeIds = fixture.nodes.filter((node) => node.facts.isExcluded).map((node) => node.dirName);
            const excludeFilePath = [SPEC_TREE_CONFIG.ROOT_DIRECTORY, SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME]
              .join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
            if (excludedNodeIds.length > 0) {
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
                [
                  SPEC_TREE_CONFIG.ROOT_DIRECTORY,
                  node.dirName,
                  `${node.slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`,
                ]
                  .join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
                ...(node.evidenceReference === undefined
                  ? []
                  : [[SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName, node.evidenceReference].join(
                    SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
                  )]),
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
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it(
    "materializes generated status-writer trees outside any git repository with their committed claims and EXCLUDE membership",
    async () => {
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
              const specPath = [
                SPEC_TREE_CONFIG.ROOT_DIRECTORY,
                node.dirName,
                `${node.slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`,
              ].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
              expect(await env.readFile(specPath)).toBe(CLASSIFICATION_SPEC);
              expect(expectation?.evidencePaths).toStrictEqual(
                node.references.map(({ reference }) =>
                  [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName, reference].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR)
                ),
              );
              for (const evidencePath of expectation?.evidencePaths ?? []) {
                expect(await env.readFile(evidencePath)).toBe(CLASSIFICATION_TEST);
              }
              if (node.unlinkedClaim !== undefined) {
                const unlinkedPath = [
                  SPEC_TREE_CONFIG.ROOT_DIRECTORY,
                  node.dirName,
                  node.unlinkedClaim.reference,
                ].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
                await expect(env.readFile(unlinkedPath)).rejects.toThrow();
              }

              const committedClaims = [
                ...node.references.flatMap(({ reference, committedOutcome }) =>
                  committedOutcome === undefined
                    ? []
                    : [
                      [
                        [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName, reference].join(
                          SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
                        ),
                        committedOutcome,
                      ] as const,
                    ]
                ),
                ...(node.unlinkedClaim === undefined ? [] : [
                  [
                    [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName, node.unlinkedClaim.reference].join(
                      SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
                    ),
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

            const excludedNodeIds = fixture.nodes.filter((node) => node.isExcluded).map((node) => node.dirName);
            const excludeFilePath = [SPEC_TREE_CONFIG.ROOT_DIRECTORY, SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME]
              .join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
            if (excludedNodeIds.length > 0) {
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
    },
  );

  it(
    "answers the status-writer controlled resolver for consulted references and omits covered-but-stale ones",
    async () => {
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
                      : [
                        [
                          [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName, reference].join(
                            SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
                          ),
                          resolverOutcome,
                        ] as const,
                      ]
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
          });
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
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
            relativePath: [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName, node.evidenceReference ?? ""].join(
              SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
            ),
          }, migratingRecognitionOptions());
          expect(evidenceEntry?.type).toBe(SPEC_TREE_ENTRY_TYPE.EVIDENCE);
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("generates node slugs from the readable slug domain for tree fixtures", () => {
    expect(NODE_STATUS_READABLE_SLUGS).not.toHaveLength(0);
    for (const domainSlug of NODE_STATUS_READABLE_SLUGS) {
      expect(domainSlug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
    }

    for (
      const generatedNodes of [
        NODE_STATUS_TEST_GENERATOR.classificationTree().map((fixture) =>
          fixture.nodes.map(({ slug, dirName }) => ({ slug, dirName }))
        ),
        NODE_STATUS_TEST_GENERATOR.classificationTreeWithVerificationReferences().map((fixture) =>
          fixture.nodes.map(({ slug, dirName }) => ({ slug, dirName }))
        ),
        NODE_STATUS_TEST_GENERATOR.delegationTree().map((fixture) =>
          fixture.nodes.map(({ slug, dirName }) => ({ slug, dirName }))
        ),
        NODE_STATUS_TEST_GENERATOR.statusWriterTree().map((fixture) =>
          fixture.nodes.map(({ slug, dirName }) => ({ slug, dirName }))
        ),
      ]
    ) {
      assertProperty(
        generatedNodes,
        (nodes) => {
          expect(nodes).not.toHaveLength(0);
          for (const node of nodes) {
            expect(NODE_STATUS_READABLE_SLUGS).toContain(node.slug);
            expect(node.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
            const entry = recognizeSpecTreeFilesystemEntry({
              type: SPEC_TREE_FILESYSTEM_RECORD_TYPE.DIRECTORY,
              relativePath: [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
            }, migratingRecognitionOptions());
            expect(entry?.type).toBe(SPEC_TREE_ENTRY_TYPE.NODE);
            const directorySlug = entry?.type === SPEC_TREE_ENTRY_TYPE.NODE ? entry.slug : undefined;
            expect(directorySlug).toBe(node.slug);
          }
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    }
  });

  it("generates node slugs from the readable slug domain for methodology-versioned status-writer trees", () => {
    for (const shape of Object.values(NODE_STATUS_CLAIM_SHAPE)) {
      assertProperty(
        NODE_STATUS_TEST_GENERATOR.statusWriterTreeUnderMethodology(shape),
        ({ tree }) => {
          expect(tree.nodes).not.toHaveLength(0);
          for (const node of tree.nodes) {
            expect(NODE_STATUS_READABLE_SLUGS).toContain(node.slug);
            expect(node.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
            const entry = recognizeSpecTreeFilesystemEntry({
              type: SPEC_TREE_FILESYSTEM_RECORD_TYPE.DIRECTORY,
              relativePath: [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
            }, migratingRecognitionOptions());
            expect(entry?.type).toBe(SPEC_TREE_ENTRY_TYPE.NODE);
            const directorySlug = entry?.type === SPEC_TREE_ENTRY_TYPE.NODE ? entry.slug : undefined;
            expect(directorySlug).toBe(node.slug);
          }
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    }
  });

  it("generates node slugs from the readable slug domain for pinned, variant, comparison, checkout, and product generators", () => {
    type GeneratedNodeNames = {
      readonly pairedNodes: readonly {
        readonly slug: string | undefined;
        readonly directoryPath: string | undefined;
      }[];
      readonly standaloneSlugs: readonly (string | undefined)[];
    };

    for (
      const generatedNames of [
        NODE_STATUS_TEST_GENERATOR.pinnedNode().map((node): GeneratedNodeNames => ({
          pairedNodes: [{
            slug: node.slug,
            directoryPath: [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
          }],
          standaloneSlugs: [],
        })),
        NODE_STATUS_TEST_GENERATOR.nestedPinnedNode().map((node): GeneratedNodeNames => ({
          pairedNodes: [
            {
              slug: node.slug,
              directoryPath: [
                SPEC_TREE_CONFIG.ROOT_DIRECTORY,
                ...(node.ancestor === undefined ? [] : [node.ancestor.dirName]),
                node.dirName,
              ].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
            },
            {
              slug: node.ancestor?.slug,
              directoryPath: node.ancestor === undefined
                ? undefined
                : [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.ancestor.dirName].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
            },
          ],
          standaloneSlugs: [],
        })),
        ...Object.values(VARIANT_PARTITION).map((partition) =>
          NODE_STATUS_TEST_GENERATOR.variantParent(partition).map((parent): GeneratedNodeNames => ({
            pairedNodes: [
              {
                slug: parent.parentSlug,
                directoryPath: [SPEC_TREE_CONFIG.ROOT_DIRECTORY, parent.parentDirName].join(
                  SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
                ),
              },
              ...parent.variants.map((variant) => ({
                slug: variant.slug,
                directoryPath: [SPEC_TREE_CONFIG.ROOT_DIRECTORY, parent.parentDirName, variant.dirName].join(
                  SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
                ),
              })),
            ],
            standaloneSlugs: [],
          }))
        ),
        NODE_STATUS_TEST_GENERATOR.claimComparison().map((fixture): GeneratedNodeNames => ({
          pairedNodes: [],
          standaloneSlugs: fixture.nodeIds,
        })),
        NODE_STATUS_TEST_GENERATOR.pinCurrencyCheckout().map(({ node }): GeneratedNodeNames => ({
          pairedNodes: [{
            slug: node.slug,
            directoryPath: [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
          }],
          standaloneSlugs: [],
        })),
        NODE_STATUS_TEST_GENERATOR.productName().map((name): GeneratedNodeNames => ({
          pairedNodes: [],
          standaloneSlugs: [name],
        })),
      ]
    ) {
      assertProperty(
        generatedNames,
        ({ pairedNodes, standaloneSlugs }) => {
          expect(pairedNodes.length + standaloneSlugs.length).toBeGreaterThan(0);
          for (const { slug, directoryPath } of pairedNodes) {
            expect(NODE_STATUS_READABLE_SLUGS).toContain(slug);
            expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
            expect(directoryPath).toBeDefined();
            const entry = recognizeSpecTreeFilesystemEntry({
              type: SPEC_TREE_FILESYSTEM_RECORD_TYPE.DIRECTORY,
              relativePath: directoryPath ?? "",
            }, migratingRecognitionOptions());
            expect(entry?.type).toBe(SPEC_TREE_ENTRY_TYPE.NODE);
            const directorySlug = entry?.type === SPEC_TREE_ENTRY_TYPE.NODE ? entry.slug : undefined;
            expect(directorySlug).toBe(slug);
          }
          for (const slug of standaloneSlugs) {
            expect(NODE_STATUS_READABLE_SLUGS).toContain(slug);
            expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
          }
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    }
  });

  it("generates untracked node-status paths whose node directories carry readable slugs", () => {
    assertProperty(
      NODE_STATUS_TEST_GENERATOR.untrackedNodeStatusPath(),
      (statusPath) => {
        const entry = recognizeSpecTreeFilesystemEntry({
          type: SPEC_TREE_FILESYSTEM_RECORD_TYPE.DIRECTORY,
          relativePath: posix.dirname(statusPath),
        }, migratingRecognitionOptions());
        expect(entry?.type).toBe(SPEC_TREE_ENTRY_TYPE.NODE);
        const slug = entry?.type === SPEC_TREE_ENTRY_TYPE.NODE ? entry.slug : undefined;
        expect(NODE_STATUS_READABLE_SLUGS).toContain(slug);
        expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
