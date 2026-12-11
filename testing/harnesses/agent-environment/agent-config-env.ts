/**
 * The product directory an agent-config test reconciles native agent files in, held in memory for
 * level-1 tests, and the failures a test injects into its file system.
 *
 * @module harnesses/agent-environment/agent-config-env
 */

import { dirname, join } from "node:path";

import {
  RUNTIME_CONFIG_TEXT_ENCODING,
  type RuntimeConfigDependencies,
  type RuntimeConfigFileSystem,
} from "@/domains/agent-environment/runtime-config";
import { STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

/** A product directory and the file system that holds its native agent files. */
export interface AgentConfigEnv {
  readonly productDir: string;
  /** What reconciliation reads and writes the native agent files through. */
  readonly deps: RuntimeConfigDependencies;
  writeRaw(relativePath: string, contents: string): Promise<void>;
  readFile(relativePath: string): Promise<string>;
}

/** The operations a test makes fail, each at one path, and the message each fails with. */
export interface RuntimeConfigFailures {
  readonly failMkdirMessage?: string;
  readonly failMkdirPath?: string;
  readonly failRemoveMessage?: string;
  readonly failRemovePath?: string;
  readonly failWriteMessage?: string;
  readonly failWritePath?: string;
  readonly readError?: Error;
}

/** The environment of `productDir` over the file system the dependencies reach. */
export function createAgentConfigEnv(productDir: string, deps: RuntimeConfigDependencies): AgentConfigEnv {
  return {
    productDir,
    deps,
    async writeRaw(relativePath, contents) {
      const path = join(productDir, relativePath);
      await deps.fs.mkdir(dirname(path), { recursive: true });
      await deps.fs.writeFile(path, contents, RUNTIME_CONFIG_TEXT_ENCODING);
    },
    readFile: (relativePath) => deps.fs.readFile(join(productDir, relativePath), RUNTIME_CONFIG_TEXT_ENCODING),
  };
}

function createInMemoryRuntimeConfigFileSystem(): RuntimeConfigFileSystem {
  const store = createInMemoryStateStoreFileSystem();
  return {
    readFile: async (path) => store.readFile(path, STATE_STORE_TEXT_ENCODING),
    mkdir: async (path, options) => store.mkdir(path, options),
    rm: async (path, options) => store.rm(path, options),
    writeFile: async (path, content) => store.writeFile(path, content),
  };
}

/** An environment held in memory, its product directory generated unless the test names one. */
export function createInMemoryAgentConfigEnv(
  productDir: string = sampleGeneratedValue(CONFIG_TEST_GENERATOR.productDir()),
): AgentConfigEnv {
  return createAgentConfigEnv(productDir, { fs: createInMemoryRuntimeConfigFileSystem() });
}

/** The same dependencies with the named operations failing. */
export function failingRuntimeConfig(
  { fs }: RuntimeConfigDependencies,
  failures: RuntimeConfigFailures,
): RuntimeConfigDependencies {
  return {
    fs: {
      async readFile(path, encoding) {
        if (failures.readError !== undefined) throw failures.readError;
        return fs.readFile(path, encoding);
      },
      async mkdir(path, options) {
        if (path === failures.failMkdirPath) throw new Error(failures.failMkdirMessage);
        return fs.mkdir(path, options);
      },
      async rm(path, options) {
        if (path === failures.failRemovePath) throw new Error(failures.failRemoveMessage);
        return fs.rm(path, options);
      },
      async writeFile(path, content, encoding) {
        if (path === failures.failWritePath) throw new Error(failures.failWriteMessage);
        return fs.writeFile(path, content, encoding);
      },
    },
  };
}
