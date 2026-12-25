/**
 * Native agent files reconciled in memory and in a temporary directory, so a level-2 test shows that
 * both file systems end with the same files.
 *
 * @module harnesses/agent-environment/agent-config-boundary
 */

import {
  CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH,
  CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
  DEFAULT_RUNTIME_CONFIG_DEPENDENCIES,
  reconcileRuntimeConfig,
  type RuntimeConfigAction,
} from "@/domains/agent-environment/runtime-config";
import type { UnownedNativeConfig } from "@testing/generators/agent-environment/native-config";
import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  type AgentConfigEnv,
  createAgentConfigEnv,
  createInMemoryAgentConfigEnv,
} from "@testing/harnesses/agent-environment/agent-config-env";
import { enabledHarnessEnvironment } from "@testing/harnesses/agent-environment/runtime-config";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

/** The actions one reconciliation reports and the native files it leaves. */
export interface ReconciledNativeFiles {
  readonly actions: readonly RuntimeConfigAction[];
  readonly codex: string;
  readonly claudeCode: string;
}

/** What reconciling twice over one file system observed, without any verdict of its own. */
export interface AgentConfigBoundaryObservation {
  readonly first: ReconciledNativeFiles;
  readonly second: ReconciledNativeFiles;
}

async function reconcile({ productDir, deps, readFile }: AgentConfigEnv): Promise<ReconciledNativeFiles> {
  const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment: enabledHarnessEnvironment(), deps });
  if (!result.ok) throw new Error(result.error);
  return {
    actions: result.value.files.map((file) => file.action),
    codex: await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH),
    claudeCode: await readFile(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH),
  };
}

async function observeReconciliations(
  env: AgentConfigEnv,
  unowned: UnownedNativeConfig,
): Promise<AgentConfigBoundaryObservation> {
  await env.writeRaw(CODEX_RUNTIME_CONFIG_RELATIVE_PATH, unowned.codex);
  await env.writeRaw(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH, unowned.claudeCode);
  return { first: await reconcile(env), second: await reconcile(env) };
}

/** Hand the callback the observation over each file system, both of one product directory. */
export async function withAgentConfigBoundary(
  unowned: UnownedNativeConfig,
  callback: (observed: {
    readonly inMemory: AgentConfigBoundaryObservation;
    readonly real: AgentConfigBoundaryObservation;
  }) => void,
): Promise<void> {
  await withTempDir(sampleGeneratedValue(CONFIG_TEST_GENERATOR.tempPrefix()), async (productDir) => {
    callback({
      inMemory: await observeReconciliations(createInMemoryAgentConfigEnv(productDir), unowned),
      real: await observeReconciliations(
        createAgentConfigEnv(productDir, DEFAULT_RUNTIME_CONFIG_DEPENDENCIES),
        unowned,
      ),
    });
  });
}
