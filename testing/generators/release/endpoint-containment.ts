/**
 * Generators for a release endpoint that nests one node under another, for each grammar an endpoint
 * declares.
 *
 * Whether a nesting fails the release is written with each case, from the kinds the methodology
 * lets each kind hold, never from the kind registry the assembly enforces.
 *
 * @module generators/release/endpoint-containment
 */

import { posix } from "node:path";

import fc from "fast-check";

import type { ReleaseData } from "@/domains/release/release-data";
import {
  type Kind,
  KIND_REGISTRY,
  renderSpecTreeRootFrontMatter,
  SPEC_TREE_CONFIG,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_KIND_CATEGORY,
  SPEC_TREE_METHODOLOGY_LINE,
} from "@/lib/spec-tree";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { SPEC_TREE_TEST_GENERATOR } from "@testing/generators/spec-tree/spec-tree";

import { releaseEndpointMethodologyDeclaration, type ReleaseEndpointSource } from "./product-context";
import { RELEASE_TEST_GENERATOR } from "./release";

const { THREE_TWO, FOUR_ZERO } = SPEC_TREE_METHODOLOGY_LINE;

/** One endpoint declaration with one nesting, and whether the nesting fails the release. */
export interface EndpointContainmentCase {
  readonly label: string;
  readonly version: string;
  readonly migratingFrom?: string;
  readonly parentKind: Kind;
  readonly childKind: Kind;
  readonly fails: boolean;
}

/** Nestings each grammar admits or forbids, at endpoints that declare one grammar or migrate. */
export const ENDPOINT_CONTAINMENT_CASES: readonly EndpointContainmentCase[] = [
  {
    label: "3.2 forbids an outcome under an enabler",
    version: THREE_TWO,
    parentKind: "enabler",
    childKind: "outcome",
    fails: true,
  },
  {
    label: "3.2 admits an enabler under an outcome",
    version: THREE_TWO,
    parentKind: "outcome",
    childKind: "enabler",
    fails: false,
  },
  {
    label: "only 4.0 forbids a domain under a capability, at a 3.2 endpoint",
    version: THREE_TWO,
    parentKind: "capability",
    childKind: "domain",
    fails: false,
  },
  {
    label: "4.0 forbids a domain under a capability",
    version: FOUR_ZERO,
    parentKind: "capability",
    childKind: "domain",
    fails: true,
  },
  {
    label: "4.0 admits a capability under a domain",
    version: FOUR_ZERO,
    parentKind: "domain",
    childKind: "capability",
    fails: false,
  },
  {
    label: "only 3.2 forbids an outcome under an enabler, at a 4.0 endpoint",
    version: FOUR_ZERO,
    parentKind: "enabler",
    childKind: "outcome",
    fails: false,
  },
  {
    label: "3.2 forbids an outcome under an enabler, at an endpoint that migrates from it",
    version: FOUR_ZERO,
    migratingFrom: THREE_TWO,
    parentKind: "enabler",
    childKind: "outcome",
    fails: true,
  },
  {
    label: "4.0 forbids a domain under a capability, at an endpoint that migrates to it",
    version: FOUR_ZERO,
    migratingFrom: THREE_TWO,
    parentKind: "capability",
    childKind: "domain",
    fails: true,
  },
  {
    label: "no one grammar holds both an enabler and a capability",
    version: FOUR_ZERO,
    migratingFrom: THREE_TWO,
    parentKind: "enabler",
    childKind: "capability",
    fails: false,
  },
];

/** An endpoint whose tree nests the case's child under the case's parent, beside the two directory names. */
export interface EndpointContainmentScenario {
  readonly endpoints: readonly ReleaseEndpointSource[];
  readonly releaseData: ReleaseData;
  readonly parentDirectory: string;
  readonly childDirectory: string;
}

const PARENT_INDEX = 20;
const CHILD_INDEX = 30;

function directoryName(index: number, slug: string, kind: Kind): string {
  return `${index}${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}${slug}${KIND_REGISTRY[kind].suffix}`;
}

/** The specification a node directory of the kind holds: `<slug>.spec.md` for a 4.0 kind, `<slug>.md` for a 3.x kind. */
function specificationName(slug: string, kind: Kind): string {
  const { CANONICAL_SUFFIX, PRIOR_SUFFIX } = SPEC_TREE_GRAMMAR.SPEC_FILE;
  return `${slug}${KIND_REGISTRY[kind].category === SPEC_TREE_KIND_CATEGORY.OUTPUT ? CANONICAL_SUFFIX : PRIOR_SUFFIX}`;
}

export function arbitraryEndpointContainmentScenario(
  containmentCase: EndpointContainmentCase,
): fc.Arbitrary<EndpointContainmentScenario> {
  const { version, migratingFrom, parentKind, childKind } = containmentCase;
  return fc
    .record({
      slugs: fc.uniqueArray(arbitraryPathSegment(), { minLength: 3, maxLength: 3 }),
      rootId: SPEC_TREE_TEST_GENERATOR.sourceId(),
      releaseData: RELEASE_TEST_GENERATOR.releaseData(),
    })
    .map(({ slugs: [product, parent, child], rootId, releaseData }) => {
      const parentDirectory = directoryName(PARENT_INDEX, parent, parentKind);
      const childDirectory = directoryName(CHILD_INDEX, child, childKind);
      const root = SPEC_TREE_CONFIG.ROOT_DIRECTORY;
      const parentPath = posix.join(root, parentDirectory, specificationName(parent, parentKind));
      const childPath = posix.join(root, parentDirectory, childDirectory, specificationName(child, childKind));
      const productFile = version === FOUR_ZERO
        ? {
          path: posix.join(root, `${product}${SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX}`),
          content: `${renderSpecTreeRootFrontMatter({ id: rootId })}\n# ${product}\n`,
        }
        : { path: posix.join(root, `${product}${SPEC_TREE_CONFIG.PRODUCT.SUFFIX}`), content: `# ${product}\n` };
      return {
        endpoints: [{
          ref: releaseData.releaseRef,
          files: [
            releaseEndpointMethodologyDeclaration(version, migratingFrom),
            productFile,
            { path: parentPath, content: `# ${parent}\n` },
            { path: childPath, content: `# ${child}\n` },
          ],
        }],
        releaseData: { ...releaseData, previousTag: null, changedPaths: [childPath] },
        parentDirectory,
        childDirectory,
      };
    });
}
