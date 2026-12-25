import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { Result } from "@/config/types";
import { AGENT, type Agent } from "@/domains/agent-environment/config";
import {
  CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH,
  CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
  HERMETIC_RUNTIME_CONFIG_DIRECTORY,
  planRuntimeConfigReconciliation,
  reconcileRuntimeConfig,
  RUNTIME_CONFIG_ACTION,
  RUNTIME_CONFIG_STATE_FIELDS,
  RUNTIME_CONFIG_TARGET_KIND,
  RUNTIME_CONFIG_TEXT_ENCODING,
  type RuntimeConfigReconciliation,
  type RuntimeConfigTargetKind,
} from "@/domains/agent-environment/runtime-config";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { createInMemoryAgentConfigEnv } from "@testing/harnesses/agent-environment/agent-config-env";
import {
  enabledHarnessEnvironment,
  readManagedRuntimeConfigState,
} from "@testing/harnesses/agent-environment/runtime-config";
import { parse as parseToml } from "smol-toml";

function expectedManagedState(
  productDir: string,
  agent: Agent,
  targetKind: RuntimeConfigTargetKind = RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
) {
  return {
    [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
    [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
    [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: agent,
    [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: targetKind,
  };
}

async function runHermeticReconciliation(dryRun: boolean) {
  const harnessEnvironment = enabledHarnessEnvironment();
  const stateDirName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
  const env = createInMemoryAgentConfigEnv();
  const stateDir = join(env.productDir, stateDirName);
  const hermeticTarget = {
    kind: RUNTIME_CONFIG_TARGET_KIND.HERMETIC_EXECUTION,
    stateDir,
  } as const;

  const result = await reconcileRuntimeConfig({
    productDir: env.productDir,
    harnessEnvironment,
    target: hermeticTarget,
    deps: env.deps,
    ...(dryRun ? { dryRun: true } : {}),
  });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  const hermeticCodexPlan = result.value.files.find((file) => file.agent === AGENT.CODEX);
  expect(hermeticCodexPlan).toBeDefined();
  if (hermeticCodexPlan === undefined) throw new Error("missing Codex agent file plan");
  expect(hermeticCodexPlan.path).toContain(HERMETIC_RUNTIME_CONFIG_DIRECTORY);
  return { ...env, stateDir, hermeticTarget, value: result.value, hermeticCodexPlan };
}

async function expectReadOnlyCreatePlan(
  result: Result<RuntimeConfigReconciliation>,
  readFile: (relativePath: string) => Promise<string>,
): Promise<void> {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  expect(result.value.dryRun).toBe(true);
  expect(result.value.changed).toBe(true);
  expect(result.value.files.map((file) => [file.agent, file.content !== undefined])).toEqual([
    [AGENT.CODEX, true],
    [AGENT.CLAUDE_CODE, true],
  ]);
  expect(result.value.files.map((file) => file.action)).toEqual([
    RUNTIME_CONFIG_ACTION.CREATE,
    RUNTIME_CONFIG_ACTION.CREATE,
  ]);
  await expect(readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)).rejects.toThrow();
  await expect(readFile(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH)).rejects.toThrow();
}

describe("agent config boundary compliance", () => {
  it("models Claude Code and Codex settings as agent-specific outputs under harness environment ownership", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const { productDir, deps, readFile } = createInMemoryAgentConfigEnv();

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.files.map((file) => file.agent)).toEqual([AGENT.CODEX, AGENT.CLAUDE_CODE]);
    expect(result.value.files.map((file) => file.action)).toEqual([
      RUNTIME_CONFIG_ACTION.CREATE,
      RUNTIME_CONFIG_ACTION.CREATE,
    ]);
    expect(result.value.files.every((file) => file.content !== undefined)).toBe(true);

    const codexState = readManagedRuntimeConfigState(parseToml(await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)));
    expect(codexState).toEqual(expectedManagedState(productDir, AGENT.CODEX));

    const claudeCodeState = readManagedRuntimeConfigState(
      JSON.parse(await readFile(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH)),
    );
    expect(claudeCodeState).toEqual(expectedManagedState(productDir, AGENT.CLAUDE_CODE));
  });

  it("keeps invoking-agent output paths separate from hermetic execution state paths", async () => {
    const { stateDir, hermeticTarget, value } = await runHermeticReconciliation(true);

    expect(value.target).toEqual(hermeticTarget);
    expect(value.files.every((file) => file.path.startsWith(stateDir))).toBe(true);
    expect(value.files.map((file) => file.action)).toEqual([
      RUNTIME_CONFIG_ACTION.CREATE,
      RUNTIME_CONFIG_ACTION.CREATE,
    ]);
  });

  it("writes hermetic agent files under the supplied state directory only", async () => {
    const { productDir, deps, readFile, hermeticCodexPlan } = await runHermeticReconciliation(false);

    expect(
      readManagedRuntimeConfigState(
        parseToml(await deps.fs.readFile(hermeticCodexPlan.path, RUNTIME_CONFIG_TEXT_ENCODING)),
      ),
    ).toEqual(expectedManagedState(productDir, AGENT.CODEX, RUNTIME_CONFIG_TARGET_KIND.HERMETIC_EXECUTION));
    await expect(readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)).rejects.toThrow();
  });

  it("plans agent config changes without writing agent files", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const { productDir, deps, readFile } = createInMemoryAgentConfigEnv();

    const result = await planRuntimeConfigReconciliation({ productDir, harnessEnvironment, deps });

    await expectReadOnlyCreatePlan(result, readFile);
  });

  it("keeps agent config planning read-only when callers pass dryRun false", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const { productDir, deps, readFile } = createInMemoryAgentConfigEnv();

    const result = await planRuntimeConfigReconciliation({ productDir, harnessEnvironment, deps, dryRun: false });

    await expectReadOnlyCreatePlan(result, readFile);
  });

  it("plans dry-run changes without writing agent files", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const { productDir, deps, readFile } = createInMemoryAgentConfigEnv();

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps, dryRun: true });

    await expectReadOnlyCreatePlan(result, readFile);
  });
});
