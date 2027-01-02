/**
 * Exhaustive classification of node-status generator members by whether they emit node names,
 * together with the coverage case keys observed across property runs.
 *
 * @module testing/generators/node-status/node-name-generators
 */
import { posix } from "node:path";

import type * as fc from "fast-check";

import { NODE_STATUS_CLAIM_SHAPE } from "@/lib/node-status";
import { SPEC_TREE_CONFIG, SPEC_TREE_GRAMMAR } from "@/lib/spec-tree";
import { NODE_STATUS_TEST_GENERATOR, VARIANT_PARTITION } from "@testing/generators/node-status/node-status";

/** One node slug and/or node directory path produced by a node-status generator. */
export type GeneratedNodeName = {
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

/**
 * Every member of `NODE_STATUS_TEST_GENERATOR` sorted into its node-name arbitraries or `undefined`
 * when the generator produces no node slugs or node directory names.
 */
export const NODE_NAME_GENERATORS: Readonly<Record<keyof typeof NODE_STATUS_TEST_GENERATOR, GeneratorNodeNamesEntry>> =
  {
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
      NODE_STATUS_TEST_GENERATOR.productName().map((name) => [
        { slug: name, expectsSlug: true, expectsDirectory: false },
      ]),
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

/** Distinct materialization cases observed across a classification-tree property run. */
export const CLASSIFICATION_MATERIALIZATION_CASE = {
  EXCLUDED_NODE: "excluded-node",
  NODE_WITHOUT_EVIDENCE: "node-without-evidence",
} as const;

/** Distinct recording cases observed across a classification-tree property run. */
export const CLASSIFICATION_RECORDING_CASE = {
  PASSED_RUN: "passed-run",
  FAILED_RUN: "failed-run",
} as const;

/** Distinct materialization cases observed across a status-writer-tree property run. */
export const STATUS_WRITER_MATERIALIZATION_CASE = {
  EXCLUDED_NODE: "excluded-node",
  LINKED_COMMITTED_CLAIM: "linked-committed-claim",
  UNLINKED_CLAIM: "unlinked-claim",
} as const;

/** Distinct resolver cases observed across a status-writer-tree property run. */
export const STATUS_WRITER_RESOLVER_CASE = {
  STALE_REFERENCE: "stale-reference",
  ANSWERED_REFERENCE: "answered-reference",
} as const;
