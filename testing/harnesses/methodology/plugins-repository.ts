/**
 * A local git repository shaped like the plugins repository's published
 * `dist/` layout, so a level-2 test of the methodology fetch runs its clone,
 * copy, and record effects against a real repository without the network.
 *
 * The harness owns the temp directory, the repository lifecycle, and the
 * fetch's injected dependencies; it returns locations, the committed revision,
 * and the content it wrote. Every predicate stays in the linked test.
 *
 * @module harnesses/methodology/plugins-repository
 */

import { mkdir, readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { defaultGitDependencies } from "@/lib/git/root";
import {
  compareCodeUnitOrder,
  defaultMethodologyFetchFileSystem,
  METHODOLOGY_RESOURCE_ENCODING,
} from "@/lib/methodology";
import { ERROR_CODE_NOT_FOUND, hasErrorCode } from "@/lib/state-store";
import type { GeneratedPluginsContent } from "@testing/generators/methodology/plugin";
import {
  GIT_TEST_CONFIG,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
  readGit,
  runGit,
} from "@testing/harnesses/git-test-constants";
import {
  type PluginsRepository,
  PUBLISHED_BRANCH,
  publishedPluginFiles,
  writeMigrationAssets,
} from "@testing/harnesses/methodology/in-memory-plugins-repository";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";

const REPOSITORY_TEMP_PREFIX = "spx-plugins-repository-";
const PACKAGE_TEMP_PREFIX = "spx-methodology-package-";
const CLONE_TEMP_PREFIX = "spx-methodology-clone-";
const INITIAL_COMMIT_MESSAGE = "publish plugins";
const UPLOADPACK_ALLOW_FILTER_KEY = "uploadpack.allowFilter";
const UPLOADPACK_ALLOW_FILTER_VALUE = "true";
const HEAD_REVISION = "HEAD";
const INITIAL_BRANCH_FLAG = "--initial-branch";

/** Writes and commits the generated content in the plugins repository's `dist/` layout. */
async function publish(repositoryDir: string, content: GeneratedPluginsContent): Promise<string> {
  await runGit(repositoryDir, [GIT_TEST_SUBCOMMANDS.INIT, INITIAL_BRANCH_FLAG, PUBLISHED_BRANCH]);
  await runGit(repositoryDir, [GIT_TEST_SUBCOMMANDS.CONFIG, GIT_TEST_CONFIG.EMAIL_KEY, GIT_TEST_CONFIG.EMAIL]);
  await runGit(repositoryDir, [GIT_TEST_SUBCOMMANDS.CONFIG, GIT_TEST_CONFIG.USER_NAME_KEY, GIT_TEST_CONFIG.USER_NAME]);
  await runGit(repositoryDir, [
    GIT_TEST_SUBCOMMANDS.CONFIG,
    UPLOADPACK_ALLOW_FILTER_KEY,
    UPLOADPACK_ALLOW_FILTER_VALUE,
  ]);
  for (const [path, text] of publishedPluginFiles(content)) {
    await defaultMethodologyFetchFileSystem.writeFile(join(repositoryDir, path), text);
  }
  await runGit(repositoryDir, [GIT_TEST_SUBCOMMANDS.ADD, GIT_TEST_FLAGS.ALL]);
  await runGit(repositoryDir, [GIT_TEST_SUBCOMMANDS.COMMIT, GIT_TEST_FLAGS.COMMIT_MESSAGE, INITIAL_COMMIT_MESSAGE]);
  return readGit(repositoryDir, [GIT_TEST_SUBCOMMANDS.REV_PARSE, HEAD_REVISION]);
}

async function unlessAbsent<T>(read: Promise<T[]>): Promise<T[]> {
  try {
    return await read;
  } catch (error) {
    if (hasErrorCode(error, ERROR_CODE_NOT_FOUND)) return [];
    throw error;
  }
}

async function readTree(directory: string): Promise<ReadonlyMap<string, string>> {
  const entries = await unlessAbsent(readdir(directory, { recursive: true, withFileTypes: true }));
  const paths = entries.filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)))
    .sort(compareCodeUnitOrder);
  const tree = new Map<string, string>();
  for (const path of paths) tree.set(path, await readFile(join(directory, path), METHODOLOGY_RESOURCE_ENCODING));
  return tree;
}

/**
 * Publishes `content` in a fresh local repository, hands the callback the
 * repository, an empty package root, and fetch dependencies whose clone
 * directory lives under the harness temp root, and removes everything after.
 */
export async function withPluginsRepository<T>(
  content: GeneratedPluginsContent,
  callback: (repository: PluginsRepository) => Promise<T>,
): Promise<T> {
  const repositoryDir = await createTempDir(REPOSITORY_TEMP_PREFIX);
  const packageRoot = await createTempDir(PACKAGE_TEMP_PREFIX);
  const cloneRoot = await createTempDir(CLONE_TEMP_PREFIX);
  let cloneCount = 0;
  try {
    const revision = await publish(repositoryDir, content);
    return await callback({
      repositoryDir,
      revision,
      branch: PUBLISHED_BRANCH,
      content,
      packageRoot,
      seedMigration: (line) => writeMigrationAssets(defaultMethodologyFetchFileSystem, packageRoot, line),
      dependencies: {
        git: defaultGitDependencies,
        fs: defaultMethodologyFetchFileSystem,
        createCloneDir: async () => {
          cloneCount += 1;
          const cloneDir = join(cloneRoot, String(cloneCount));
          await mkdir(cloneDir, { recursive: true });
          return cloneDir;
        },
      },
      listDirectory: async (directory) => (await unlessAbsent(readdir(directory))).sort(compareCodeUnitOrder),
      readTree,
    });
  } finally {
    await removeTempDir(cloneRoot);
    await removeTempDir(packageRoot);
    await removeTempDir(repositoryDir);
  }
}
