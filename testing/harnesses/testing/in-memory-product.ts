/**
 * In-memory testing product for level-1 tests across the testing domain: provides a unified
 * `TestRunStateFileSystem` + `FileTree` view over one generated product directory, with zero
 * filesystem imports.
 *
 * @module testing/harnesses/testing/in-memory-product
 */

import { dirname, join } from "node:path";

import type { TestCommandDependencies } from "@/commands/test";
import { CONFIG_FILENAMES } from "@/config/index";
import type { PathFilterConfig } from "@/config/primitives/path-filter";
import type { GitDependencies } from "@/lib/git/root";
import type { StateStoreFileSystem } from "@/lib/state-store";
import { TESTING_CONFIG_FIELDS, TESTING_SECTION } from "@/test/config";
import type { TestRunnerDependencies } from "@/test/languages/types";
import { testingRegistry } from "@/test/registry";
import { testingRunsDir, type TestRunStateFileSystem } from "@/test/run-state";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { createInMemoryFileTree, type InMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { testingCommandDependencies } from "@testing/harnesses/testing/command-support";

export interface InMemoryTestingProduct {
  readonly productDir: string;
  readonly fs: TestRunStateFileSystem & StateStoreFileSystem;
  readonly files: InMemoryFileTree;
  writeFile(relativePath: string, content: string): Promise<string>;
  writeTestFile(relativePath: string, content?: string): Promise<string>;
  writeTestingConfig(passingScope: PathFilterConfig): Promise<string>;
  writeTestingStateFile(runFileName: string, rawState: string): Promise<string>;
  removeFile(relativePath: string): Promise<void>;
  commandDeps(
    runner: TestRunnerDependencies,
    overrides?: Partial<TestCommandDependencies>,
  ): TestCommandDependencies;
}

export async function createInMemoryTestingProduct(
  productDir: string = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot()),
): Promise<InMemoryTestingProduct> {
  const fs = createInMemoryStateStoreFileSystem();
  const files = createInMemoryFileTree();
  await fs.mkdir(productDir, { recursive: true });
  files.writeDirectory(productDir);

  const writeAbsolute = async (absolutePath: string, content: string): Promise<string> => {
    await fs.mkdir(dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, content);
    await files.writeText(absolutePath, content);
    return absolutePath;
  };

  return {
    productDir,
    fs,
    files,
    writeFile: (relativePath, content) => writeAbsolute(join(productDir, relativePath), content),
    writeTestFile: (relativePath, content = "") => writeAbsolute(join(productDir, relativePath), content),
    writeTestingConfig(passingScope) {
      const config = { [TESTING_SECTION]: { [TESTING_CONFIG_FIELDS.PASSING_SCOPE]: passingScope } };
      return writeAbsolute(join(productDir, CONFIG_FILENAMES.json), JSON.stringify(config));
    },
    writeTestingStateFile(runFileName, rawState) {
      return writeAbsolute(join(testingRunsDir(productDir), runFileName), rawState);
    },
    async removeFile(relativePath) {
      const absolute = join(productDir, relativePath);
      await fs.rm(absolute, { force: true });
      try {
        await files.removeFile(absolute);
      } catch {
        // Ignore if absent from file tree.
      }
    },
    commandDeps(runner, overrides = {}) {
      const base = testingCommandDependencies(runner);
      return {
        ...base,
        registry: overrides.registry ?? testingRegistry,
        fs: overrides.fs ?? fs,
        files: overrides.files ?? files,
        ...(overrides.git === undefined ? {} : { git: overrides.git }),
        ...(overrides.now === undefined ? {} : { now: overrides.now }),
        ...(overrides.relatedDepsFor === undefined ? {} : { relatedDepsFor: overrides.relatedDepsFor }),
        ...(overrides.runnerDepsFor === undefined ? {} : { runnerDepsFor: overrides.runnerDepsFor }),
      };
    },
  };
}

export async function withInMemoryTestingProduct<T>(
  callback: (product: InMemoryTestingProduct) => Promise<T>,
  productDir?: string,
): Promise<T> {
  const product = await createInMemoryTestingProduct(productDir);
  return callback(product);
}

export function createStaticGitDeps(stdout: string, exitCode = 0): GitDependencies {
  return {
    execa: async () => ({ exitCode, stdout, stderr: "" }),
  };
}
