import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { DEFAULT_CONFIG } from "@/config/defaults";
import { configFileForFormat, DEFAULT_CONFIG_FILE_FORMAT, serializeConfigFileSections } from "@/config/index";
import { SESSION_STATUSES } from "@/domains/session/types";
import { sessionsScopeDir } from "@/lib/state-store";
import { TSCONFIG_FILES } from "@/validation/config/scope";
import type { GeneratedProductContextCase } from "@testing/generators/config/product-context";
import { GIT_TEST_FLAGS, GIT_TEST_SUBCOMMANDS, runGit } from "@testing/harnesses/git-test-constants";
import { createSessionHarness } from "@testing/harnesses/session/temp-harness";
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
  const sessionEnv = await createSessionHarness();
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
    await writeFile(join(productDir, scenario.source.filename), scenario.source.contents);
    await writeFile(
      join(productDir, TSCONFIG_FILES.full),
      JSON.stringify({ compilerOptions: { noEmit: true, strict: true }, files: [scenario.source.filename] }),
    );

    const sessionFile = await sessionEnv.writeSession(SESSION_STATUSES[0], scenario.sessionId);
    const sharedStatusDir = join(
      sessionsScopeDir(productDir),
      DEFAULT_CONFIG.sessions.statusDirs[SESSION_STATUSES[0]],
    );
    await mkdir(sharedStatusDir, { recursive: true });
    await copyFile(sessionFile, join(sharedStatusDir, basename(sessionFile)));

    return {
      productDir,
      nestedProductDir,
      callerDir,
      cleanup: async () => {
        await sessionEnv.cleanup();
        await removeTempDir(root);
      },
    };
  } catch (error) {
    await sessionEnv.cleanup();
    await removeTempDir(root);
    throw error;
  }
}
