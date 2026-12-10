/**
 * Harness for reading a product tree whose node directories nest kinds the assembly may or may not
 * admit, under a methodology declaration.
 *
 * It writes a generated directory layout into an in-memory product directory, writes the product configuration that carries the declaration, and hands the
 * test a handle that reads the tree through the filesystem source. The harness returns the read
 * and judges nothing; the linked test states whether the read assembles or fails.
 *
 * @module harnesses/spec-tree/kind-containment
 */

import { METHODOLOGY_SECTION } from "@/config/methodology";
import {
  readSpecTree,
  renderSpecTreeRootFrontMatter,
  SPEC_TREE_CONFIG,
  SPEC_TREE_GRAMMAR,
  type SpecTreeSnapshot,
} from "@/lib/spec-tree";
import type { GrammarSelectionDeclaration } from "@testing/harnesses/spec-tree/grammar-selection";
import { withInMemoryTestEnv } from "@testing/harnesses/spec-tree/in-memory-spec-tree";
import { writeOrderedDirectory } from "@testing/harnesses/spec-tree/spec-tree-env";

export type KindContainmentEnv = {
  /** Reads the tree through the filesystem source created for the product directory. */
  read(): Promise<SpecTreeSnapshot>;
};

/** The file name of the root spec the layout materializes, which a failure names as the root's path. */
export const KIND_CONTAINMENT_ROOT_SPEC_FILE = `gradient${SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX}`;
const LAYOUT_ROOT_SPEC = [SPEC_TREE_CONFIG.ROOT_DIRECTORY, KIND_CONTAINMENT_ROOT_SPEC_FILE]
  .join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR);
const LAYOUT_ROOT_SPEC_CONTENTS = `${renderSpecTreeRootFrontMatter()}\n# Gradient\n`;

/** Materializes the given node directories, each a path below the spec-tree root directory, beside a root spec. */
export async function withKindContainmentLayoutEnv<T>(
  declaration: GrammarSelectionDeclaration,
  directoryPaths: readonly string[],
  callback: (env: KindContainmentEnv) => Promise<T>,
): Promise<T> {
  return withInMemoryTestEnv({ [METHODOLOGY_SECTION]: declaration }, async (env) => {
    await env.writeRaw(LAYOUT_ROOT_SPEC, LAYOUT_ROOT_SPEC_CONTENTS);
    for (const directoryPath of directoryPaths) {
      await writeOrderedDirectory(env, directoryPath);
    }
    return callback({ read: () => readSpecTree({ source: env.treeSource() }) });
  });
}
