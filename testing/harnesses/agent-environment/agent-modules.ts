/**
 * The agent modules under the registry's `agents/` directory, loaded from the file system for a
 * level-2 test.
 *
 * @module harnesses/agent-environment/agent-modules
 */

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { TYPESCRIPT_SOURCE_PATTERN } from "@testing/harnesses/agent-environment/agent-names";

const AGENT_MODULES_DIR = fileURLToPath(new URL("../../../src/lib/agent-environment/agents/", import.meta.url));

/** Every value the files of the registry's `agents/` directory export, one entry per export. */
export async function loadAgentModuleExports(): Promise<unknown[]> {
  const files = readdirSync(AGENT_MODULES_DIR).filter((entry) => TYPESCRIPT_SOURCE_PATTERN.test(entry));
  const modules = await Promise.all(
    files.map(async (entry) =>
      (await import(pathToFileURL(join(AGENT_MODULES_DIR, entry)).href)) as Record<string, unknown>
    ),
  );
  return modules.flatMap((exports) => Object.values(exports));
}
