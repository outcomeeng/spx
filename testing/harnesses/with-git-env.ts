/**
 * Git test environment harness for pre-commit integration tests
 *
 * Creates an isolated git repository with:
 * - Symlinked node_modules from project (fast, no install needed)
 * - Minimal vitest config for spx test
 * - Lefthook pre-commit hook configured
 *
 * Used for Level 2 integration tests that verify real git + lefthook + spx test behavior.
 */
import { execa, type Options as ExecaOptions } from "execa";
import { cp, mkdir, readFile, symlink, writeFile as writeFileFs } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PREPARE_HOOK_ENTRYPOINT } from "@/interfaces/cli/invocation";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import {
  buildGitTestEnvironment,
  GIT_TEST_COMMAND,
  GIT_TEST_CONFIG,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
  resolveGitExecutable,
  runGit,
  runTsxFile,
} from "./git-test-constants";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** Product root resolved from this helper's location. */
const PRODUCT_ROOT = resolve(__dirname, "../..");
const BASELINE_COMMIT_MESSAGE = "baseline fixture";
const RECURSIVE_COPY = { recursive: true } as const;

/**
 * Result from executing a command
 */
export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Context provided to test callback
 */
export interface GitTestEnvContext {
  /** Absolute path to test environment root */
  path: string;

  /**
   * Execute a command in the test environment using a direct argument array.
   * @param command - Command and arguments as an array
   * @param options - Execa options (reject: false to not throw on non-zero exit)
   */
  exec: (
    command: readonly string[],
    options?: { reject?: boolean },
  ) => Promise<ExecResult>;

  /**
   * Write a file relative to test environment root
   * @param relativePath - Path relative to test root
   * @param content - File content
   */
  writeFile: (relativePath: string, content: string) => Promise<void>;
}

type GitEnvExecOptions = { reject?: boolean };

interface ExecaResultLike {
  exitCode?: number;
  stdout?: unknown;
  stderr?: unknown;
}

function toExecResult(result: ExecaResultLike): ExecResult {
  return {
    exitCode: result.exitCode ?? 0,
    stdout: typeof result.stdout === "string" ? result.stdout : "",
    stderr: typeof result.stderr === "string" ? result.stderr : "",
  };
}

function execResultFromError(error: unknown): ExecResult | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const failedProcess = error as ExecaResultLike;
  return typeof failedProcess.exitCode === "number"
    ? toExecResult(failedProcess)
    : undefined;
}

async function copyProductPath(relativePath: string, tempDir: string): Promise<void> {
  await mkdir(join(tempDir, dirname(relativePath)), { recursive: true });
  await cp(join(PRODUCT_ROOT, relativePath), join(tempDir, relativePath), RECURSIVE_COPY);
}

async function runGitEnvCommand(
  tempDir: string,
  command: readonly string[],
  options?: GitEnvExecOptions,
): Promise<ExecResult> {
  const env = buildGitTestEnvironment();
  const execaOpts: ExecaOptions = {
    cwd: tempDir,
    reject: options?.reject ?? true,
    env,
    extendEnv: false,
  };

  try {
    const [program, ...args] = command;
    const executable = program === GIT_TEST_COMMAND ? resolveGitExecutable(env) : program;
    const result = await execa(executable, args, execaOpts);
    return toExecResult(result);
  } catch (error) {
    const result = execResultFromError(error);
    if (result) {
      return result;
    }
    throw error;
  }
}

export interface DisposableGitTestEnvContext extends GitTestEnvContext {
  cleanup: () => Promise<void>;
}

/**
 * Provision an isolated git environment with an explicit `cleanup()` hook so a Level 2 test file
 * can build the fixture once in `beforeAll` and dispose it in `afterAll`.
 */
export async function createGitEnv(): Promise<DisposableGitTestEnvContext> {
  const tempDir = await createTempDir("spx-git-test-");
  try {
    const sourceRootRelativePath = "src";

    // Symlink project config files (ensures tests verify ACTUAL configuration)
    const filesToSymlink = ["node_modules", "lefthook.yml"];
    const filesToCopy = ["package.json", "vitest.config.ts", "tsconfig.json"];

    for (const file of filesToSymlink) {
      await symlink(join(PRODUCT_ROOT, file), join(tempDir, file));
    }
    for (const file of filesToCopy) {
      await writeFileFs(join(tempDir, file), await readFile(join(PRODUCT_ROOT, file)));
    }

    // Copy product source into the fixture so writeFile cannot escape the temp
    // repository through source-directory symlinks while the hook still runs the
    // source CLI path it uses in this product.
    await copyProductPath(sourceRootRelativePath, tempDir);

    // Initialize git repo
    await runGit(tempDir, [GIT_TEST_SUBCOMMANDS.INIT]);
    await runGit(tempDir, [GIT_TEST_SUBCOMMANDS.CONFIG, "user.email", GIT_TEST_CONFIG.EMAIL]);
    await runGit(tempDir, [GIT_TEST_SUBCOMMANDS.CONFIG, "user.name", GIT_TEST_CONFIG.USER_NAME]);
    await runGit(tempDir, [GIT_TEST_SUBCOMMANDS.ADD, "."]);
    await runGit(tempDir, [
      GIT_TEST_SUBCOMMANDS.COMMIT,
      GIT_TEST_FLAGS.COMMIT_MESSAGE,
      BASELINE_COMMIT_MESSAGE,
    ]);

    // Install hooks through the entrypoint that the product prepare script invokes.
    await runTsxFile(tempDir, PREPARE_HOOK_ENTRYPOINT);

    const exec = async (
      command: readonly string[],
      options?: GitEnvExecOptions,
    ): Promise<ExecResult> => {
      return await runGitEnvCommand(tempDir, command, options);
    };

    const writeFile = async (
      relativePath: string,
      content: string,
    ): Promise<void> => {
      const fullPath = join(tempDir, relativePath);
      await mkdir(dirname(fullPath), { recursive: true });
      await writeFileFs(fullPath, content);
    };

    return {
      path: tempDir,
      exec,
      writeFile,
      cleanup: () => removeTempDir(tempDir),
    };
  } catch (error) {
    await removeTempDir(tempDir);
    throw error;
  }
}

/**
 * Execute test with isolated git environment
 *
 * @example
 * await withGitEnv(async ({ path, exec, writeFile }) => {
 *   await writeFile("src/math.ts", "export const add = (a, b) => a + b;");
 *   await writeFile("tests/math.test.ts", `
 *     import { expect, it } from "vitest";
 *     it("passes", () => expect(1).toBe(1));
 *   `);
 *
 *   await exec(["git", "add", "."]);
 *   const result = await exec(["git", "commit", "-m", "test"], { reject: false });
 *   expect(result.exitCode).toBe(0);
 * });
 */
export async function withGitEnv<T>(
  fn: (ctx: GitTestEnvContext) => Promise<T>,
): Promise<T> {
  const ctx = await createGitEnv();
  try {
    return await fn(ctx);
  } finally {
    await ctx.cleanup();
  }
}
