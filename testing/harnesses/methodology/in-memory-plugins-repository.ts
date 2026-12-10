/**
 * A plugins repository held in memory for level-1 tests of the methodology fetch: a package root
 * in an in-memory file system, and scripted git answers whose checkout places the published
 * `dist/` files in the clone directory.
 *
 * The harness owns the published files and the fetch's injected dependencies; it returns
 * locations, the revision, and the content it published. Every predicate stays in the linked test.
 *
 * @module harnesses/methodology/in-memory-plugins-repository
 */

import { dirname, join, sep } from "node:path";

import { GIT_ROOT_COMMAND, type GitDependencies } from "@/lib/git/root";
import {
  compareCodeUnitOrder,
  FETCH_CODING_AGENTS,
  INSTRUCTION_TEMPLATE_RELATIVE_PATH,
  METHODOLOGY_CODING_AGENTS,
  type MethodologyFetchDependencies,
  type MethodologyFetchFileSystem,
  methodologyMigrationDir,
  type MethodologySourceMigration,
  type MethodologySourceRecord,
  MIGRATION_ENTRY_FILE_NAME,
  PLUGIN_MANIFEST_FIELDS,
  UNDERSTAND_SKILL_RELATIVE_DIR,
} from "@/lib/methodology";
import { ERROR_CODE_NOT_FOUND } from "@/lib/state-store";
import {
  type GeneratedPluginContent,
  type GeneratedPluginsContent,
  instructionTemplateText,
} from "@testing/generators/methodology/plugin";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryCommitSha } from "@testing/generators/session/handoff-base";
import { GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-vocabulary";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

/** The branch a harness publishes on, the name a fetch may pass as its revision. */
export const PUBLISHED_BRANCH = "main";

const REPOSITORY_DIR = "/in-memory-plugins";
const PACKAGE_ROOT = "/in-memory-package";
const CLONE_ROOT = "/in-memory-clones";
const GIT_SUCCESS_EXIT_CODE = 0;
/** The options of the sparse, blobless clone the fetch decides on. */
const SPARSE_CLONE = {
  NO_CHECKOUT: "--no-checkout",
  BLOBLESS_FILTER: "--filter=blob:none",
  SPARSE_CHECKOUT: "sparse-checkout",
  SET: "set",
  NO_CONE: "--no-cone",
} as const;

const MIGRATION_INSTRUCTIONS_FILE_NAME = "instructions.md";
const MIGRATION_ENTRY_TEXT = `Start with ${MIGRATION_INSTRUCTIONS_FILE_NAME}.\n`;
const MIGRATION_INSTRUCTIONS_TEXT = "Migrate the product.\n";

/** A published plugins repository: where it lives, the revision it holds, and what it carries. */
export interface PluginsRepository {
  /** Absolute path of the repository working tree; usable as a clone URL. */
  readonly repositoryDir: string;
  /** Full commit SHA of the published revision. */
  readonly revision: string;
  /** The branch holding the published revision. */
  readonly branch: string;
  readonly content: GeneratedPluginsContent;
  /** Absolute path of an empty directory standing in for spx's package root. */
  readonly packageRoot: string;
  /**
   * Writes an entry and one instruction file for every coding agent under the
   * package root's `migration/{line}/{coding-agent}/` directories, standing in
   * for the spx-owned assets a shipped line carries beside its tree.
   */
  seedMigration(line: string): Promise<void>;
  /** The dependencies a fetch into the package root runs with. */
  readonly dependencies: MethodologyFetchDependencies;
  /** The names directly below the directory, in code-unit order; an absent directory reads as empty. */
  listDirectory(directory: string): Promise<readonly string[]>;
  /** Every file below the directory by its relative path, in code-unit order; an absent directory reads as empty. */
  readTree(directory: string): Promise<ReadonlyMap<string, string>>;
}

function pluginManifestText(agentContent: GeneratedPluginContent): string {
  const methodology = agentContent.provides === undefined
    ? {}
    : {
      [PLUGIN_MANIFEST_FIELDS.METHODOLOGY]: {
        [PLUGIN_MANIFEST_FIELDS.PROVIDES]: agentContent.provides,
        ...(agentContent.supports === undefined ? {} : { [PLUGIN_MANIFEST_FIELDS.SUPPORTS]: agentContent.supports }),
      },
    };
  return `${
    JSON.stringify(
      {
        [PLUGIN_MANIFEST_FIELDS.NAME]: agentContent.pluginName,
        [PLUGIN_MANIFEST_FIELDS.VERSION]: agentContent.pluginVersion,
        ...methodology,
      },
      null,
      2,
    )
  }\n`;
}

/** The files the content publishes, by their path in the plugins repository's `dist/` layout. */
export function publishedPluginFiles(content: GeneratedPluginsContent): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  for (const [agent, layout] of Object.entries(FETCH_CODING_AGENTS)) {
    const agentContent = content.agents.get(agent);
    if (agentContent === undefined) continue;
    files.set(join(layout.distRelativeDir, layout.pluginManifestRelativePath), pluginManifestText(agentContent));
    files.set(
      join(layout.distRelativeDir, INSTRUCTION_TEMPLATE_RELATIVE_PATH),
      agentContent.templateText ?? instructionTemplateText(agentContent.templateVersion),
    );
    for (const [relativePath, text] of agentContent.skillFiles) {
      files.set(join(layout.distRelativeDir, UNDERSTAND_SKILL_RELATIVE_DIR, relativePath), text);
    }
  }
  return files;
}

/** Writes each coding agent's migration entry and instructions for the line into the package root. */
export async function writeMigrationAssets(
  fs: MethodologyFetchFileSystem,
  packageRoot: string,
  line: string,
): Promise<void> {
  for (const agent of Object.keys(FETCH_CODING_AGENTS)) {
    const directory = methodologyMigrationDir(packageRoot, line, agent);
    if (!directory.ok) throw new Error(directory.error);
    await fs.writeFile(join(directory.value, MIGRATION_ENTRY_FILE_NAME), MIGRATION_ENTRY_TEXT);
    await fs.writeFile(join(directory.value, MIGRATION_INSTRUCTIONS_FILE_NAME), MIGRATION_INSTRUCTIONS_TEXT);
  }
}

/** The files below the directory, by their path relative to it. */
function filesBelow(files: ReadonlyMap<string, string>, directory: string): readonly (readonly [string, string])[] {
  const prefix = `${directory}${sep}`;
  return [...files]
    .filter(([path]) => path.startsWith(prefix))
    .map(([path, text]) => [path.slice(prefix.length), text] as const)
    .sort(([left], [right]) => compareCodeUnitOrder(left, right));
}

/** A file system over the map, in which a directory exists while it holds a file. */
function createPackageFileSystem(files: Map<string, string>): MethodologyFetchFileSystem {
  const requireFound = <T>(value: T | undefined, operation: string, path: string): T => {
    if (value !== undefined) return value;
    throw Object.assign(new Error(`${ERROR_CODE_NOT_FOUND}: ${operation} '${path}'`), { code: ERROR_CODE_NOT_FOUND });
  };
  return {
    isFile: async (path) => files.has(path),
    listFiles: async (directory) =>
      filesBelow(files, directory).map(([path]) => path).filter((path) => dirname(path) === "."),
    readFile: async (path) => requireFound(files.get(path), "open", path),
    removeTree: async (path) => {
      for (const [below] of filesBelow(files, path)) files.delete(join(path, below));
      files.delete(path);
    },
    copyTree: async (from, to) => {
      const copied = filesBelow(files, from);
      requireFound(copied.at(0), "cp", from);
      for (const [below, text] of copied) files.set(join(to, below), text);
    },
    writeFile: async (path, text) => {
      files.set(path, text);
    },
  };
}

/** Git that answers the fetch's clone of the published revision, its checkout placing the published files. */
function scriptPublishedRepository(
  published: ReadonlyMap<string, string>,
  revision: string,
  files: Map<string, string>,
): GitDependencies {
  const succeed = (args: readonly string[], stdout = "") => ({
    args,
    exitCode: GIT_SUCCESS_EXIT_CODE,
    stdout,
    stderr: "",
  });
  const checkouts = [revision, PUBLISHED_BRANCH].map((name) => [
    GIT_TEST_SUBCOMMANDS.CHECKOUT,
    GIT_ROOT_COMMAND.END_OF_OPTIONS,
    name,
  ]);
  return {
    async execa(command, args, options) {
      const runner = createRecordingGitRunner({
        commands: [
          succeed([
            GIT_TEST_SUBCOMMANDS.CLONE,
            SPARSE_CLONE.NO_CHECKOUT,
            SPARSE_CLONE.BLOBLESS_FILTER,
            REPOSITORY_DIR,
            ...args.slice(-1),
          ]),
          succeed([
            SPARSE_CLONE.SPARSE_CHECKOUT,
            SPARSE_CLONE.SET,
            SPARSE_CLONE.NO_CONE,
            ...METHODOLOGY_CODING_AGENTS.map((agent) => `/${FETCH_CODING_AGENTS[agent].distRelativeDir}/`),
          ]),
          ...checkouts.map((checkout) => succeed(checkout)),
          succeed([GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD], revision),
        ],
      });
      const answer = await runner.execa(command, args, options);
      if (args.at(0) === GIT_TEST_SUBCOMMANDS.CHECKOUT && options?.cwd !== undefined) {
        for (const [path, text] of published) files.set(join(options.cwd, path), text);
      }
      return answer;
    },
  };
}

/**
 * Publishes `content` in memory at the revision and hands the callback the repository, an empty
 * package root, and the fetch dependencies that reach both.
 */
export async function withInMemoryPluginsRepository<T>(
  content: GeneratedPluginsContent,
  callback: (repository: PluginsRepository) => Promise<T>,
  revision: string = sampleGeneratedValue(arbitraryCommitSha()),
): Promise<T> {
  const files = new Map<string, string>();
  const fs = createPackageFileSystem(files);
  let cloneCount = 0;
  return callback({
    repositoryDir: REPOSITORY_DIR,
    revision,
    branch: PUBLISHED_BRANCH,
    content,
    packageRoot: PACKAGE_ROOT,
    seedMigration: (line) => writeMigrationAssets(fs, PACKAGE_ROOT, line),
    dependencies: {
      git: scriptPublishedRepository(publishedPluginFiles(content), revision, files),
      fs,
      createCloneDir: async () => {
        cloneCount += 1;
        return join(CLONE_ROOT, String(cloneCount));
      },
    },
    listDirectory: async (directory) => [
      ...new Set(filesBelow(files, directory).map(([path]) => path.slice(0, `${path}${sep}`.indexOf(sep)))),
    ],
    readTree: async (directory) => new Map(filesBelow(files, directory)),
  });
}

/** The record with one coding agent's migration lists replaced; every other field and agent unchanged. */
export function recordWithMigration(
  record: MethodologySourceRecord,
  codingAgent: string,
  migration: MethodologySourceMigration,
): MethodologySourceRecord {
  return {
    ...record,
    plugins: { ...record.plugins, [codingAgent]: { ...record.plugins[codingAgent], migration } },
  };
}
