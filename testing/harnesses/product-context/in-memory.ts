import { join, relative, resolve, sep } from "node:path";

import { productionRegistry } from "@/config/registry";
import { CONFIG_CLI, createConfigDomain } from "@/interfaces/cli/config";
import { SPX_GLOBAL_OPTIONS } from "@/interfaces/cli/product-context";
import { GIT_SHOW_TOPLEVEL_ARGS } from "@/lib/git/root";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import type {
  GeneratedProductContextCase,
  RedirectedProductContextCommand,
} from "@testing/generators/config/product-context";
import { readConfigFileInTree, resolveConfigInTree, writeConfigFile } from "@testing/harnesses/config/in-memory-config";
import { resolveProductDirThrough, worktreeRootState } from "@testing/harnesses/config/root-resolution";
import { type ProductContextCliRun, runProductContextCli } from "@testing/harnesses/product-context/cli";
import { PROPERTY_CLASSIFICATION, propertyTestEnvelopeTimeoutMs } from "@testing/harnesses/property/property";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

const GIT_NOT_A_REPOSITORY_EXIT_CODE = 128;

export const IN_MEMORY_PRODUCT_CONTEXT_CLASSIFICATION = PROPERTY_CLASSIFICATION.SMALL_L1;

export const IN_MEMORY_PRODUCT_CONTEXT_TEST_OPTIONS = {
  timeout: propertyTestEnvelopeTimeoutMs(IN_MEMORY_PRODUCT_CONTEXT_CLASSIFICATION),
} as const;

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

export async function observeConfigProductContextMappingInMemory(
  command: RedirectedProductContextCommand,
  scenario: GeneratedProductContextCase,
): Promise<{
  readonly productDir: string;
  readonly direct: ProductContextCliRun;
  readonly redirected: ProductContextCliRun;
}> {
  const tree = createInMemoryFileTree();
  const baseDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const productDir = join(baseDir, scenario.target.productDirectory);
  const nestedProductDir = join(productDir, scenario.target.nestedDirectory);
  const callerRoot = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const callerDir = join(callerRoot, scenario.caller.productDirectory, scenario.caller.nestedDirectory);
  tree.writeDirectory(nestedProductDir);
  tree.writeDirectory(callerDir);
  await writeConfigFile(tree, productDir, scenario.testing.config);

  const domains = [inMemoryConfigDomain(tree)];
  const resolveProductDir = (cwd: string) => {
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

  const direct = await runProductContextCli(command.args, {
    processCwd: nestedProductDir,
    domains,
    resolveProductDir,
  });
  const redirected = await runProductContextCli(
    [command.directoryOption, nestedProductDir, ...command.args],
    {
      processCwd: callerDir,
      domains,
      resolveProductDir,
    },
  );
  return { productDir, direct, redirected };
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
