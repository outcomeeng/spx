import { join, relative, resolve, sep } from "node:path";

import { TYPESCRIPT_TOOL_DISCOVERY, typescriptCommand } from "@/commands/validation/typescript";
import { productionRegistry } from "@/config/registry";
import { SESSION_STATUSES } from "@/domains/session/types";
import { CONFIG_CLI, createConfigDomain } from "@/interfaces/cli/config";
import { SPX_GLOBAL_OPTIONS } from "@/interfaces/cli/product-context";
import { createSessionDomain } from "@/interfaces/cli/session";
import { createValidationDomain } from "@/interfaces/cli/validation";
import { GIT_COMMON_DIR_ARGS, GIT_DIR_BASENAME, GIT_SHOW_TOPLEVEL_ARGS, type GitDependencies } from "@/lib/git/root";
import { sessionsScopeDir } from "@/lib/state-store";
import { type ScopeDeps, TSCONFIG_FILES } from "@/validation/config/scope";
import { detectTypeScript, TOOL_DISCOVERY } from "@/validation/discovery/index";
import { validateTypeScript } from "@/validation/steps/typescript";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import type {
  GeneratedProductContextCase,
  RedirectedProductContextCommand,
} from "@testing/generators/config/product-context";
import { readConfigFileInTree, resolveConfigInTree, writeConfigFile } from "@testing/harnesses/config/in-memory-config";
import { resolveProductDirThrough, worktreeRootState } from "@testing/harnesses/config/root-resolution";
import { type ProductContextCliRun, runProductContextCli } from "@testing/harnesses/product-context/cli";
import { PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import { createSessionStore } from "@testing/harnesses/session/harness";
import { createInMemorySessionFileSystem } from "@testing/harnesses/session/in-memory-file-system";
import { createInMemoryFileTree, type InMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";

const GIT_NOT_A_REPOSITORY_EXIT_CODE = 128;

export const IN_MEMORY_PRODUCT_CONTEXT_CLASSIFICATION = PROPERTY_CLASSIFICATION.SMALL_L1;

function isInsideDir(root: string, candidate: string): boolean {
  const rel = relative(root, resolve(candidate));
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith(sep));
}

function inMemoryConfigDomain(tree: ReturnType<typeof createInMemoryFileTree>) {
  const resolveTree = resolveConfigInTree(tree);
  return createConfigDomain({
    resolveConfig: (productDir) => resolveTree(productDir, productionRegistry),
    readProductConfigFile: readConfigFileInTree(tree),
  });
}

export async function observeDirtyCallerProductContextInMemory(scenario: GeneratedProductContextCase): Promise<{
  readonly productDir: string;
  readonly result: ProductContextCliRun;
}> {
  const tree = createInMemoryFileTree();
  const callerRoot = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const callerDir = join(callerRoot, scenario.caller.productDirectory, scenario.caller.nestedDirectory);
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  await tree.writeText(join(callerDir, scenario.source.filename), scenario.source.contents);
  await writeConfigFile(tree, productDir, scenario.testing.config);

  const result = await runProductContextCli(
    [
      SPX_GLOBAL_OPTIONS.directory.short,
      productDir,
      CONFIG_CLI.commandName,
      CONFIG_CLI.commands.show,
      CONFIG_CLI.flags.json,
    ],
    {
      processCwd: callerDir,
      domains: [inMemoryConfigDomain(tree)],
      resolveProductDir: (cwd) => {
        const root = isInsideDir(productDir, cwd) ? productDir : callerDir;
        return resolveProductDirThrough(createRecordingGitRunner(worktreeRootState(root)), cwd);
      },
    },
  );
  return { productDir, result };
}

interface RedirectedDirectories {
  readonly productDir: string;
  readonly nestedProductDir: string;
  readonly callerDir: string;
}

function createRedirectedDirectories(scenario: GeneratedProductContextCase): RedirectedDirectories {
  const baseDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const productDir = join(baseDir, scenario.target.productDirectory);
  const nestedProductDir = join(productDir, scenario.target.nestedDirectory);
  const callerRoot = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const callerDir = join(callerRoot, scenario.caller.productDirectory, scenario.caller.nestedDirectory);
  return { productDir, nestedProductDir, callerDir };
}

async function runRedirectedMappingPair(
  command: RedirectedProductContextCommand,
  dirs: RedirectedDirectories,
  domains: readonly ReturnType<typeof createConfigDomain>[],
): Promise<{
  readonly productDir: string;
  readonly direct: ProductContextCliRun;
  readonly redirected: ProductContextCliRun;
}> {
  const resolveProductDir = productDirResolverForTarget(dirs.productDir);
  const direct = await runProductContextCli(command.args, {
    processCwd: dirs.nestedProductDir,
    domains,
    resolveProductDir,
  });
  const redirected = await runProductContextCli(
    [command.directoryOption, dirs.nestedProductDir, ...command.args],
    {
      processCwd: dirs.callerDir,
      domains,
      resolveProductDir,
    },
  );
  return { productDir: dirs.productDir, direct, redirected };
}

export async function observeConfigProductContextMappingInMemory(
  command: RedirectedProductContextCommand,
  scenario: GeneratedProductContextCase,
): Promise<{
  readonly productDir: string;
  readonly direct: ProductContextCliRun;
  readonly redirected: ProductContextCliRun;
}> {
  const tree = createInMemoryFileTree();
  const dirs = createRedirectedDirectories(scenario);
  tree.writeDirectory(dirs.nestedProductDir);
  tree.writeDirectory(dirs.callerDir);
  await writeConfigFile(tree, dirs.productDir, scenario.testing.config);
  return runRedirectedMappingPair(command, dirs, [inMemoryConfigDomain(tree)]);
}

export async function observeAbsentProductContextInMemory(
  args: readonly string[],
  scenario: GeneratedProductContextCase,
): Promise<{
  readonly processDir: string;
  readonly result: ProductContextCliRun;
}> {
  const tree = createInMemoryFileTree();
  const root = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const processDir = join(root, scenario.caller.productDirectory, scenario.caller.nestedDirectory);
  tree.writeDirectory(processDir);

  const result = await runProductContextCli(args, {
    processCwd: processDir,
    domains: [inMemoryConfigDomain(tree)],
    resolveProductDir: (cwd) =>
      resolveProductDirThrough(
        createRecordingGitRunner({
          commands: [{
            args: [...GIT_SHOW_TOPLEVEL_ARGS],
            exitCode: GIT_NOT_A_REPOSITORY_EXIT_CODE,
            stdout: "",
            stderr: "",
          }],
        }),
        cwd,
      ),
  });
  return { processDir, result };
}

function productDirResolverForTarget(productDir: string) {
  return (cwd: string) => {
    if (isInsideDir(productDir, cwd)) {
      return resolveProductDirThrough(createRecordingGitRunner(worktreeRootState(productDir)), cwd);
    }
    return resolveProductDirThrough(
      createRecordingGitRunner({
        commands: [{
          args: [...GIT_SHOW_TOPLEVEL_ARGS],
          exitCode: GIT_NOT_A_REPOSITORY_EXIT_CODE,
          stdout: "",
          stderr: "",
        }],
      }),
      cwd,
    );
  };
}

function inMemoryValidationDomain(tree: InMemoryFileTree, existingDirs: ReadonlySet<string>) {
  const pathExists = (candidate: string): boolean => {
    if (existingDirs.has(candidate)) return true;
    try {
      tree.readTextSync(candidate);
      return true;
    } catch {
      return false;
    }
  };
  const scopeDeps: ScopeDeps = {
    existsSync: (candidate) => pathExists(String(candidate)),
    readFileSync:
      ((candidate: unknown) => tree.readTextSync(String(candidate))) as unknown as ScopeDeps["readFileSync"],
    readdirSync: () => [],
  };
  return createValidationDomain({
    resolveCanonicalPath: (candidate) => (pathExists(candidate) ? candidate : undefined),
    commandHandlers: {
      typescript: (options) =>
        typescriptCommand(options, {
          detectTypeScript: (dir) => detectTypeScript(dir, { existsSync: (candidate) => pathExists(candidate) }),
          discoverTool: async (tool, opts) => ({
            found: true,
            location: {
              tool,
              path: join(opts?.productDir ?? "", ...TYPESCRIPT_TOOL_DISCOVERY.PRODUCT_EXECUTABLE_SEGMENTS),
              source: TOOL_DISCOVERY.SOURCES.PROJECT,
            },
          }),
          validateTypeScript: (tsOptions, tsDeps) =>
            validateTypeScript(tsOptions, {
              ...tsDeps,
              runner: new RecordingSpawnOptionsRunner({
                closeCodes: [0],
                script: { endStreams: true, settleOnImmediate: true },
              }),
            }),
          files: tree,
          scopeDeps,
        }),
    },
  });
}

function inMemorySessionGitDeps(productDir: string): GitDependencies {
  const commonDir = join(productDir, GIT_DIR_BASENAME);
  return {
    execa: async (_command, args, options) => {
      const cwd = options?.cwd ?? "";
      const runner = isInsideDir(productDir, cwd)
        ? createRecordingGitRunner({
          commands: [
            { args: [...GIT_SHOW_TOPLEVEL_ARGS], exitCode: 0, stdout: `${productDir}\n`, stderr: "" },
            { args: [...GIT_COMMON_DIR_ARGS], exitCode: 0, stdout: `${commonDir}\n`, stderr: "" },
          ],
        })
        : createRecordingGitRunner({
          commands: [
            { args: [...GIT_SHOW_TOPLEVEL_ARGS], exitCode: GIT_NOT_A_REPOSITORY_EXIT_CODE, stdout: "", stderr: "" },
            { args: [...GIT_COMMON_DIR_ARGS], exitCode: GIT_NOT_A_REPOSITORY_EXIT_CODE, stdout: "", stderr: "" },
          ],
        });
      return runner.execa(_command, args, options);
    },
  };
}

export async function observeValidationProductContextMappingInMemory(
  command: RedirectedProductContextCommand,
  scenario: GeneratedProductContextCase,
): Promise<{
  readonly productDir: string;
  readonly direct: ProductContextCliRun;
  readonly redirected: ProductContextCliRun;
}> {
  const tree = createInMemoryFileTree();
  const dirs = createRedirectedDirectories(scenario);
  tree.writeDirectory(dirs.nestedProductDir);
  tree.writeDirectory(dirs.callerDir);
  await writeConfigFile(tree, dirs.productDir, scenario.testing.config);
  await tree.writeText(join(dirs.productDir, scenario.source.filename), scenario.source.contents);
  await tree.writeText(
    join(dirs.productDir, TSCONFIG_FILES.full),
    JSON.stringify({ compilerOptions: { noEmit: true, strict: true }, files: [scenario.source.filename] }),
  );
  await tree.writeText(join(dirs.callerDir, scenario.source.filename), scenario.source.contents);

  const existingDirs = new Set([dirs.productDir, dirs.nestedProductDir, dirs.callerDir]);
  return runRedirectedMappingPair(command, dirs, [inMemoryValidationDomain(tree, existingDirs)]);
}

export async function observeSessionProductContextMappingInMemory(
  command: RedirectedProductContextCommand,
  scenario: GeneratedProductContextCase,
): Promise<{
  readonly productDir: string;
  readonly direct: ProductContextCliRun;
  readonly redirected: ProductContextCliRun;
}> {
  const dirs = createRedirectedDirectories(scenario);
  const fs = createInMemorySessionFileSystem();
  const store = await createSessionStore(sessionsScopeDir(dirs.productDir), fs);
  await store.writeSession(SESSION_STATUSES[0], scenario.sessionId);

  return runRedirectedMappingPair(command, dirs, [
    createSessionDomain({ fs, gitDeps: inMemorySessionGitDeps(dirs.productDir) }),
  ]);
}
