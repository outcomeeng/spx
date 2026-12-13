/**
 * Harness for reading a product tree whose grammar its methodology declaration selects.
 *
 * Writes an inert fixture tree and the product configuration that carries the declaration into an
 * in-memory product directory, and hands the test a handle that reads the tree through the
 * filesystem source over that directory. The harness returns observations and judges nothing; the linked test states the
 * expected classification of the fixture's names.
 *
 * @module harnesses/spec-tree/grammar-selection
 */

import { join } from "node:path";

import { METHODOLOGY_CONFIG_FIELDS, METHODOLOGY_SECTION } from "@/config/methodology";
import {
  readSpecTree,
  renderSpecTreeRootFrontMatter,
  SPEC_TREE_CONFIG,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_METHODOLOGY_LINE,
  type SpecTreeMethodologyLine,
  type SpecTreeSnapshot,
} from "@/lib/spec-tree";
import { GRAMMAR_SELECTION_TREE, type GrammarSelectionTree } from "@testing/fixtures/spec-tree/grammar-selection";
import type { RepresentativeSpecTreeFixture } from "@testing/generators/spec-tree/spec-tree";
import { withInMemorySpecTreeEnv, withInMemoryTestEnv } from "@testing/harnesses/spec-tree/in-memory-spec-tree";

export const GRAMMAR_SELECTION_FIXTURE = GRAMMAR_SELECTION_TREE;

export type GrammarSelectionFixture = GrammarSelectionTree;

export const GRAMMAR_SELECTION_DECLARATION_FIELD = {
  VERSION: METHODOLOGY_CONFIG_FIELDS.VERSION,
  MIGRATING_FROM: METHODOLOGY_CONFIG_FIELDS.MIGRATING_FROM,
} as const;

export type GrammarSelectionDeclaration = {
  readonly [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: string;
  readonly [GRAMMAR_SELECTION_DECLARATION_FIELD.MIGRATING_FROM]?: string;
};

export type GrammarSelectionEnv = {
  /** Reads the tree through the filesystem source created for the product directory. */
  read(): Promise<SpecTreeSnapshot>;
  /** The product-relative paths of the files directly under the tree root directory. */
  rootFilePaths(): Promise<readonly string[]>;
  /** Reads the UTF-8 text of one product-relative file in the fixture tree. */
  readFile(relativePath: string): Promise<string>;
  /** Every product-relative file path materialized in the fixture tree. */
  filePaths(): ReadonlySet<string>;
};

export async function withGrammarSelectionEnv<T>(
  fixture: GrammarSelectionFixture,
  declaration: GrammarSelectionDeclaration,
  callback: (env: GrammarSelectionEnv) => Promise<T>,
): Promise<T> {
  return withInMemoryTestEnv({ [METHODOLOGY_SECTION]: declaration }, async (env) => {
    for (const [path, text] of Object.entries(fixture)) await env.writeRaw(path, text);
    const paths = new Set(Object.keys(fixture));
    return callback({
      read: () => readSpecTree({ source: env.treeSource() }),
      rootFilePaths: async () =>
        (await env.files.readDirectory(join(env.productDir, SPEC_TREE_CONFIG.ROOT_DIRECTORY)))
          .filter((entry) => entry.isFile)
          .map((entry) => [SPEC_TREE_CONFIG.ROOT_DIRECTORY, entry.name].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR)),
      readFile: (relativePath) => env.files.readText(join(env.productDir, relativePath)),
      filePaths: () => paths,
    });
  });
}

/**
 * Materializes a generated representative fixture under a methodology declaration on the given
 * line and returns the snapshot the filesystem source created for that directory reads.
 */
export async function readFixtureUnderDeclaredLine(
  line: SpecTreeMethodologyLine,
  fixture: RepresentativeSpecTreeFixture,
): Promise<SpecTreeSnapshot> {
  const declaration: GrammarSelectionDeclaration = { [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: line };
  let snapshot: SpecTreeSnapshot | undefined;
  await withInMemorySpecTreeEnv({ [METHODOLOGY_SECTION]: declaration }, async (env) => {
    await env.materialize();
    if (line === SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO) {
      await env.writeRaw(
        [SPEC_TREE_CONFIG.ROOT_DIRECTORY, `${fixture.product.title}${SPEC_TREE_CONFIG.PRODUCT.SUFFIX}`].join(
          SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
        ),
        `${renderSpecTreeRootFrontMatter()}\n# ${fixture.product.title}\n`,
      );
    }
    snapshot = await env.readFilesystemSnapshot();
  }, { fixture });
  if (snapshot === undefined) throw new Error("Expected the callback to read a snapshot");
  return snapshot;
}
