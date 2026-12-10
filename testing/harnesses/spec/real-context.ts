/**
 * The context fixtures in a temporary product directory on the real file system, for level-2 tests.
 *
 * @module harnesses/spec/real-context
 */

import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Config } from "@/config/types";
import { KIND_REGISTRY, SPEC_TREE_CONFIG } from "@/lib/spec-tree";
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
import { GIT_TEST_SUBCOMMANDS, runGit } from "@testing/harnesses/git-test-constants";
import { withSpecTreeEnv } from "@testing/harnesses/spec-tree/spec-tree";
import type { CurrentSpecTreeEnv } from "@testing/harnesses/spec-tree/spec-tree-env";
import {
  arrangeProductlessContextTree,
  arrangeRichContext,
  confirmEmptyContextTree,
  methodologyDeclaredConfig,
  type ProductlessContextTreePaths,
} from "@testing/harnesses/spec/context";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const OUTSIDE_PRODUCT_DIRECTORY_PREFIX = "spx-context-outside-";

/**
 * Makes the product directory a git repository whose index tracks the whole `spx/` tree, so root
 * resolution and tracked-path scoping both run through real git.
 */
export async function trackSpecTreeInGit(env: CurrentSpecTreeEnv): Promise<void> {
  await runGit(env.productDir, [GIT_TEST_SUBCOMMANDS.INIT]);
  await runGit(env.productDir, [GIT_TEST_SUBCOMMANDS.ADD, SPEC_TREE_CONFIG.ROOT_DIRECTORY]);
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

/** Hands the callback a temporary product directory whose `spx/` directory exists and holds nothing. */
export async function withEmptyContextTreeEnv(
  config: Config,
  callback: (env: CurrentSpecTreeEnv) => Promise<void>,
): Promise<void> {
  await withSpecTreeEnv(config, async (env) => {
    await mkdir(join(env.productDir, SPEC_TREE_CONFIG.ROOT_DIRECTORY), { recursive: true });
    await confirmEmptyContextTree(env);
    await callback(env);
  });
}

/** Hands the callback a temporary product directory that holds nodes and a root decision but no product spec. */
export async function withProductlessContextTreeEnv(
  config: Config,
  callback: (env: CurrentSpecTreeEnv, paths: ProductlessContextTreePaths) => Promise<void>,
): Promise<void> {
  await withSpecTreeEnv(config, async (env) => callback(env, await arrangeProductlessContextTree(env)));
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
