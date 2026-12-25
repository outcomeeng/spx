/**
 * Native coding-agent config files that hold content spx does not own.
 *
 * @module generators/agent-environment/native-config
 */

import * as fc from "fast-check";
import { stringify as stringifyToml } from "smol-toml";

import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";

/** The unowned content of one Codex and one Claude Code file, and the text of each file. */
export interface UnownedNativeConfig {
  readonly codexComment: string;
  readonly codexField: string;
  readonly codexValue: string;
  readonly claudeCodeField: string;
  readonly claudeCodeValue: string;
  /** The text of the Codex TOML file. */
  readonly codex: string;
  /** The text of the Claude Code JSON file. */
  readonly claudeCode: string;
}

/** Native files of both agents, each holding one unowned field and the Codex file one comment. */
export function arbitraryUnownedNativeConfig(): fc.Arbitrary<UnownedNativeConfig> {
  return fc
    .record({
      codexComment: CONFIG_TEST_GENERATOR.scalar(),
      codexField: CONFIG_TEST_GENERATOR.key(),
      codexValue: CONFIG_TEST_GENERATOR.scalar(),
      claudeCodeField: CONFIG_TEST_GENERATOR.key(),
      claudeCodeValue: CONFIG_TEST_GENERATOR.scalar(),
    })
    .map((unowned) => ({
      ...unowned,
      codex: `# ${unowned.codexComment}\n${stringifyToml({ [unowned.codexField]: unowned.codexValue })}`,
      claudeCode: `${JSON.stringify({ [unowned.claudeCodeField]: unowned.claudeCodeValue })}\n`,
    }));
}
