import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { HOOK_FILE_ENCODING, LEFTHOOK_CONFIG_FILE } from "@/lib/precommit/install-hooks";
import {
  type CommitBoundaryHooksInspection,
  inspectCommitBoundaryHooks,
  inspectLifecycleHookGates,
  LEFTHOOK_EXPECTED_COMMANDS,
  LEFTHOOK_EXPECTED_GATES,
  type LefthookConfig,
  type LifecycleHookGatesInspection,
  parseLefthookConfig,
} from "@testing/harnesses/precommit/lefthook-config-rules";

export {
  type CommitBoundaryHooksInspection,
  inspectCommitBoundaryHooks,
  inspectLifecycleHookGates,
  LEFTHOOK_EXPECTED_COMMANDS,
  LEFTHOOK_EXPECTED_GATES,
  type LefthookConfig,
  type LifecycleHookGatesInspection,
};

export async function readProductLefthookConfig(): Promise<LefthookConfig> {
  const raw = await readFile(join(process.cwd(), LEFTHOOK_CONFIG_FILE), HOOK_FILE_ENCODING);
  return parseLefthookConfig(raw);
}
