import { describe, expect, it } from "vitest";

import { AGENT_REGISTRY } from "@/lib/agent-environment";
import { AGENT_NAMES } from "@testing/generators/agent-environment/agent-names";
import { loadAgentModuleExports } from "@testing/harnesses/agent-environment/agent-modules";
import {
  AGENT_NAMES_TRANSITIONAL_ALLOWLIST,
  findAgentNameLiterals,
} from "@testing/harnesses/agent-environment/agent-names";
import { agentRegistryFindings } from "@testing/harnesses/agent-environment/agent-registry";
import { readRepositorySourceFiles } from "@testing/harnesses/agent-environment/repository-sources";

describe("the agent registry over its modules directory", () => {
  it("lists every agent module, and each agent module declares its id, one identity variable, its compact default and at most one bundle", async () => {
    const agentModules = await loadAgentModuleExports();

    expect(agentModules.length).toBeGreaterThan(0);
    expect(agentRegistryFindings(AGENT_REGISTRY, agentModules)).toEqual([]);
  });
});

describe("the agent-names rule over the source directory", () => {
  it("finds no agent id or declared variable name as a literal in a source file the rule judges", () => {
    expect(findAgentNameLiterals(readRepositorySourceFiles(), AGENT_NAMES)).toEqual([]);
  });

  it("names only files that exist in the transitional allowlist", () => {
    const sourcePaths = new Set(readRepositorySourceFiles().map((file) => file.path));

    expect(AGENT_NAMES_TRANSITIONAL_ALLOWLIST.filter((path) => !sourcePaths.has(path))).toEqual([]);
  });
});
