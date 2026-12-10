/**
 * The context fixtures in a product directory held in memory, with the file access, git answers and
 * methodology reads a context command runs over there, so a level-1 test reads context without the
 * file system or git.
 *
 * @module harnesses/spec/in-memory-context
 */

import { resolve } from "node:path";

import type { ContextFileSystem } from "@/commands/spec/context-input";
import type { ContextCollaborators } from "@/commands/spec/context-show";
import type { StatusCollaborators } from "@/commands/spec/status";
import { resolveConfig } from "@/config/index";
import { resolveMethodologyConfig } from "@/config/methodology-resolution";
import type { Config } from "@/config/types";
import {
  createFilesystemSpecTreeSource,
  KIND_REGISTRY,
  SPEC_TREE_CONFIG,
  specTreeConfigDescriptor,
} from "@/lib/spec-tree";
import {
  type RichContextPaths,
  type RichContextScenario,
  sampleRichContextScenario,
} from "@testing/generators/spec-tree/rich-context";
import { createInMemoryRepository } from "@testing/harnesses/node-status/in-memory-repository";
import { createProductStateFiles } from "@testing/harnesses/node-status/status-product";
import {
  createCurrentSpecTreeEnv,
  createTestEnv,
  type CurrentSpecTreeEnv,
  type WithSpecTreeEnvOptions,
} from "@testing/harnesses/spec-tree/spec-tree-env";
import {
  arrangeProductlessContextTree,
  arrangeRichContext,
  confirmEmptyContextTree,
  methodologyDeclaredConfig,
  type ProductlessContextTreePaths,
} from "@testing/harnesses/spec/context";
import { createLinkedFileTree, type LinkedFileTree } from "@testing/harnesses/spec/linked-file-tree";

/** The in-memory product directory; it exists nowhere on disk, so a read that ignores the tree finds nothing. */
const PRODUCT_DIR = "/in-memory-product";
/** A directory beside the product directory, for the files a symbolic link out of the product reaches. */
const OUTSIDE_DIR = "/in-memory-outside";

/** A product tree held in memory, and what a context command reads it through. */
export type InMemoryContextEnv = Omit<CurrentSpecTreeEnv, "files"> & {
  readonly files: LinkedFileTree;
  /** Spread into a context command's options, so it reads this product. */
  readonly collaborators: Required<ContextCollaborators>;
  /** What the status and next commands read and write this product through. */
  readonly statusCollaborators: Required<StatusCollaborators>;
  /** The absolute path of a directory outside the product. */
  readonly outsideDir: string;
  /** Creates the directory at the product-relative or absolute path. */
  makeDirectory(path: string): void;
  /** Links the product-relative or absolute `path` to `target`. */
  symlink(target: string, path: string): void;
  /** Writes bytes that need not be UTF-8 at the product-relative or absolute path. */
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  /** Makes every later read of the product-relative or absolute path fail. */
  makeUnreadable(path: string): void;
  /** Makes the product a git repository whose index tracks the files its `spx/` tree holds now. */
  trackSpecTree(): Promise<void>;
};

function createContextFileSystem(files: LinkedFileTree): ContextFileSystem {
  const resolveMethodology: ContextFileSystem["resolveMethodologyConfig"] = (productDir) =>
    resolveMethodologyConfig(productDir, files);
  return {
    createSpecTreeSource: (options) => createFilesystemSpecTreeSource({ ...options, files, resolveMethodology }),
    realPath: (path) => files.realPath(path),
    readFile: (path) => files.readBytes(path),
    resolveMethodologyConfig: resolveMethodology,
    resolveKindRegistry: async (productDir) => {
      const resolved = await resolveConfig(productDir, [specTreeConfigDescriptor], files);
      return resolved.ok ? { ok: true, value: KIND_REGISTRY } : resolved;
    },
  };
}

/** Hands the callback a product directory held in memory under the configuration. */
export async function withInMemoryContextEnv(
  config: Config,
  callback: (env: InMemoryContextEnv) => Promise<void>,
  options: WithSpecTreeEnvOptions = {},
): Promise<void> {
  const files = createLinkedFileTree();
  files.writeDirectory(OUTSIDE_DIR);
  const fileSystem = createContextFileSystem(files);
  const { git, track } = createInMemoryRepository(files, PRODUCT_DIR);
  const env = createCurrentSpecTreeEnv(
    await createTestEnv(config, {
      productDir: PRODUCT_DIR,
      files,
      treeSource: (sourceOptions) => fileSystem.createSpecTreeSource({ ...sourceOptions, productDir: PRODUCT_DIR }),
    }),
    options,
  );
  const at = (path: string): string => resolve(PRODUCT_DIR, path);
  await callback({
    ...env,
    files,
    collaborators: {
      fileSystem,
      gitDependencies: git,
      methodologyFileSystem: {
        realPath: (path) => files.realPath(path),
        readFile: (path) => files.readText(path),
        readDirectoryNames: (path) => files.readDirectoryNames(path),
      },
    },
    statusCollaborators: {
      files,
      gitDependencies: git,
      stateFiles: createProductStateFiles({ productDir: PRODUCT_DIR, files }),
    },
    outsideDir: OUTSIDE_DIR,
    makeDirectory: (path) => files.writeDirectory(at(path)),
    symlink: (target, path) => files.symlink(target, at(path)),
    writeBytes: (path, bytes) => files.writeBytes(at(path), bytes),
    makeUnreadable: (path) => files.makeUnreadable(at(path)),
    trackSpecTree: () => track([SPEC_TREE_CONFIG.ROOT_DIRECTORY]),
  });
}

/** Hands the callback an in-memory product directory that holds the rich-context scenario. */
export async function withInMemoryRichContextEnv(
  callback: (env: InMemoryContextEnv, paths: RichContextPaths) => Promise<void>,
  scenario: RichContextScenario = sampleRichContextScenario(),
): Promise<void> {
  await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
    await arrangeRichContext(env, scenario);
    await callback(env, scenario.paths);
  }, { fixture: scenario.fixture });
}

/** Hands the callback an in-memory product directory whose `spx/` directory exists and holds nothing. */
export async function withInMemoryEmptyContextTreeEnv(
  config: Config,
  callback: (env: InMemoryContextEnv) => Promise<void>,
): Promise<void> {
  await withInMemoryContextEnv(config, async (env) => {
    env.makeDirectory(SPEC_TREE_CONFIG.ROOT_DIRECTORY);
    await confirmEmptyContextTree(env);
    await callback(env);
  });
}

/** Hands the callback an in-memory product directory that holds nodes and a root decision but no product spec. */
export async function withInMemoryProductlessContextTreeEnv(
  config: Config,
  callback: (env: InMemoryContextEnv, paths: ProductlessContextTreePaths) => Promise<void>,
): Promise<void> {
  await withInMemoryContextEnv(config, async (env) => callback(env, await arrangeProductlessContextTree(env)));
}
