import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import type { SpecTreeMethodologyLine } from "@/lib/spec-tree";
import { DEFAULT_ESLINT_CONFIG_FILE } from "@/validation/steps/eslint-contract";
import {
  type LintPolicyDebtCase,
  VALIDATION_LINT_POLICY_DATA,
  type ValidationLintPolicyManifestEntries,
} from "@testing/generators/validation/lint-policy";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import {
  GIT_TEST_CONFIG,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
  type GitTestEnvironmentOverrides,
  readGit,
  runGit,
  runTsxEval,
} from "@testing/harnesses/git-test-constants";
import { runValidationSubprocess, type ValidationCliResult } from "@testing/harnesses/validation/cli";
import { writeValidationProductDeclaration } from "@testing/harnesses/validation/product";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { type FixtureName, HARNESS_TIMEOUT, setupValidationFixture } from "@testing/harnesses/with-validation-env";

const LINT_BOUNDARY_TEMP_PREFIX = "spx-lint-boundary-";

/** The timeout, in milliseconds, a lint subprocess case allows. */
export const LINT_SUBPROCESS_TIMEOUT = HARNESS_TIMEOUT;

export interface SerializedLintPolicyResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface HookGitVariablesObservation {
  readonly policy: SerializedLintPolicyResult;
  readonly outerBranch: string;
  readonly outerUserEmail: string;
  readonly outerUserName: string;
}

export interface SharedLintBoundaryWorkspace {
  readonly fixturePaths: ReadonlyMap<FixtureName, string>;
  readonly outerRepoRoot: string;
  readonly pollutedGitEnvironment: GitTestEnvironmentOverrides;
  readonly hookProductDirs: ReadonlyMap<SpecTreeMethodologyLine, string>;
  readonly configLoadProductDirs: ReadonlyMap<SpecTreeMethodologyLine, string>;
  dispose(): Promise<void>;
}

async function writePolicyManifest(
  productDir: string,
  entries: ValidationLintPolicyManifestEntries,
): Promise<void> {
  const testDebtManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_LINT_DEBT_NODES;
  const testOwnedConstantManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_OWNED_CONSTANT_DEBT_NODES;

  await writeFile(
    join(productDir, testDebtManifest.file),
    JSON.stringify({ [testDebtManifest.key]: entries.testLintDebtNodes }, null, 2),
  );
  await writeFile(
    join(productDir, testOwnedConstantManifest.file),
    JSON.stringify({ [testOwnedConstantManifest.key]: entries.testOwnedConstantDebtNodes ?? [] }, null, 2),
  );
}

async function initializePolicyRepository(
  productDir: string,
  branch: string,
  envOverrides: GitTestEnvironmentOverrides = {},
): Promise<void> {
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.INIT, "--initial-branch", branch], envOverrides);
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CONFIG, "user.email", GIT_TEST_CONFIG.EMAIL], envOverrides);
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CONFIG, "user.name", GIT_TEST_CONFIG.USER_NAME], envOverrides);
}

async function commitAll(
  productDir: string,
  message: string,
  envOverrides: GitTestEnvironmentOverrides = {},
): Promise<void> {
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, "."], envOverrides);
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.COMMIT, "-m", message], envOverrides);
}

function parseSerializedLintPolicyResult(stdout: string): SerializedLintPolicyResult {
  const parsed = JSON.parse(stdout) as Partial<SerializedLintPolicyResult>;
  if (typeof parsed.ok !== "boolean") {
    throw new Error("Lint policy child process returned invalid JSON");
  }
  if (parsed.error !== undefined && typeof parsed.error !== "string") {
    throw new Error("Lint policy child process returned invalid error JSON");
  }
  return parsed.ok ? { ok: true } : { ok: false, error: parsed.error };
}

async function setupOuterRepository(outerRoot: string): Promise<GitTestEnvironmentOverrides> {
  await mkdir(outerRoot, { recursive: true });
  await runGit(outerRoot, [
    GIT_TEST_SUBCOMMANDS.INIT,
    "--initial-branch",
    VALIDATION_LINT_POLICY_DATA.outerRepoBranch,
  ]);
  await runGit(outerRoot, [
    GIT_TEST_SUBCOMMANDS.CONFIG,
    "user.email",
    VALIDATION_LINT_POLICY_DATA.outerRepoUserEmail,
  ]);
  await runGit(outerRoot, [
    GIT_TEST_SUBCOMMANDS.CONFIG,
    "user.name",
    VALIDATION_LINT_POLICY_DATA.outerRepoUserName,
  ]);
  await runGit(outerRoot, [
    GIT_TEST_SUBCOMMANDS.COMMIT,
    GIT_TEST_FLAGS.ALLOW_EMPTY,
    "-m",
    VALIDATION_LINT_POLICY_DATA.commitMessages.outerSentinel,
  ]);
  return {
    GIT_DIR: join(outerRoot, ".git"),
    GIT_WORK_TREE: outerRoot,
  };
}

async function setupHookPolicyProduct(
  productDir: string,
  debtCase: LintPolicyDebtCase,
  pollutedGitEnvironment: GitTestEnvironmentOverrides,
): Promise<void> {
  await mkdir(productDir, { recursive: true });
  await initializePolicyRepository(
    productDir,
    VALIDATION_LINT_POLICY_DATA.baseRefs.LOCAL_MAIN,
    pollutedGitEnvironment,
  );
  await mkdir(join(productDir, debtCase.baseDebtPath), { recursive: true });
  await writePolicyManifest(productDir, { testLintDebtNodes: [debtCase.baseDebtPath] });
  await commitAll(productDir, VALIDATION_LINT_POLICY_DATA.commitMessages.base, pollutedGitEnvironment);
  await runGit(
    productDir,
    [GIT_TEST_SUBCOMMANDS.CHECKOUT, "-b", VALIDATION_LINT_POLICY_DATA.testBranch],
    pollutedGitEnvironment,
  );
  await writeValidationProductDeclaration(productDir, debtCase.line);
}

async function setupConfigLoadProduct(productDir: string, debtCase: LintPolicyDebtCase): Promise<void> {
  await mkdir(productDir, { recursive: true });
  await initializePolicyRepository(productDir, VALIDATION_LINT_POLICY_DATA.baseRefs.LOCAL_MAIN);
  await mkdir(join(productDir, debtCase.baseDebtPath), { recursive: true });
  await writePolicyManifest(productDir, { testLintDebtNodes: [debtCase.baseDebtPath] });
  await commitAll(productDir, VALIDATION_LINT_POLICY_DATA.commitMessages.base);
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, "-b", VALIDATION_LINT_POLICY_DATA.testBranch]);
  await mkdir(join(productDir, debtCase.addedDebtPath), { recursive: true });
  await writePolicyManifest(productDir, {
    testLintDebtNodes: [debtCase.baseDebtPath, debtCase.addedDebtPath],
  });
  await commitAll(productDir, VALIDATION_LINT_POLICY_DATA.commitMessages.addedDebt);
  await writeValidationProductDeclaration(productDir, debtCase.line);
  await writeFile(
    join(productDir, VALIDATION_PIPELINE_DATA.fullTsconfigFile),
    JSON.stringify({ include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern] }),
  );
}

/** Builds one shared temporary workspace holding every lint CLI fixture and policy repository once for an L2 file. */
export async function createSharedLintBoundaryWorkspace(
  fixtures: readonly FixtureName[],
  debtCases: readonly LintPolicyDebtCase[],
): Promise<SharedLintBoundaryWorkspace> {
  const root = await createTempDir(LINT_BOUNDARY_TEMP_PREFIX);
  try {
    const fixturesRoot = join(root, "fixtures");
    const outerRepoRoot = join(root, "outer-repo");
    const pollutedGitEnvironment = await setupOuterRepository(outerRepoRoot);

    const fixturePaths = new Map<FixtureName, string>();
    const hookProductDirs = new Map<SpecTreeMethodologyLine, string>();
    const configLoadProductDirs = new Map<SpecTreeMethodologyLine, string>();

    await Promise.all([
      ...fixtures.map(async (fixture) => {
        const path = await setupValidationFixture(fixture, fixturesRoot);
        fixturePaths.set(fixture, path);
      }),
      ...debtCases.map(async (debtCase) => {
        const hookDir = join(root, "hook-policy", debtCase.line);
        await setupHookPolicyProduct(hookDir, debtCase, pollutedGitEnvironment);
        hookProductDirs.set(debtCase.line, hookDir);
      }),
      ...debtCases.map(async (debtCase) => {
        const configLoadDir = join(root, "config-load", debtCase.line);
        await setupConfigLoadProduct(configLoadDir, debtCase);
        configLoadProductDirs.set(debtCase.line, configLoadDir);
      }),
    ]);

    return {
      fixturePaths,
      outerRepoRoot,
      pollutedGitEnvironment,
      hookProductDirs,
      configLoadProductDirs,
      dispose: () => removeTempDir(root),
    };
  } catch (error) {
    await removeTempDir(root);
    throw error;
  }
}

/** Runs `spx validation lint` as a subprocess inside a pre-built fixture directory in the shared workspace. */
export function observeLintSubprocessInWorkspace(
  workspace: SharedLintBoundaryWorkspace,
  fixture: FixtureName,
): Promise<ValidationCliResult> {
  const productDir = workspace.fixturePaths.get(fixture);
  if (productDir === undefined) throw new Error(`Missing lint fixture directory for ${fixture}`);
  return runValidationSubprocess([validationCliDefinition.subcommands.lint.commandName], {
    cwd: productDir,
    timeout: LINT_SUBPROCESS_TIMEOUT,
  });
}

/** Observes the stdout of importing the repository `eslint.config.ts` from a pre-built product directory. */
export function observeEslintConfigLoadInWorkspace(
  workspace: SharedLintBoundaryWorkspace,
  line: SpecTreeMethodologyLine,
): Promise<string> {
  const productDir = workspace.configLoadProductDirs.get(line);
  if (productDir === undefined) throw new Error(`Missing config-load fixture directory for ${line}`);
  const configUrl = pathToFileURL(join(process.cwd(), DEFAULT_ESLINT_CONFIG_FILE)).href;
  const script = `
    process.chdir(${JSON.stringify(productDir)});
    await import(${JSON.stringify(configUrl)});
    console.log(${JSON.stringify(VALIDATION_LINT_POLICY_DATA.configLoadSuccessMarker)});
  `;
  return runTsxEval(process.cwd(), script);
}

/** Observes the policy run under Git hook variables pointing at the shared outer repository and reads that outer repo afterwards. */
export async function observePolicyUnderHookGitVariablesInWorkspace(
  workspace: SharedLintBoundaryWorkspace,
  line: SpecTreeMethodologyLine,
): Promise<HookGitVariablesObservation> {
  const productDir = workspace.hookProductDirs.get(line);
  if (productDir === undefined) throw new Error(`Missing hook-policy fixture directory for ${line}`);
  const moduleUrl = pathToFileURL(join(process.cwd(), "src/validation/lint-policy.ts")).href;
  const environmentKey = VALIDATION_LINT_POLICY_DATA.productDirEnvironmentKey;
  const script = `
    import { validateLintPolicy } from ${JSON.stringify(moduleUrl)};
    const productDir = process.env.${environmentKey};
    if (productDir === undefined) {
      throw new Error("Missing ${environmentKey}");
    }
    console.log(JSON.stringify(await validateLintPolicy(productDir)));
  `;
  const stdout = await runTsxEval(process.cwd(), script, {
    ...workspace.pollutedGitEnvironment,
    [environmentKey]: productDir,
  });
  const policy = parseSerializedLintPolicyResult(stdout);

  return {
    policy,
    outerBranch: await readGit(workspace.outerRepoRoot, [GIT_TEST_SUBCOMMANDS.BRANCH, GIT_TEST_FLAGS.SHOW_CURRENT]),
    outerUserEmail: await readGit(workspace.outerRepoRoot, [GIT_TEST_SUBCOMMANDS.CONFIG, "--get", "user.email"]),
    outerUserName: await readGit(workspace.outerRepoRoot, [GIT_TEST_SUBCOMMANDS.CONFIG, "--get", "user.name"]),
  };
}
