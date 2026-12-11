/**
 * Config files held in the in-memory file tree, and config resolved from them through the same
 * detection and resolution the product runs on the file system, so a level-1 test resolves config
 * without touching the file system.
 *
 * @module harnesses/config/in-memory-config
 */

import { join } from "node:path";

import {
  configFileForFormat,
  type ConfigFileFormat,
  type ConfigFileReadResult,
  DEFAULT_CONFIG_FILE_FORMAT,
  detectProductConfigFile,
  resolveConfigFromReadResult,
  serializeConfigFileSections,
} from "@/config/index";
import { productionRegistry } from "@/config/registry";
import type { Config, ConfigDescriptor, Result } from "@/config/types";
import type { FileTree } from "@/lib/file-system/file-tree";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  createInMemoryFileTree,
  FILE_TREE_ERROR_CODE,
  type InMemoryFileTree,
} from "@testing/harnesses/test-environment/in-memory-file-tree";

function isMissing(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === FILE_TREE_ERROR_CODE.NOT_FOUND;
}

/** Writes the sections as the product config file of the given format in the product directory. */
export async function writeConfigFile(
  tree: FileTree,
  productDir: string,
  sections: Record<string, unknown>,
  format: ConfigFileFormat = DEFAULT_CONFIG_FILE_FORMAT,
): Promise<void> {
  const serialized = serializeConfigFileSections(format, sections);
  if (!serialized.ok) throw new Error(serialized.error);
  await tree.writeText(configFileForFormat(productDir, format).path, serialized.value);
}

/** Writes raw text as the product config file of the given format in the product directory. */
export async function writeRawConfigFile(
  tree: FileTree,
  productDir: string,
  raw: string,
  format: ConfigFileFormat = DEFAULT_CONFIG_FILE_FORMAT,
): Promise<void> {
  await tree.writeText(configFileForFormat(productDir, format).path, raw);
}

/** Detects the product config file in the file tree, as the product does on the file system. */
export function readConfigFileInTree(tree: FileTree): (productDir: string) => Promise<Result<ConfigFileReadResult>> {
  return (productDir) =>
    detectProductConfigFile(productDir, async (filename) => {
      try {
        return await tree.readText(join(productDir, filename));
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    });
}

/** Resolves config from the product config file the file tree holds in the product directory. */
export function resolveConfigInTree(
  tree: FileTree,
): (productDir: string, descriptors: readonly ConfigDescriptor<unknown>[]) => Promise<Result<Config>> {
  const readConfigFile = readConfigFileInTree(tree);
  return async (productDir, descriptors) => {
    const detected = await readConfigFile(productDir);
    if (!detected.ok) return detected;
    return resolveConfigFromReadResult(detected.value, descriptors);
  };
}

/** A product directory in an in-memory file tree that holds one product config file. */
export type InMemoryConfigEnv = {
  readonly productDir: string;
  readonly tree: InMemoryFileTree;
  /** Resolves config from the product config file, through the production registry by default. */
  readonly resolveConfig: (descriptors?: readonly ConfigDescriptor<unknown>[]) => Promise<Result<Config>>;
  /** Detects the product config file, as the product does before it resolves any section. */
  readonly readConfigFile: () => Promise<Result<ConfigFileReadResult>>;
};

/**
 * Runs the callback against a generated product directory whose default-format config file holds
 * the sections, in a fresh in-memory file tree.
 */
export async function withInMemoryConfig<T>(
  sections: Record<string, unknown>,
  callback: (env: InMemoryConfigEnv) => Promise<T>,
): Promise<T> {
  const tree = createInMemoryFileTree();
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  await writeConfigFile(tree, productDir, sections);
  const resolve = resolveConfigInTree(tree);
  const readConfigFile = readConfigFileInTree(tree);
  return callback({
    productDir,
    tree,
    resolveConfig: (descriptors = productionRegistry) => resolve(productDir, descriptors),
    readConfigFile: () => readConfigFile(productDir),
  });
}
