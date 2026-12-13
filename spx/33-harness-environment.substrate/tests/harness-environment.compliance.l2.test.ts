import { beforeAll, describe, expect, it } from "vitest";

import { harnessEnvironmentConfigDescriptor } from "@/domains/agent-environment/config";
import { AGENT_IDENTITY_KIND, AGENT_REGISTRY, REGISTERED_AGENT_IDS } from "@/lib/agent-environment";
import { AGENT_NAMES } from "@testing/generators/agent-environment/agent-names";
import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { loadAgentModuleExports } from "@testing/harnesses/agent-environment/agent-modules";
import {
  AGENT_NAMES_TRANSITIONAL_ALLOWLIST,
  findAgentNameLiterals,
} from "@testing/harnesses/agent-environment/agent-names";
import { agentRegistryFindings } from "@testing/harnesses/agent-environment/agent-registry";
import { runInHostFreeEnvironment } from "@testing/harnesses/agent-environment/host-free-env";
import { readRepositorySourceFiles } from "@testing/harnesses/agent-environment/repository-sources";

describe("the agent registry and source-directory compliance boundary", () => {
  let sourceFiles: ReturnType<typeof readRepositorySourceFiles>;

  beforeAll(() => {
    sourceFiles = readRepositorySourceFiles();
  });

  it("lists every agent module, and each agent module declares its id, one identity variable, its compact default and at most one bundle", async () => {
    const agentModules = await loadAgentModuleExports();

    expect(agentModules.length).toBeGreaterThan(0);
    expect(agentRegistryFindings(AGENT_REGISTRY, agentModules)).toEqual([]);
  });

  it("finds no agent id or declared variable name as a literal in judged source files and names only existing allowlist files", () => {
    expect(findAgentNameLiterals(sourceFiles, AGENT_NAMES)).toEqual([]);

    const sourcePaths = new Set(sourceFiles.map((file) => file.path));
    expect(AGENT_NAMES_TRANSITIONAL_ALLOWLIST.filter((path) => !sourcePaths.has(path))).toEqual([]);
  });

  it("resolves core harness-environment config and satisfies agent-registry contracts in a host-free environment", async () => {
    const generated = sampleGeneratedValue(CONFIG_TEST_GENERATOR.harnessEnvironmentConfig());
    const sessionToken = sampleGeneratedValue(arbitraryDomainLiteral());

    const execution = await runInHostFreeEnvironment(generated.config, sessionToken);

    expect(execution.exitCode).toBe(0);
    expect(execution.result).toBeDefined();
    if (execution.result === undefined) return;

    expect(execution.result.pathEntries).toEqual([]);
    expect(execution.result.multiplexerBinariesOnPath).toEqual([]);
    expect(execution.result.multiplexerEnvVarsPresent).toEqual([]);
    expect(execution.result.defaultResolution).toEqual({
      ok: true,
      harnessEnvironment: harnessEnvironmentConfigDescriptor.defaults,
    });
    expect(execution.result.configuredResolution).toEqual({
      ok: true,
      harnessEnvironment: generated.expected,
    });
    expect(execution.result.loadedAgentModuleCount).toBe(AGENT_REGISTRY.length);
    expect(execution.result.registryFindingCount).toBe(0);
    expect(execution.result.declaredCompliance.findings).toEqual([]);
    expect(execution.result.declaredCompliance.skippedIds).toEqual([]);
    expect(execution.result.declaredCompliance.verifiedIds).toEqual(REGISTERED_AGENT_IDS);
    expect(execution.result.hostEnvIdentityKind).toBe(AGENT_IDENTITY_KIND.NONE);
    expect(execution.result.agentResolutions).toEqual(
      AGENT_REGISTRY.map((agent) => ({
        agentId: agent.id,
        identifiedKind: AGENT_IDENTITY_KIND.IDENTIFIED,
        identifiedAgentId: agent.id,
        identifiedSessionId: sessionToken,
        ...(agent.methodologyBundle === undefined ? {} : { selectedMethodologyBundle: agent.methodologyBundle }),
      })),
    );
  });
});
