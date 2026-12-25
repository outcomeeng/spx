/**
 * The TypeScript files under the repository's `src/`, read from the file system for a level-2 test.
 *
 * @module harnesses/agent-environment/repository-sources
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AGENT_NAMES_SOURCE_ROOT,
  type AgentNamesSourceFile,
  POSIX_SEPARATOR,
  TYPESCRIPT_SOURCE_PATTERN,
} from "@testing/harnesses/agent-environment/agent-names";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

function collectSourcePaths(directory: string, paths: string[]): string[] {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) collectSourcePaths(path, paths);
    else if (TYPESCRIPT_SOURCE_PATTERN.test(entry)) paths.push(path);
  }
  return paths;
}

/** Every TypeScript file under the repository's `src/`, by repository-relative POSIX path. */
export function readRepositorySourceFiles(): AgentNamesSourceFile[] {
  return collectSourcePaths(join(REPO_ROOT, AGENT_NAMES_SOURCE_ROOT), []).map((absolute) => ({
    path: relative(REPO_ROOT, absolute).split(sep).join(POSIX_SEPARATOR),
    text: readFileSync(absolute, "utf8"),
  }));
}
