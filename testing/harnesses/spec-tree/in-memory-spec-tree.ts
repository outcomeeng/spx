/**
 * The spec-tree test environment in memory: the same helpers over the in-memory file tree, so a
 * level-1 test builds and reads a product tree without the file system.
 *
 * @module harnesses/spec-tree/in-memory-spec-tree
 */

import { join } from "node:path";

import { resolveMethodologyConfigFromReadResult } from "@/config/methodology-resolution";
import { type ConfigFileReadResult, detectProductConfigFile } from "@/config/product-file";
import type { Config, Result } from "@/config/types";
import type { FileTree } from "@/lib/file-system/file-tree";
import { createFilesystemSpecTreeSource } from "@/lib/spec-tree";
import { ERROR_CODE_NOT_FOUND, hasErrorCode } from "@/lib/state-store";
import {
  createCurrentSpecTreeEnv,
  createTestEnv,
  type CurrentSpecTreeEnv,
  type SpecTreeEnv,
  type WithSpecTreeEnvOptions,
} from "@testing/harnesses/spec-tree/spec-tree-env";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

/** The in-memory product directory; it exists nowhere on disk, so a read that ignores the tree finds nothing. */
const PRODUCT_DIR = "/in-memory-product";

/** The product configuration file an in-memory product holds. */
export function readInMemoryProductConfig(
  files: FileTree,
  productDir: string,
): Promise<Result<ConfigFileReadResult>> {
  return detectProductConfigFile(productDir, async (filename) => {
    try {
      return await files.readText(join(productDir, filename));
    } catch (error) {
      if (hasErrorCode(error, ERROR_CODE_NOT_FOUND)) return null;
      throw error;
    }
  });
}

export async function withInMemoryTestEnv<T>(
  config: Config,
  callback: (env: SpecTreeEnv) => Promise<T>,
): Promise<T> {
  const files = createInMemoryFileTree();
  const env = await createTestEnv(config, {
    productDir: PRODUCT_DIR,
    files,
    treeSource: (options) =>
      createFilesystemSpecTreeSource({
        ...options,
        productDir: PRODUCT_DIR,
        files,
        resolveMethodology: async (productDir) => {
          const detected = await readInMemoryProductConfig(files, productDir);
          return detected.ok ? resolveMethodologyConfigFromReadResult(detected.value) : detected;
        },
      }),
  });
  return callback(env);
}

export async function withInMemorySpecTreeEnv(
  config: Config,
  callback: (env: CurrentSpecTreeEnv) => Promise<void>,
  options: WithSpecTreeEnvOptions = {},
): Promise<void> {
  await withInMemoryTestEnv(config, (env) => callback(createCurrentSpecTreeEnv(env, options)));
}
