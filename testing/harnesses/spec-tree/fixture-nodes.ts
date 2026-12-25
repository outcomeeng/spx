/**
 * Where the nodes of the representative fixture stand in a spec tree.
 *
 * @module harnesses/spec-tree/fixture-nodes
 */

import { KIND_REGISTRY } from "@/lib/spec-tree";
import {
  type RepresentativeSpecTreeFixture,
  specTreeFixtureNodeDirectoryName,
} from "@testing/generators/spec-tree/spec-tree";

/** The tree-relative directory of a fixture node at the top of the tree, in the grammar the source owns. */
export function fixtureNodePath(node: RepresentativeSpecTreeFixture["root"]): string {
  return specTreeFixtureNodeDirectoryName(KIND_REGISTRY, node);
}
