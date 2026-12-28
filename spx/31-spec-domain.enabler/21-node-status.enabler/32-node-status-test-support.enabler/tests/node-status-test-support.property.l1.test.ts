import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { detectWorktreeProductRoot } from "@/lib/git/root";
import { listTrackedPaths } from "@/lib/git/tracked-paths";
import {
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
  CLASSIFICATION_MATERIALIZATION_CASE,
  CLASSIFICATION_RECORDING_CASE,
  type GeneratedNodeName,
  NODE_NAME_GENERATORS,
  STATUS_WRITER_MATERIALIZATION_CASE,
  STATUS_WRITER_RESOLVER_CASE,
} from "@testing/generators/node-status/node-name-generators";
import { NODE_STATUS_READABLE_SLUGS, NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { collectObservedCases } from "@testing/harnesses/node-status/case-coverage";
import {
  readVersion1NodeStatus,
  withClassificationTree,
  withStatusWriterTree,
} from "@testing/harnesses/node-status/node-status";
import { assertProperty, PROPERTY_CLASSIFICATION, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import { migratingRecognitionOptions } from "@testing/harnesses/spec-tree/filename-grammar";

function assertReadableSlugFormat(slug: string | undefined): void {
  expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
}

function assertReadableSlug(slug: string | undefined): void {
  expect(NODE_STATUS_READABLE_SLUGS).toContain(slug);
  assertReadableSlugFormat(slug);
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

describe("node-status test support", () => {
  it("materializes generated classification trees with tracked specs, linked evidence, and EXCLUDE membership", async () => {
    expect(
      await collectObservedCases(async (mark) => {
        await assertProperty(
          NODE_STATUS_TEST_GENERATOR.classificationTree(),
          async (fixture) => {
            await withClassificationTree(fixture, async ({ env, target, expectations }) => {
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
                  ].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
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
              if (fixture.nodes.some((node) => node.evidenceReference === undefined)) {
                mark(CLASSIFICATION_MATERIALIZATION_CASE.NODE_WITHOUT_EVIDENCE);
              }

              const excludedNodeIds = fixture.nodes.filter((node) => node.facts.isExcluded).map((node) => node.dirName);
              const excludeFilePath = [SPEC_TREE_CONFIG.ROOT_DIRECTORY, SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME]
                .join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
              if (excludedNodeIds.length > 0) {
                mark(CLASSIFICATION_MATERIALIZATION_CASE.EXCLUDED_NODE);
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
                  ].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
                  ...(node.evidenceReference === undefined
                    ? []
                    : [
                      [SPEC_TREE_CONFIG.ROOT_DIRECTORY, node.dirName, node.evidenceReference].join(
                        SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
                      ),
                    ]),
                ]),
                ...(excludedNodeIds.length > 0 ? [excludeFilePath] : []),
              ];
              expect([...trackedSpecTreePaths].sort(compareAsciiStrings)).toStrictEqual(
                materializedPaths.sort(compareAsciiStrings),
              );
            });
          },
          { level: PROPERTY_LEVEL.L1 },
        );
      }),
    ).toStrictEqual(new Set(Object.values(CLASSIFICATION_MATERIALIZATION_CASE)));
  });

  it("records generated classification-tree outcomes and resolves them through the production resolver", async () => {
    expect(
      await collectObservedCases(async (mark) => {
        await assertProperty(
          NODE_STATUS_TEST_GENERATOR.classificationTree(),
          async (fixture) => {
            await withClassificationTree(
              fixture,
              async ({ env, expectations, recordedOutcomeResolver, recordOutcomeEvidence }) => {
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
                if (runs.some((run) => run.result.recorded.status === TEST_RUN_STATE_STATUS.PASSED)) {
                  mark(CLASSIFICATION_RECORDING_CASE.PASSED_RUN);
                }
                if (runs.some((run) => run.result.recorded.status === TEST_RUN_STATE_STATUS.FAILED)) {
                  mark(CLASSIFICATION_RECORDING_CASE.FAILED_RUN);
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
                  await env.writeNode(recordedPath, `${CLASSIFICATION_TEST}${CLASSIFICATION_TEST}`);
                  await expect(recordedOutcomeResolver()(recordedRun.nodeId, recordedRun.evidencePaths)).resolves
                    .toStrictEqual({});
                }
              },
            );

            if (fixture.nodes.some((node) => node.facts.hasVerificationReferences && !node.facts.isExcluded)) {
              await withClassificationTree(
                fixture,
                async ({ env, expectations, recordedOutcomeResolver, recordOutcomeEvidence }) => {
                  const { resolveOutcome, runs } = await recordOutcomeEvidence();
                  const [recordedRun] = runs;
                  const [recordedPath] = recordedRun?.evidencePaths ?? [];
                  const recordedExpectation = expectations.find((candidate) =>
                    candidate.nodeId === recordedRun?.nodeId
                  );
                  expect(recordedRun).toBeDefined();
                  expect(recordedPath).toBeDefined();
                  expect(recordedExpectation).toBeDefined();
                  if (recordedRun === undefined || recordedPath === undefined || recordedExpectation === undefined) {
                    return;
                  }

                  const expectedOutcomes = Object.fromEntries(
                    recordedRun.evidencePaths.map((path) => [path, recordedExpectation.facts.expectedEvidenceOutcome]),
                  );
                  await expect(recordedOutcomeResolver()(recordedRun.nodeId, recordedRun.evidencePaths)).resolves
                    .toStrictEqual(expectedOutcomes);

                  await env.writeNode(recordedPath, `${CLASSIFICATION_TEST}${CLASSIFICATION_TEST}`);
                  await expect(resolveOutcome(recordedRun.nodeId, recordedRun.evidencePaths)).resolves.toStrictEqual(
                    {},
                  );
                },
              );
            }
          },
          { level: PROPERTY_LEVEL.L1 },
        );
      }),
    ).toStrictEqual(new Set(Object.values(CLASSIFICATION_RECORDING_CASE)));
  });

  it(
    "materializes generated status-writer trees outside any git repository with their committed claims and EXCLUDE membership",
    async () => {
      expect(
        await collectObservedCases(async (mark) => {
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
                    mark(STATUS_WRITER_MATERIALIZATION_CASE.UNLINKED_CLAIM);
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
                    ...(node.unlinkedClaim === undefined
                      ? []
                      : [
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
                if (
                  fixture.nodes.some((node) =>
                    node.references.some((reference) => reference.committedOutcome !== undefined)
                  )
                ) {
                  mark(STATUS_WRITER_MATERIALIZATION_CASE.LINKED_COMMITTED_CLAIM);
                }

                const excludedNodeIds = fixture.nodes.filter((node) => node.isExcluded).map((node) => node.dirName);
                const excludeFilePath = [SPEC_TREE_CONFIG.ROOT_DIRECTORY, SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME]
                  .join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
                if (excludedNodeIds.length > 0) {
                  mark(STATUS_WRITER_MATERIALIZATION_CASE.EXCLUDED_NODE);
                  const excludeFile = await env.readFile(excludeFilePath);
                  expect(
                    excludeFile.split(NODE_STATUS_EXCLUDE_LINE_GRAMMAR.ENTRY_SEPARATOR).filter((line) =>
                      line.length > 0
                    )
                      .sort(compareAsciiStrings),
                  ).toStrictEqual(excludedNodeIds.sort(compareAsciiStrings));
                } else {
                  await expect(env.readFile(excludeFilePath)).rejects.toThrow();
                }
              });
            },
            PROPERTY_CLASSIFICATION.SMALL_L1,
          );
        }),
      ).toStrictEqual(new Set(Object.values(STATUS_WRITER_MATERIALIZATION_CASE)));
    },
  );

  it(
    "answers the status-writer controlled resolver for consulted references and omits covered-but-stale ones",
    async () => {
      expect(
        await collectObservedCases(async (mark) => {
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
                if (
                  fixture.nodes.some((node) =>
                    node.references.some((reference) => reference.resolverOutcome === undefined)
                  )
                ) {
                  mark(STATUS_WRITER_RESOLVER_CASE.STALE_REFERENCE);
                }
                if (
                  fixture.nodes.some((node) =>
                    node.references.some((reference) => reference.resolverOutcome !== undefined)
                  )
                ) {
                  mark(STATUS_WRITER_RESOLVER_CASE.ANSWERED_REFERENCE);
                }
              });
            },
            PROPERTY_CLASSIFICATION.SMALL_L1,
          );
        }),
      ).toStrictEqual(new Set(Object.values(STATUS_WRITER_RESOLVER_CASE)));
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

  it("keeps the readable slug domain free of punctuation and consecutive hyphens and classifies every generator", () => {
    expect(NODE_STATUS_READABLE_SLUGS).not.toHaveLength(0);
    for (const domainSlug of NODE_STATUS_READABLE_SLUGS) {
      assertReadableSlugFormat(domainSlug);
    }
    expect(Object.keys(NODE_NAME_GENERATORS).sort(compareAsciiStrings)).toStrictEqual(
      Object.keys(NODE_STATUS_TEST_GENERATOR).sort(compareAsciiStrings),
    );
    expect(
      Object.entries(NODE_NAME_GENERATORS)
        .flatMap(([key, arbitraries]) => (arbitraries !== undefined && arbitraries.length > 0 ? [key] : []))
        .sort(compareAsciiStrings),
    ).toStrictEqual(
      Object.keys(
        {
          classificationTree: true,
          classificationTreeWithVerificationReferences: true,
          delegationTree: true,
          statusWriterTree: true,
          statusWriterTreeUnderMethodology: true,
          untrackedNodeStatusPath: true,
          pinnedNode: true,
          nestedPinnedNode: true,
          variantParent: true,
          claimComparison: true,
          pinCurrencyCheckout: true,
          productName: true,
        } satisfies Partial<Record<keyof typeof NODE_STATUS_TEST_GENERATOR, true>>,
      ).sort(compareAsciiStrings),
    );
  });

  it.each(
    Object.entries(NODE_NAME_GENERATORS).flatMap(([name, arbitraries]) =>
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
