import { describe, expect, it } from "vitest";

import { RUNTIME_CONFIG_ACTION } from "@/domains/agent-environment/runtime-config";
import { arbitraryUnownedNativeConfig } from "@testing/generators/agent-environment/native-config";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { withAgentConfigBoundary } from "@testing/harnesses/agent-environment/agent-config-boundary";
import { readManagedRuntimeConfigState, readRecord } from "@testing/harnesses/agent-environment/runtime-config";
import { parse as parseToml } from "smol-toml";

describe("Scenario: agent config at the real boundary", () => {
  it("leaves the same native files in memory and in a real directory, and no byte changed by the second run", async () => {
    const unowned = sampleGeneratedValue(arbitraryUnownedNativeConfig());

    await withAgentConfigBoundary(unowned, ({ inMemory, real }) => {
      for (const { first, second } of [inMemory, real]) {
        const codex = readRecord(parseToml(first.codex));
        const claudeCode = readRecord(JSON.parse(first.claudeCode));

        expect(first.actions).toEqual([RUNTIME_CONFIG_ACTION.UPDATE, RUNTIME_CONFIG_ACTION.UPDATE]);
        expect(first.codex).toContain(unowned.codexComment);
        expect(codex[unowned.codexField]).toBe(unowned.codexValue);
        expect(claudeCode[unowned.claudeCodeField]).toBe(unowned.claudeCodeValue);
        expect(readManagedRuntimeConfigState(codex)).not.toEqual({});
        expect(readManagedRuntimeConfigState(claudeCode)).not.toEqual({});

        expect(second.actions).toEqual([RUNTIME_CONFIG_ACTION.UNCHANGED, RUNTIME_CONFIG_ACTION.UNCHANGED]);
        expect(second.codex).toBe(first.codex);
        expect(second.claudeCode).toBe(first.claudeCode);
      }
      expect(real).toEqual(inMemory);
    });
  });
});
