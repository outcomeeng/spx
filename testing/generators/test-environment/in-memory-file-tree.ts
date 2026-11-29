/**
 * Generator of writes to a file tree: files, rewritten files and empty directories under one root,
 * with the contents, listings and a never-written path the writes leave.
 *
 * @module generators/test-environment/in-memory-file-tree
 */

import { posix } from "node:path";

import * as fc from "fast-check";

import { NODE_STATUS_MALLEABILITY, serializeNodeStatusClaim } from "@/lib/node-status/claim";
import { NODE_STATUS_FILENAME } from "@/lib/node-status/read";
import {
  KIND_REGISTRY,
  selectSpecTreeGrammar,
  SPEC_TREE_CONFIG,
  SPEC_TREE_METHODOLOGY_LINE,
  SPEC_TREE_NODE_STATE,
  type SpecTreeGrammarSelection,
} from "@/lib/spec-tree";
import { arbitrarySpecTree } from "@testing/generators/test-environment/test-environment";

const MAX_PATHS = 8;
const MAX_DEPTH = 3;
const MAX_REWRITES = 2;
const SEGMENT = fc.constantFrom("alpha", "beta", "gamma", "delta", "notes.md", "spx.status.json");
const ROOT_SEGMENT = fc.stringMatching(/^[a-z]{4,10}$/);
const TMP_ROOT = "/tmp";
const NEVER_WRITTEN_SEGMENT = "never-written";

/** The two kinds of write a scenario makes. */
export const FILE_TREE_WRITE_KIND = {
  FILE: "file",
  DIRECTORY: "directory",
} as const;

/** One write to a file tree. */
export type FileTreeWrite =
  | { readonly kind: typeof FILE_TREE_WRITE_KIND.FILE; readonly path: string; readonly text: string }
  | { readonly kind: typeof FILE_TREE_WRITE_KIND.DIRECTORY; readonly path: string };

/** Writes under one root, and what a reader of the tree finds after them. */
export type FileTreeWriteScenario = {
  readonly root: string;
  readonly writes: readonly FileTreeWrite[];
  /** The text last written at each file path. */
  readonly files: ReadonlyMap<string, string>;
  /** For each directory at or below the root, the names of the entries directly below it, sorted. */
  readonly listings: ReadonlyMap<string, readonly string[]>;
  /** A path below the root that no write names. */
  readonly neverWritten: string;
};

/** Orders names by UTF-16 code units, as a byte-wise listing of ASCII names does. */
export function compareCodeUnits(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

const NODE_KINDS: ReadonlySet<string> = new Set(
  Object.entries(KIND_REGISTRY)
    .filter(([, definition]) => definition.category === SPEC_TREE_CONFIG.CATEGORY.NODE)
    .map(([kind]) => kind),
);

function isAncestor(ancestor: readonly string[], path: readonly string[]): boolean {
  return ancestor.length < path.length && ancestor.every((segment, index) => path[index] === segment);
}

function listingsOf(root: string, files: Iterable<string>, directories: Iterable<string>): Map<string, string[]> {
  const listings = new Map<string, Set<string>>([[root, new Set()]]);
  const addPath = (path: string): void => {
    for (
      let child = path, parent = posix.dirname(path);
      child !== root;
      child = parent, parent = posix.dirname(parent)
    ) {
      const names = listings.get(parent) ?? new Set<string>();
      names.add(posix.basename(child));
      listings.set(parent, names);
    }
  };
  for (const directory of directories) {
    if (!listings.has(directory)) listings.set(directory, new Set());
    addPath(directory);
  }
  for (const file of files) addPath(file);
  return new Map([...listings].map(([directory, names]) => [directory, [...names].sort(compareCodeUnits)]));
}

/** Scenarios in which no path is written both as a file and as a directory. */
export function arbitraryFileTreeWriteScenario(): fc.Arbitrary<FileTreeWriteScenario> {
  return fc
    .record({
      rootName: ROOT_SEGMENT,
      leaves: fc.uniqueArray(
        fc.record({
          segments: fc.array(SEGMENT, { minLength: 1, maxLength: MAX_DEPTH }),
          isFile: fc.boolean(),
          texts: fc.array(fc.string(), { minLength: 1, maxLength: MAX_REWRITES }),
        }),
        { minLength: 1, maxLength: MAX_PATHS, selector: ({ segments }) => segments.join("/") },
      ),
    })
    .filter(({ leaves }) =>
      leaves.every((leaf) => !leaf.isFile || !leaves.some((other) => isAncestor(leaf.segments, other.segments)))
    )
    .chain(({ rootName, leaves }) => {
      const root = `${TMP_ROOT}/${rootName}`;
      const writes: FileTreeWrite[] = leaves.flatMap(({ segments, isFile, texts }) => {
        const path = [root, ...segments].join("/");
        return isFile
          ? texts.map((text): FileTreeWrite => ({ kind: FILE_TREE_WRITE_KIND.FILE, path, text }))
          : [{ kind: FILE_TREE_WRITE_KIND.DIRECTORY, path }];
      });
      return fc.shuffledSubarray(writes, { minLength: writes.length, maxLength: writes.length }).map((order) => {
        const files = new Map<string, string>();
        for (const write of order) if (write.kind === FILE_TREE_WRITE_KIND.FILE) files.set(write.path, write.text);
        const directories = order.filter((write) => write.kind === FILE_TREE_WRITE_KIND.DIRECTORY).map(({ path }) =>
          path
        );
        return {
          root,
          writes: order,
          files,
          listings: listingsOf(root, files.keys(), directories),
          neverWritten: `${root}/${NEVER_WRITTEN_SEGMENT}`,
        };
      });
    });
}

/** A product tree to write to a file tree: spec-tree entries, and one status claim for each Node. */
export type FileTreeProduct = {
  readonly selection: SpecTreeGrammarSelection;
  readonly files: ReadonlyMap<string, string>;
};

/** Product trees of at least one Node, each Node with a status claim, read under the 4.0 grammar migrating from 3.2. */
export function arbitraryFileTreeProduct(): fc.Arbitrary<FileTreeProduct> {
  const selection = selectSpecTreeGrammar({
    version: SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO,
    migratingFrom: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
  });
  return arbitrarySpecTree(KIND_REGISTRY)
    .filter(({ entries }) => entries.some(({ kind }) => NODE_KINDS.has(kind)))
    .filter(({ entries }) => new Set(entries.map(({ path }) => path)).size === entries.length)
    .chain(({ entries }) =>
      fc
        .array(
          fc.record({
            state: fc.constantFrom(...Object.values(SPEC_TREE_NODE_STATE)),
            malleability: fc.constantFrom(...Object.values(NODE_STATUS_MALLEABILITY)),
          }),
          { minLength: entries.length, maxLength: entries.length },
        )
        .map((claims) => {
          const files = new Map<string, string>();
          entries.forEach((entry, index) => {
            files.set(entry.fixturePath, entry.contents);
            if (
              !NODE_KINDS.has(entry.kind)
            ) return;
            const claim = claims[index];
            files.set(
              posix.join(posix.dirname(entry.fixturePath), NODE_STATUS_FILENAME),
              serializeNodeStatusClaim({ state: claim.state, malleability: claim.malleability, verification: {} }),
            );
          });
          return { selection, files };
        })
    );
}
