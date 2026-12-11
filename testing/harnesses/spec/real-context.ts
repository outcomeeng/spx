/**
 * The context fixtures in a temporary product directory on the real file system, for level-2 tests.
 *
 * @module harnesses/spec/real-context
 */

import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Config } from "@/config/types";
import { nodeFileTree } from "@/lib/file-system/file-tree";
import { createFilesystemSpecTreeSource, KIND_REGISTRY } from "@/lib/spec-tree";
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import { specContextOutsideDocument } from "@testing/generators/spec-tree/context-target";
import {
  type RichContextPaths,
  type RichContextScenario,
  rootedSpecPath,
  sampleRichContextScenario,
  SPEC_CONTEXT_ESCAPE_TARGET_FILENAME,
  specFilePath,
} from "@testing/generators/spec-tree/rich-context";
import {
  sampleSpecTreeTestValue,
  SPEC_TREE_TEST_GENERATOR,
  specTreeFixtureNodeDirectoryName,
} from "@testing/generators/spec-tree/spec-tree";
import { withSpecTreeEnv } from "@testing/harnesses/spec-tree/spec-tree";
import {
  createCurrentSpecTreeEnv,
  createTestEnv,
  type CurrentSpecTreeEnv,
} from "@testing/harnesses/spec-tree/spec-tree-env";
import { arrangeRichContext, methodologyDeclaredConfig } from "@testing/harnesses/spec/context";
import { createTempDir, removeTempDir, withTempDir } from "@testing/harnesses/with-temp-dir";

const OUTSIDE_PRODUCT_DIRECTORY_PREFIX = "spx-context-outside-";
const SPEC_CLI_CONTRACT_WORKSPACE_PREFIX = "spx-spec-cli-contract-";

/**
 * One temp root holding isolated materialized product directories for the
 * level-2 spec CLI contract suite: read-only minimal and methodology trees plus
 * dedicated mutable directories for the update, retired-apply, and config-protection checks.
 */
export interface SpecCliContractWorkspace {
  readonly minimal: CurrentSpecTreeEnv;
  readonly methodology: CurrentSpecTreeEnv;
  readonly statusUpdate: CurrentSpecTreeEnv;
  readonly applyProtection: CurrentSpecTreeEnv;
  readonly configProtection: CurrentSpecTreeEnv;
  readonly dispose: () => Promise<void>;
}

async function createMaterializedSpecTreeDir(productDir: string, config: Config): Promise<CurrentSpecTreeEnv> {
  await mkdir(productDir, { recursive: true });
  const env = createCurrentSpecTreeEnv(
    await createTestEnv(config, {
      productDir,
      files: nodeFileTree,
      treeSource: (options) => createFilesystemSpecTreeSource({ ...options, productDir }),
    }),
    {},
  );
  await env.materialize();
  return env;
}

/** Allocates one temp root with pre-materialized spec-tree directories and a cleanup handle. */
export async function createSpecCliContractWorkspace(): Promise<SpecCliContractWorkspace> {
  const rootDir = await createTempDir(SPEC_CLI_CONTRACT_WORKSPACE_PREFIX);
  try {
    const [minimal, methodology, statusUpdate, applyProtection, configProtection] = await Promise.all([
      createMaterializedSpecTreeDir(join(rootDir, "minimal"), MINIMAL_SPEC_TREE_CONFIG),
      createMaterializedSpecTreeDir(join(rootDir, "methodology"), methodologyDeclaredConfig()),
      createMaterializedSpecTreeDir(join(rootDir, "status-update"), MINIMAL_SPEC_TREE_CONFIG),
      createMaterializedSpecTreeDir(join(rootDir, "apply-protection"), MINIMAL_SPEC_TREE_CONFIG),
      createMaterializedSpecTreeDir(join(rootDir, "config-protection"), MINIMAL_SPEC_TREE_CONFIG),
    ]);
    return {
      minimal,
      methodology,
      statusUpdate,
      applyProtection,
      configProtection,
      dispose: () => removeTempDir(rootDir),
    };
  } catch (error) {
    await removeTempDir(rootDir);
    throw error;
  }
}

/** Hands the callback a temporary product directory that holds the rich-context scenario. */
export async function withRichContextEnv(
  callback: (env: CurrentSpecTreeEnv, paths: RichContextPaths) => Promise<void>,
  scenario: RichContextScenario = sampleRichContextScenario(),
): Promise<void> {
  await withSpecTreeEnv(methodologyDeclaredConfig(), async (env) => {
    await arrangeRichContext(env, scenario);
    await callback(env, scenario.paths);
  }, { fixture: scenario.fixture });
}

/** Two symbolic links in a product directory, by name, and the node the first one's target belongs to. */
export interface LinkedContextOperands {
  /** Points to the spec of the node at `nodeTarget`. */
  readonly insideLink: string;
  readonly nodeTarget: string;
  /** Points to a file outside the product directory. */
  readonly escapingLink: string;
}

/** Hands the callback a temporary product directory that holds a link to a node's spec and a link out of it. */
export async function withLinkedContextEnv(
  callback: (env: CurrentSpecTreeEnv, links: LinkedContextOperands) => Promise<void>,
): Promise<void> {
  await withTempDir(OUTSIDE_PRODUCT_DIRECTORY_PREFIX, async (outsideDir) => {
    await withSpecTreeEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const nodeDirectory = specTreeFixtureNodeDirectoryName(KIND_REGISTRY, env.fixture.root);
      const insideLink = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug(), 0);
      const escapingLink = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug(), 1);
      const outsidePath = join(outsideDir, SPEC_CONTEXT_ESCAPE_TARGET_FILENAME);
      await writeFile(outsidePath, specContextOutsideDocument());
      await symlink(
        join(env.productDir, specFilePath(nodeDirectory, env.fixture.root.slug)),
        join(env.productDir, insideLink),
      );
      await symlink(outsidePath, join(env.productDir, escapingLink));
      await callback(env, { insideLink, nodeTarget: rootedSpecPath(nodeDirectory), escapingLink });
    });
  });
}
