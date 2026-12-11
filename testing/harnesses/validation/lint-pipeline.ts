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
import { withTempDir } from "@testing/harnesses/with-temp-dir";
import { type FixtureName, HARNESS_TIMEOUT, withValidationEnv } from "@testing/harnesses/with-validation-env";

const LINT_POLICY_TEMP_PREFIX = "spx-lint-policy-";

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

/** Runs `spx validation lint` as a subprocess inside a copy of the named fixture product and returns its observed result. */
export async function observeLintSubprocess(fixture: FixtureName): Promise<ValidationCliResult> {
  let observed: ValidationCliResult | undefined;
  await withValidationEnv({ fixture }, async ({ path }) => {
    observed = await runValidationSubprocess([validationCliDefinition.subcommands.lint.commandName], {
      cwd: path,
      timeout: LINT_SUBPROCESS_TIMEOUT,
    });
  });
  if (observed === undefined) throw new Error("The lint subprocess produced no result");
  return observed;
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

async function validateLintPolicyInChildProcess(
  productDir: string,
  line: SpecTreeMethodologyLine,
  envOverrides: GitTestEnvironmentOverrides,
): Promise<SerializedLintPolicyResult> {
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
  await writeValidationProductDeclaration(productDir, line);
  const stdout = await runTsxEval(process.cwd(), script, {
    ...envOverrides,
    [environmentKey]: productDir,
  });
  return parseSerializedLintPolicyResult(stdout);
}

/** Observes the stdout of importing the repository `eslint.config.ts` from a product whose branch adds manifest debt. */
export function observeEslintConfigLoad(debtCase: LintPolicyDebtCase): Promise<string> {
  return withTempDir(LINT_POLICY_TEMP_PREFIX, async (productDir) => {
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
    const configUrl = pathToFileURL(join(process.cwd(), DEFAULT_ESLINT_CONFIG_FILE)).href;
    const script = `
      process.chdir(${JSON.stringify(productDir)});
      await import(${JSON.stringify(configUrl)});
      console.log(${JSON.stringify(VALIDATION_LINT_POLICY_DATA.configLoadSuccessMarker)});
    `;

    return runTsxEval(process.cwd(), script);
  });
}

/** Observes the policy run under Git hook variables that point at an outer repository, and that repository's state afterwards. */
export function observePolicyUnderHookGitVariables(debtCase: LintPolicyDebtCase): Promise<HookGitVariablesObservation> {
  return withTempDir(LINT_POLICY_TEMP_PREFIX, async (outerRoot) => {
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
    const pollutedGitEnvironment = {
      GIT_DIR: join(outerRoot, ".git"),
      GIT_WORK_TREE: outerRoot,
    };

    let policy: SerializedLintPolicyResult | undefined;
    await withTempDir(LINT_POLICY_TEMP_PREFIX, async (productDir) => {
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

      policy = await validateLintPolicyInChildProcess(productDir, debtCase.line, pollutedGitEnvironment);
    });
    if (policy === undefined) throw new Error("Lint policy child process did not run");

    return {
      policy,
      outerBranch: await readGit(outerRoot, [GIT_TEST_SUBCOMMANDS.BRANCH, GIT_TEST_FLAGS.SHOW_CURRENT]),
      outerUserEmail: await readGit(outerRoot, [GIT_TEST_SUBCOMMANDS.CONFIG, "--get", "user.email"]),
      outerUserName: await readGit(outerRoot, [GIT_TEST_SUBCOMMANDS.CONFIG, "--get", "user.name"]),
    };
  });
}
