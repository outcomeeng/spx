import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { configFileForFormat, DEFAULT_CONFIG_FILE_FORMAT, serializeConfigFileSections } from "@/config/index";
import type { GeneratedProductContextCase } from "@testing/generators/config/product-context";
import { GIT_TEST_FLAGS, GIT_TEST_SUBCOMMANDS, runGit } from "@testing/harnesses/git-test-constants";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";

const PRODUCT_CONTEXT_BOUNDARY_PREFIX = "spx-product-context-boundary-";

export type RealProductContextFixture = {
  readonly productDir: string;
  readonly nestedProductDir: string;
  readonly callerDir: string;
  readonly cleanup: () => Promise<void>;
};

export async function createRealProductContextFixture(
  scenario: GeneratedProductContextCase,
): Promise<RealProductContextFixture> {
  const root = await createTempDir(PRODUCT_CONTEXT_BOUNDARY_PREFIX);
  try {
    const productDir = join(root, scenario.target.productDirectory);
    const nestedProductDir = join(productDir, scenario.target.nestedDirectory);
    const callerDir = join(root, scenario.caller.productDirectory, scenario.caller.nestedDirectory);
    await mkdir(nestedProductDir, { recursive: true });
    await mkdir(callerDir, { recursive: true });

    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.QUIET]);
    await runGit(callerDir, [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.QUIET]);
    await writeFile(join(callerDir, scenario.source.filename), scenario.source.contents);

    const configFile = configFileForFormat(productDir, DEFAULT_CONFIG_FILE_FORMAT);
    const serialized = serializeConfigFileSections(configFile.format, scenario.testing.config);
    if (!serialized.ok) throw new Error(serialized.error);
    await writeFile(join(productDir, configFile.filename), serialized.value);

    return {
      productDir,
      nestedProductDir,
      callerDir,
      cleanup: () => removeTempDir(root),
    };
  } catch (error) {
    await removeTempDir(root);
    throw error;
  }
}
