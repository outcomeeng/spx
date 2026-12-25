/**
 * Generators for a release endpoint that commits a node directory without a specification, and for
 * one that commits a nested product whose specification has another name than the product form.
 *
 * @module generators/release/spec-less-node
 */

import { posix } from "node:path";

import fc from "fast-check";

import type { ReleaseData } from "@/domains/release/release-data";
import {
  KIND_REGISTRY,
  renderSpecTreeRootFrontMatter,
  SPEC_TREE_CONFIG,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_METHODOLOGY_LINE,
} from "@/lib/spec-tree";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { SPEC_TREE_TEST_GENERATOR } from "@testing/generators/spec-tree/spec-tree";

import { releaseEndpointMethodologyDeclaration, type ReleaseEndpointSource } from "./product-context";
import { RELEASE_TEST_GENERATOR } from "./release";

/** Which node of the changed path's context has no specification. */
export const SPEC_LESS_NODE_POSITION = {
  ANCESTOR: "an ancestor of the changed node",
  LOWER_SIBLING: "a sibling with a lower index",
  CHANGED_NODE: "the changed node itself",
} as const;

export type SpecLessNodePosition = (typeof SPEC_LESS_NODE_POSITION)[keyof typeof SPEC_LESS_NODE_POSITION];

export interface SpecLessNodeScenario {
  readonly endpoints: readonly ReleaseEndpointSource[];
  readonly releaseData: ReleaseData;
  /** Every document the context holds: the product specification and, when it has one, that of the changed node. */
  readonly documentPaths: readonly string[];
}

const SPEC_LESS_INDEX = 20;
const CHANGED_INDEX = 30;

function nodeDirectory(parent: string, index: number, slug: string): string {
  return posix.join(parent, `${index}${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}${slug}${KIND_REGISTRY.enabler.suffix}`);
}

export function arbitrarySpecLessNodeScenario(position: SpecLessNodePosition): fc.Arbitrary<SpecLessNodeScenario> {
  return fc
    .record({
      slugs: fc.uniqueArray(arbitraryPathSegment(), { minLength: 3, maxLength: 3 }),
      releaseData: RELEASE_TEST_GENERATOR.releaseData(),
    })
    .map(({ slugs: [product, specLess, changed], releaseData }) => {
      const root = SPEC_TREE_CONFIG.ROOT_DIRECTORY;
      const specLessDirectory = nodeDirectory(root, SPEC_LESS_INDEX, specLess);
      const changedParent = position === SPEC_LESS_NODE_POSITION.ANCESTOR ? specLessDirectory : root;
      const productPath = posix.join(root, `${product}${SPEC_TREE_CONFIG.PRODUCT.SUFFIX}`);
      const notePath = posix.join(specLessDirectory, SPEC_TREE_GRAMMAR.COORDINATION_NOTE.ISSUES);
      const specificationPath = posix.join(
        nodeDirectory(changedParent, CHANGED_INDEX, changed),
        `${changed}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`,
      );
      const changesSpecLess = position === SPEC_LESS_NODE_POSITION.CHANGED_NODE;
      return {
        endpoints: [{
          ref: releaseData.releaseRef,
          files: [
            releaseEndpointMethodologyDeclaration(),
            { path: productPath, content: `# ${product}\n` },
            { path: notePath, content: `# ${specLess}\n` },
            { path: specificationPath, content: `# ${changed}\n` },
          ],
        }],
        releaseData: {
          ...releaseData,
          previousTag: null,
          changedPaths: [changesSpecLess ? notePath : specificationPath],
        },
        documentPaths: changesSpecLess ? [productPath] : [productPath, specificationPath],
      };
    });
}

export interface RenamedProductSpecificationScenario {
  readonly endpoints: readonly ReleaseEndpointSource[];
  readonly releaseData: ReleaseData;
  /** The product form of the specification, which the endpoint does not commit. */
  readonly absentPath: string;
}

/** A 4.0 endpoint whose changed nested product holds `<slug>.spec.md` and no `<slug>.product.md`. */
export function arbitraryRenamedProductSpecificationScenario(): fc.Arbitrary<RenamedProductSpecificationScenario> {
  return fc
    .record({
      slugs: fc.uniqueArray(arbitraryPathSegment(), { minLength: 2, maxLength: 2 }),
      rootId: SPEC_TREE_TEST_GENERATOR.sourceId(),
      releaseData: RELEASE_TEST_GENERATOR.releaseData(),
    })
    .map(({ slugs: [product, nested], rootId, releaseData }) => {
      const { NODE_SUFFIX, SUFFIX } = SPEC_TREE_CONFIG.PRODUCT;
      const { CANONICAL_SUFFIX } = SPEC_TREE_GRAMMAR.SPEC_FILE;
      const root = SPEC_TREE_CONFIG.ROOT_DIRECTORY;
      const directory = posix.join(root, `${CHANGED_INDEX}${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}${nested}${NODE_SUFFIX}`);
      const specificationPath = posix.join(directory, `${nested}${CANONICAL_SUFFIX}`);
      return {
        endpoints: [{
          ref: releaseData.releaseRef,
          files: [
            releaseEndpointMethodologyDeclaration(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO),
            {
              path: posix.join(root, `${product}${SUFFIX}`),
              content: `${renderSpecTreeRootFrontMatter({ id: rootId })}\n# ${product}\n`,
            },
            { path: specificationPath, content: `# ${nested}\n` },
          ],
        }],
        releaseData: { ...releaseData, previousTag: null, changedPaths: [specificationPath] },
        absentPath: posix.join(directory, `${nested}${SUFFIX}`),
      };
    });
}
