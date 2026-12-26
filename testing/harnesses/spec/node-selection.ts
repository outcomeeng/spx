/**
 * The selection a targetless projection makes of one node of any kind, 3.x, 4.0, or a nested product, from a snapshot
 * that holds the product and the nodes the case names, without a methodology declaration that
 * would admit one grammar and refuse the other.
 *
 * @module harnesses/spec/node-selection
 */

import * as fc from "fast-check";

import {
  readSpecTree,
  selectSpecContextDocuments,
  SPEC_TREE_ENTRY_TYPE,
  type SpecContextKindRegistry,
  type SpecContextSelection,
  type SpecTreeContainerKind,
  type SpecTreeSourceEntry,
} from "@/lib/spec-tree";
import {
  createSource,
  sampleSpecTreeTestValue,
  singleSegmentOrder,
  SPEC_TREE_TEST_GENERATOR,
} from "@testing/generators/spec-tree/spec-tree";

/** Selects a node of the last kind in `kinds`, each kind before it being the parent of the one after it. */
export async function selectSnapshotNode(
  kinds: readonly [SpecTreeContainerKind, ...SpecTreeContainerKind[]],
  registry: SpecContextKindRegistry,
): Promise<SpecContextSelection> {
  const count = kinds.length + 1;
  const distinct = { minLength: count, maxLength: count };
  const ids = sampleSpecTreeTestValue(fc.uniqueArray(SPEC_TREE_TEST_GENERATOR.sourceId(), distinct));
  const slugs = sampleSpecTreeTestValue(fc.uniqueArray(SPEC_TREE_TEST_GENERATOR.sourceSlug(), distinct));
  const paths = ids.map((id, index) => `${id}/${slugs[index]}`);
  const entries: readonly SpecTreeSourceEntry[] = [
    { type: SPEC_TREE_ENTRY_TYPE.PRODUCT, id: ids[0], title: ids[0], ref: { id: ids[0], path: paths[0] } },
    ...kinds.map((kind, index): SpecTreeSourceEntry => ({
      type: SPEC_TREE_ENTRY_TYPE.NODE,
      kind,
      id: ids[index + 1],
      orderSegments: singleSegmentOrder(1),
      slug: slugs[index + 1],
      ...(index === 0 ? {} : { parentId: ids[index] }),
      ref: { id: ids[index + 1], path: paths[index + 1] },
    })),
  ];
  const snapshot = await readSpecTree({ source: createSource(entries) });
  const selection = selectSpecContextDocuments(snapshot, [], new Set(paths), registry)
    .find(({ path }) => path === paths.at(-1));
  if (selection === undefined) throw new Error("Expected the projection to select the node");
  return selection;
}
