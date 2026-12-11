/**
 * The product a node-status harness builds state in: its files, the git repository it may hold, and
 * the store its test runs and verification journals record in. The provider here holds all three in
 * memory; `node-status-boundary.ts` provides them on the real file system.
 *
 * @module testing/harnesses/node-status/status-product
 */

import { join, sep } from "node:path";

import type { Config } from "@/config/types";
import type { FileTree } from "@/lib/file-system/file-tree";
import type { GitDependencies } from "@/lib/git/root";
import { STATE_STORE_SCOPE_PATH, type StateStoreFileSystem } from "@/lib/state-store";
import { createInMemoryRepository, type ProductRepository } from "@testing/harnesses/node-status/in-memory-repository";
import { withInMemoryTestEnv } from "@testing/harnesses/spec-tree/in-memory-spec-tree";
import type { SpecTreeEnv } from "@testing/harnesses/spec-tree/spec-tree-env";
import {
  createDelegatingStateStoreFileSystem,
  createInMemoryStateStoreFileSystem,
} from "@testing/harnesses/state/in-memory-file-system";

/** A product's files and where they stand. */
export interface ProductFiles {
  readonly productDir: string;
  readonly files: FileTree;
}

/** The product a status call addresses, in the fields the status library and the status command take. */
export interface StatusTarget extends ProductFiles {
  readonly gitDependencies: GitDependencies;
}

/** A product directory with the repository it may hold and the store its runs record in. */
export interface StatusProduct extends ProductRepository {
  readonly env: SpecTreeEnv;
  readonly stateFiles: StateStoreFileSystem;
}

/** Runs the callback over a fresh product that declares `config`. */
export type StatusProductProvider = (
  config: Config,
  callback: (product: StatusProduct) => Promise<void>,
) => Promise<void>;

export function statusTargetOf(product: StatusProduct): StatusTarget {
  return { productDir: product.env.productDir, files: product.env.files, gitDependencies: product.git };
}

/** A store in memory, through which a run also reads the product's own files. */
export function createProductStateFiles(env: ProductFiles): StateStoreFileSystem {
  const store = createInMemoryStateStoreFileSystem();
  const storePrefix = `${join(env.productDir, STATE_STORE_SCOPE_PATH.SPX_DIR)}${sep}`;
  return createDelegatingStateStoreFileSystem(store, {
    readFile: (path, encoding) =>
      path.startsWith(storePrefix) ? store.readFile(path, encoding) : env.files.readText(path),
  });
}

/** Provides a product whose files, repository and store are all in memory. */
export const withInMemoryStatusProduct: StatusProductProvider = (config, callback) =>
  withInMemoryTestEnv(config, (env) =>
    callback({
      env,
      stateFiles: createProductStateFiles(env),
      ...createInMemoryRepository(env.files, env.productDir),
    }));

/** The file tree itself, with each path it is asked to write or remove recorded. */
export function createChangeRecordingFileTree(
  files: FileTree,
): { readonly files: FileTree; readonly changedPaths: readonly string[] } {
  const changedPaths: string[] = [];
  return {
    changedPaths,
    files: {
      ...files,
      writeText: (path, text) => {
        changedPaths.push(path);
        return files.writeText(path, text);
      },
      removeFile: (path) => {
        changedPaths.push(path);
        return files.removeFile(path);
      },
    },
  };
}
