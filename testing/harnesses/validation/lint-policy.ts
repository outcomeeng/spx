import { join } from "node:path";

import { lintCommand } from "@/commands/validation/lint";
import { VALIDATION_STAGE_DISPLAY_NAMES } from "@/commands/validation/messages";
import { resolveConfig } from "@/config";
import { METHODOLOGY_CONFIG_FIELDS, METHODOLOGY_SECTION } from "@/config/methodology";
import { SPEC_TREE_CONFIG, type SpecTreeMethodologyLine } from "@/lib/spec-tree";
import { detectTypeScript } from "@/validation/discovery";
import { TOOL_DISCOVERY } from "@/validation/discovery/constants";
import { type LintPolicyDeps, type LintPolicyResult, validateLintPolicy } from "@/validation/lint-policy";
import { validateESLint } from "@/validation/steps/eslint";
import { DEFAULT_ESLINT_CONFIG_FILE } from "@/validation/steps/eslint-contract";
import {
  type LintPolicyDebtCase,
  VALIDATION_LINT_POLICY_DATA,
  type ValidationLintPolicyManifestEntries,
} from "@testing/generators/validation/lint-policy";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { type LiteralFixtureEnv, withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import { createInMemoryLintPolicyDeps } from "@testing/harnesses/validation/lint-args-compliance";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";

const BASELINE_COMMIT_SHA = "base000000000000000000000000000000000001";

function methodologyConfigFor(line?: SpecTreeMethodologyLine): Record<string, unknown> {
  return line === undefined
    ? {}
    : { [METHODOLOGY_SECTION]: { [METHODOLOGY_CONFIG_FIELDS.VERSION]: line } };
}

async function writePolicyManifest(
  env: LiteralFixtureEnv,
  entries: ValidationLintPolicyManifestEntries,
): Promise<void> {
  const testDebtManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_LINT_DEBT_NODES;
  const testOwnedConstantManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_OWNED_CONSTANT_DEBT_NODES;

  await env.writeRaw(
    testDebtManifest.file,
    JSON.stringify({ [testDebtManifest.key]: entries.testLintDebtNodes }, null, 2),
  );
  await env.writeRaw(
    testOwnedConstantManifest.file,
    JSON.stringify({ [testOwnedConstantManifest.key]: entries.testOwnedConstantDebtNodes ?? [] }, null, 2),
  );
}

function scriptedBaselineGit(
  baselineFiles: Readonly<Record<string, string>>,
  hasBaseline = true,
): NonNullable<LintPolicyDeps["execGitSync"]> {
  return (args) => {
    if (args[0] === "rev-parse") {
      throw new Error("not a merge commit");
    }
    if (args[0] === "merge-base") {
      if (hasBaseline && args[2] === VALIDATION_LINT_POLICY_DATA.baseRefs.LOCAL_MAIN) {
        return `${BASELINE_COMMIT_SHA}\n`;
      }
      throw new Error("no merge-base");
    }
    if (args[0] === "show") {
      const spec = args[1] ?? "";
      const colonIdx = spec.indexOf(":");
      const filePath = colonIdx >= 0 ? spec.slice(colonIdx + 1) : spec;
      if (Object.hasOwn(baselineFiles, filePath)) return baselineFiles[filePath];
      throw new Error(`not found: ${spec}`);
    }
    throw new Error(`unexpected git args: ${args.join(" ")}`);
  };
}

/** Observes the lint policy of a product that holds a spec tree node and neither debt manifest. */
export function observePolicyWithoutManifests(debtCase: LintPolicyDebtCase): Promise<LintPolicyResult> {
  return observeLintPolicyOfProduct({
    declaredLine: debtCase.line,
    nodeDirectories: [debtCase.baseDebtPath.slice(`${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/`.length)],
  });
}

/** Observes the lint policy of a product, outside any Git repository, whose manifests list its existing debt node. */
export function observePolicyWithExistingDebt(debtCase: LintPolicyDebtCase): Promise<LintPolicyResult> {
  return withLiteralFixtureEnv(methodologyConfigFor(debtCase.line), async (env) => {
    await env.writeRaw(join(debtCase.baseDebtPath, ".keep"), "");
    await writePolicyManifest(env, { testLintDebtNodes: [debtCase.baseDebtPath] });
    return validateLintPolicy(env.productDir, createInMemoryLintPolicyDeps(env));
  });
}

export interface BranchAdditionObservation {
  readonly policy: LintPolicyResult;
  readonly command: { readonly exitCode: number; readonly output: string };
}

/** Observes the policy and the `spx validation lint` command output for a branch whose manifest lists a node the base branch lacks. */
export function observeBranchAddition(debtCase: LintPolicyDebtCase): Promise<BranchAdditionObservation> {
  return withLiteralFixtureEnv(methodologyConfigFor(debtCase.line), async (env) => {
    const testDebtManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_LINT_DEBT_NODES;
    const testOwnedConstantManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_OWNED_CONSTANT_DEBT_NODES;
    await env.writeRaw(join(debtCase.baseDebtPath, ".keep"), "");
    await env.writeRaw(join(debtCase.addedDebtPath, ".keep"), "");
    await writePolicyManifest(env, {
      testLintDebtNodes: [debtCase.baseDebtPath, debtCase.addedDebtPath],
    });
    const policyDeps = createInMemoryLintPolicyDeps(
      env,
      scriptedBaselineGit({
        [testDebtManifest.file]: JSON.stringify({ [testDebtManifest.key]: [debtCase.baseDebtPath] }, null, 2),
        [testOwnedConstantManifest.file]: JSON.stringify({ [testOwnedConstantManifest.key]: [] }, null, 2),
      }),
    );
    const policy = await validateLintPolicy(env.productDir, policyDeps);

    await env.writeRaw(
      VALIDATION_PIPELINE_DATA.fullTsconfigFile,
      JSON.stringify({ include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern] }),
    );
    await env.writeRaw(DEFAULT_ESLINT_CONFIG_FILE, "");
    const runner = new RecordingSpawnOptionsRunner();
    const command = await lintCommand(
      { cwd: env.productDir },
      {
        detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
        discoverTool: async () => ({
          found: true,
          location: {
            tool: VALIDATION_STAGE_DISPLAY_NAMES.ESLINT,
            path: env.productDir,
            source: TOOL_DISCOVERY.SOURCES.PROJECT,
          },
        }),
        resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, env.files),
        validateESLint: (context, _runner, outputStreams) =>
          validateESLint(context, runner, outputStreams, {
            existsSync: env.scopeDeps.existsSync,
            validateLintPolicy: (dir) => validateLintPolicy(dir, policyDeps),
          }),
        scopeDeps: env.scopeDeps,
      },
    );
    return { policy, command: { exitCode: command.exitCode, output: command.output } };
  });
}

/** Observes the policy for a branch whose test-owned-constant manifest lists a node the base branch lacks. */
export function observeTestOwnedConstantDebtAddition(debtCase: LintPolicyDebtCase): Promise<LintPolicyResult> {
  return withLiteralFixtureEnv(methodologyConfigFor(debtCase.line), async (env) => {
    const testDebtManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_LINT_DEBT_NODES;
    const testOwnedConstantManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_OWNED_CONSTANT_DEBT_NODES;
    await env.writeRaw(join(debtCase.baseDebtPath, ".keep"), "");
    await env.writeRaw(join(debtCase.addedDebtPath, ".keep"), "");
    await writePolicyManifest(env, {
      testLintDebtNodes: [],
      testOwnedConstantDebtNodes: [debtCase.baseDebtPath, debtCase.addedDebtPath],
    });
    const policyDeps = createInMemoryLintPolicyDeps(
      env,
      scriptedBaselineGit({
        [testDebtManifest.file]: JSON.stringify({ [testDebtManifest.key]: [] }, null, 2),
        [testOwnedConstantManifest.file]: JSON.stringify(
          { [testOwnedConstantManifest.key]: [debtCase.baseDebtPath] },
          null,
          2,
        ),
      }),
    );
    return validateLintPolicy(env.productDir, policyDeps);
  });
}

/** Observes the policy for a repository with manifest debt and no base branch to compare against. */
export function observePolicyWithoutBaseline(debtCase: LintPolicyDebtCase): Promise<LintPolicyResult> {
  return withLiteralFixtureEnv(methodologyConfigFor(debtCase.line), async (env) => {
    await env.writeRaw(join(debtCase.addedDebtPath, ".keep"), "");
    await writePolicyManifest(env, { testLintDebtNodes: [debtCase.addedDebtPath] });
    const policyDeps = createInMemoryLintPolicyDeps(env, scriptedBaselineGit({}, false));
    return validateLintPolicy(env.productDir, policyDeps);
  });
}

/** Observes the policy for a branch whose baseline manifest is not a JSON object. */
export function observePolicyWithCorruptBaseline(debtCase: LintPolicyDebtCase): Promise<LintPolicyResult> {
  return withLiteralFixtureEnv(methodologyConfigFor(debtCase.line), async (env) => {
    const testDebtManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_LINT_DEBT_NODES;
    const testOwnedConstantManifest = VALIDATION_LINT_POLICY_DATA.manifests.TEST_OWNED_CONSTANT_DEBT_NODES;
    await env.writeRaw(join(debtCase.baseDebtPath, ".keep"), "");
    await writePolicyManifest(env, { testLintDebtNodes: [debtCase.baseDebtPath] });
    const policyDeps = createInMemoryLintPolicyDeps(
      env,
      scriptedBaselineGit({
        [testDebtManifest.file]: JSON.stringify([], null, 2),
        [testOwnedConstantManifest.file]: JSON.stringify({ [testOwnedConstantManifest.key]: [] }, null, 2),
      }),
    );
    return validateLintPolicy(env.productDir, policyDeps);
  });
}

export interface LintPolicyProductOptions {
  /** The methodology line the product's configuration declares; the product is undeclared when absent. */
  readonly declaredLine?: SpecTreeMethodologyLine;
  /** The node directory names, relative to the spec-tree root, the product holds; the product has no spec tree when empty. */
  readonly nodeDirectories: readonly string[];
}

/**
 * Builds an in-memory product from the options, runs the lint policy against it, and returns the policy's
 * result as an observation; the caller decides what the result means.
 */
export function observeLintPolicyOfProduct(options: LintPolicyProductOptions): Promise<LintPolicyResult> {
  return withLiteralFixtureEnv(methodologyConfigFor(options.declaredLine), async (env) => {
    for (const directory of options.nodeDirectories) {
      await env.writeRaw(join(SPEC_TREE_CONFIG.ROOT_DIRECTORY, directory, ".keep"), "");
    }
    return validateLintPolicy(env.productDir, createInMemoryLintPolicyDeps(env));
  });
}
