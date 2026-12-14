import { accessSync, constants, existsSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";

import { execa } from "execa";

import { buildGitTestEnvironment, GIT_TEST_COMMAND, type GitTestEnvironmentOverrides } from "./git-test-vocabulary";

export * from "./git-test-vocabulary";

const TEST_TYPESCRIPT_RUNNER_RELATIVE_PATH = ["node_modules", ".bin", "tsx"] as const;
const TEST_TYPESCRIPT_EXECUTION_ARGS = ["--input-type=module", "--eval"] as const;

let cachedGitExecutable: string | undefined;

function findExecutableOnPath(command: string, pathValue: string | undefined): string {
  if (!pathValue) {
    return command;
  }
  for (const dir of pathValue.split(delimiter)) {
    if (!dir) {
      continue;
    }
    const candidate = join(dir, command);
    try {
      if (statSync(candidate).isFile()) {
        accessSync(candidate, constants.X_OK);
        return candidate;
      }
    } catch {
      // Continue scanning remaining PATH entries.
    }
  }
  return command;
}

/**
 * Resolves `GIT_TEST_COMMAND` once per process against the cleaned default `PATH`,
 * re-resolving when `hasPathOverride` is true or the cached path no longer exists.
 */
export function resolveGitExecutable(
  env: NodeJS.ProcessEnv = buildGitTestEnvironment(),
  hasPathOverride = false,
): string {
  if (hasPathOverride) {
    return findExecutableOnPath(GIT_TEST_COMMAND, env.PATH);
  }
  if (cachedGitExecutable !== undefined && existsSync(cachedGitExecutable)) {
    return cachedGitExecutable;
  }
  const resolved = findExecutableOnPath(GIT_TEST_COMMAND, env.PATH);
  cachedGitExecutable = resolved !== GIT_TEST_COMMAND ? resolved : undefined;
  return resolved;
}

export async function runGit(
  cwd: string,
  args: readonly string[],
  envOverrides: GitTestEnvironmentOverrides = {},
): Promise<void> {
  const env = buildGitTestEnvironment(envOverrides);
  await execa(resolveGitExecutable(env, "PATH" in envOverrides), [...args], {
    cwd,
    env,
    extendEnv: false,
  });
}

export async function readGit(
  cwd: string,
  args: readonly string[],
  envOverrides: GitTestEnvironmentOverrides = {},
): Promise<string> {
  const env = buildGitTestEnvironment(envOverrides);
  const result = await execa(resolveGitExecutable(env, "PATH" in envOverrides), [...args], {
    cwd,
    env,
    extendEnv: false,
  });
  return result.stdout.trim();
}

export async function runTsxEval(
  productDir: string,
  script: string,
  envOverrides: GitTestEnvironmentOverrides = {},
  executionDir: string = productDir,
): Promise<string> {
  // Invoke the tsx binary directly rather than through `pnpm exec`. Under
  // `pnpm exec`, pnpm's dependency verification prints "Already up to date" to
  // stdout (unless an ancestor pnpm process suppresses it), which corrupts the
  // JSON a caller parses from the script's stdout. `productDir` is the product root,
  // where node_modules lives.
  const tsxBinary = join(productDir, ...TEST_TYPESCRIPT_RUNNER_RELATIVE_PATH);
  const result = await execa(tsxBinary, [...TEST_TYPESCRIPT_EXECUTION_ARGS, script], {
    cwd: executionDir,
    env: {
      ...buildGitTestEnvironment(),
      ...envOverrides,
    },
    extendEnv: false,
  });
  return result.stdout.trim();
}

export async function runTsxFile(
  cwd: string,
  scriptPath: string,
  envOverrides: GitTestEnvironmentOverrides = {},
): Promise<void> {
  const tsxBinary = join(cwd, ...TEST_TYPESCRIPT_RUNNER_RELATIVE_PATH);
  await execa(tsxBinary, [scriptPath], {
    cwd,
    env: {
      ...buildGitTestEnvironment(),
      ...envOverrides,
    },
    extendEnv: false,
  });
}
