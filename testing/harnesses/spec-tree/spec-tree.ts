/**
 * The spec-tree test environment on the real file system: a temp product directory removed when
 * the callback returns or throws.
 *
 * @module harnesses/spec-tree/spec-tree
 */

import type { Config } from "@/config/types";
import { nodeFileTree } from "@/lib/file-system/file-tree";
import { createFilesystemSpecTreeSource } from "@/lib/spec-tree";
import {
  createCurrentSpecTreeEnv,
  createTestEnv,
  type CurrentSpecTreeEnv,
  type SpecTreeEnv,
  type WithSpecTreeEnvOptions,
} from "@testing/harnesses/spec-tree/spec-tree-env";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

export type { Config } from "@/config/types";

const TEMP_PREFIX = "spx-test-env-";

export function withTestEnv<T>(
  config: Config,
  callback: (env: SpecTreeEnv) => Promise<T>,
): Promise<T> {
  return withTempDir(TEMP_PREFIX, async (productDir) =>
    callback(
      await createTestEnv(config, {
        productDir,
        files: nodeFileTree,
        treeSource: (options) => createFilesystemSpecTreeSource({ ...options, productDir }),
      }),
    ));
}

export async function withSpecTreeEnv(
  config: Config,
  callback: (env: CurrentSpecTreeEnv) => Promise<void>,
  options: WithSpecTreeEnvOptions = {},
): Promise<void> {
  await withTestEnv(config, (env) => callback(createCurrentSpecTreeEnv(env, options)));
}
