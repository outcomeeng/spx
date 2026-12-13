import { describe, expect, it } from "vitest";

import { productionRegistry } from "@/config/registry";
import { type Config, RESULT_VALUE_KEY } from "@/config/types";
import {
  AGENT,
  DEFAULT_AGENT_INSTRUCTION_FILE_PATH,
  HARNESS_ENVIRONMENT_CONFIG_FIELDS,
  type HarnessEnvironmentConfig,
  harnessEnvironmentConfigDescriptor,
} from "@/domains/agent-environment/config";
import { HARNESS_ENVIRONMENT_SECTION } from "@/lib/harness-environment-section";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  harnessEnvironmentPath,
  sampleHarnessEnvironmentKey,
  sampleUnknownAgent,
  sampleUnknownHarnessEnvironmentField,
  sampleUnknownHarnessEnvironmentValue,
} from "@testing/harnesses/agent-environment/config";
import { withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";

interface RejectedConfigCase {
  readonly productConfig: Config;
  readonly expectedErrorPath: string;
}

function bootstrapConfig(pluginBootstrap: Record<string, unknown>): Config {
  return {
    [HARNESS_ENVIRONMENT_SECTION]: {
      [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP]: pluginBootstrap,
    },
  };
}

function namedBootstrapEntry(agent: string, name: string, extra?: Record<string, unknown>): Record<string, unknown> {
  return {
    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENT]: agent,
    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME]: name,
    ...extra,
  };
}

async function expectRejectedConfig(productConfig: Config, expectedErrorPath: string): Promise<void> {
  await withInMemoryConfig(productConfig, async ({ resolveConfig }) => {
    const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(expectedErrorPath);
      expect(RESULT_VALUE_KEY in result).toBe(false);
    }
  });
}

async function expectRejectedCases(cases: readonly RejectedConfigCase[]): Promise<void> {
  for (const { productConfig, expectedErrorPath } of cases) {
    await expectRejectedConfig(productConfig, expectedErrorPath);
  }
}

function runHarnessEnvironmentDescriptorComplianceTests(): void {
  describe("harness environment config descriptor", () => {
    it("registers the harness environment section in the default production config registry", async () => {
      const generated = sampleConfigTestValue(CONFIG_TEST_GENERATOR.harnessEnvironmentConfig());

      await withInMemoryConfig(generated.config, async ({ resolveConfig }) => {
        const result = await resolveConfig();
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const harnessEnvironment = result.value[HARNESS_ENVIRONMENT_SECTION] as HarnessEnvironmentConfig;

        expect(harnessEnvironment).toEqual(generated.expected);
      });
    });

    it("resolves descriptor defaults for omitted harness environment config", async () => {
      await withInMemoryConfig({}, async ({ resolveConfig }) => {
        const result = await resolveConfig(productionRegistry);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value[HARNESS_ENVIRONMENT_SECTION]).toEqual(
          harnessEnvironmentConfigDescriptor.defaults,
        );
      });
    });

    it("resolves default agents for an explicit empty agents section", async () => {
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: {},
        },
      };

      await withInMemoryConfig(productConfig, async ({ resolveConfig }) => {
        const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const harnessEnvironment = result.value[HARNESS_ENVIRONMENT_SECTION] as HarnessEnvironmentConfig;

        expect(harnessEnvironment.agents).toEqual(harnessEnvironmentConfigDescriptor.defaults.agents);
      });
    });

    it("resolves per-agent hook policy defaults", async () => {
      await withInMemoryConfig({}, async ({ resolveConfig }) => {
        const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const harnessEnvironment = result.value[HARNESS_ENVIRONMENT_SECTION] as HarnessEnvironmentConfig;

        expect(harnessEnvironment.agents[AGENT.CODEX].hooks.sessionStart.compactStdout).toBe(false);
        expect(harnessEnvironment.agents[AGENT.CLAUDE_CODE].hooks.sessionStart.compactStdout).toBe(true);
      });
    });

    it("resolves explicit agent hook policy overrides", async () => {
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: {
            [AGENT.CODEX]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.HOOKS]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SESSION_START]: {
                  [HARNESS_ENVIRONMENT_CONFIG_FIELDS.COMPACT_STDOUT]: true,
                },
              },
            },
            [AGENT.CLAUDE_CODE]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.HOOKS]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SESSION_START]: {
                  [HARNESS_ENVIRONMENT_CONFIG_FIELDS.COMPACT_STDOUT]: false,
                },
              },
            },
          },
        },
      };

      await withInMemoryConfig(productConfig, async ({ resolveConfig }) => {
        const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const harnessEnvironment = result.value[HARNESS_ENVIRONMENT_SECTION] as HarnessEnvironmentConfig;

        expect(harnessEnvironment.agents[AGENT.CODEX].hooks.sessionStart.compactStdout).toBe(true);
        expect(harnessEnvironment.agents[AGENT.CLAUDE_CODE].hooks.sessionStart.compactStdout).toBe(false);
      });
    });

    it("resolves default instruction files for an explicit empty instructions section", async () => {
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {},
        },
      };

      await withInMemoryConfig(productConfig, async ({ resolveConfig }) => {
        const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const harnessEnvironment = result.value[HARNESS_ENVIRONMENT_SECTION] as HarnessEnvironmentConfig;

        expect(harnessEnvironment.instructions).toEqual(harnessEnvironmentConfigDescriptor.defaults.instructions);
      });
    });

    it("allows an empty instruction file list to disable instruction file management", async () => {
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [],
          },
        },
      };

      await withInMemoryConfig(productConfig, async ({ resolveConfig }) => {
        const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const harnessEnvironment = result.value[HARNESS_ENVIRONMENT_SECTION] as HarnessEnvironmentConfig;

        expect(harnessEnvironment.instructions.files).toEqual([]);
      });
    });

    it("rejects unregistered agent ids before child reconcilers run", async () => {
      const unknownAgent = sampleUnknownAgent();
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: {
            [unknownAgent]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.ENABLED]: true,
            },
          },
        },
      };

      await expectRejectedConfig(
        productConfig,
        harnessEnvironmentPath(HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS, unknownAgent),
      );
    });

    it("rejects non-object descriptor subsections", async () => {
      const malformedSections: readonly RejectedConfigCase[] = [
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: sampleUnknownHarnessEnvironmentValue(),
            },
          },
          expectedErrorPath: harnessEnvironmentPath(HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS),
        },
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: [AGENT.CODEX],
            },
          },
          expectedErrorPath: harnessEnvironmentPath(HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS),
        },
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP]: true,
            },
          },
          expectedErrorPath: harnessEnvironmentPath(HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP),
        },
      ];

      await expectRejectedCases(malformedSections);
    });

    it("rejects malformed subsection field values", async () => {
      const malformedSections: readonly RejectedConfigCase[] = [
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: sampleHarnessEnvironmentKey(),
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES,
          ),
        },
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
                  {
                    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: "",
                    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [AGENT.CODEX],
                  },
                ],
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH,
          ),
        },
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: {
                [AGENT.CODEX]: {
                  [HARNESS_ENVIRONMENT_CONFIG_FIELDS.ENABLED]: sampleHarnessEnvironmentKey(),
                },
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS,
            AGENT.CODEX,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.ENABLED,
          ),
        },
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: {
                [AGENT.CODEX]: {
                  [HARNESS_ENVIRONMENT_CONFIG_FIELDS.HOOKS]: {
                    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SESSION_START]: {
                      [HARNESS_ENVIRONMENT_CONFIG_FIELDS.COMPACT_STDOUT]: sampleHarnessEnvironmentKey(),
                    },
                  },
                },
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS,
            AGENT.CODEX,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.HOOKS,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.SESSION_START,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.COMPACT_STDOUT,
          ),
        },
      ];

      await expectRejectedCases(malformedSections);
    });

    it("rejects instruction file entries with an empty target-agent list", async () => {
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: DEFAULT_AGENT_INSTRUCTION_FILE_PATH,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [],
              },
            ],
          },
        },
      };

      await expectRejectedConfig(
        productConfig,
        harnessEnvironmentPath(
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS,
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES,
          "0",
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS,
        ),
      );
    });

    it("rejects instruction file entries with duplicate target agents", async () => {
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: DEFAULT_AGENT_INSTRUCTION_FILE_PATH,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [AGENT.CODEX, AGENT.CODEX],
              },
            ],
          },
        },
      };

      await expectRejectedConfig(
        productConfig,
        harnessEnvironmentPath(
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS,
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES,
          "0",
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS,
          "1",
        ),
      );
    });

    it("rejects malformed instruction file entries", async () => {
      const unknownAgent = sampleUnknownAgent();
      const malformedSections: readonly RejectedConfigCase[] = [
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
                  {
                    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [AGENT.CODEX],
                  },
                ],
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH,
          ),
        },
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
                  {
                    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: DEFAULT_AGENT_INSTRUCTION_FILE_PATH,
                  },
                ],
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS,
          ),
        },
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
                  {
                    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: DEFAULT_AGENT_INSTRUCTION_FILE_PATH,
                    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [unknownAgent],
                  },
                ],
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS,
            "0",
          ),
        },
      ];

      await expectRejectedCases(malformedSections);
    });

    it("allows instruction targets to reference disabled agents", async () => {
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: DEFAULT_AGENT_INSTRUCTION_FILE_PATH,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [AGENT.CODEX],
              },
            ],
          },
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: {
            [AGENT.CODEX]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.ENABLED]: false,
            },
          },
        },
      };

      await withInMemoryConfig(productConfig, async ({ resolveConfig }) => {
        const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const harnessEnvironment = result.value[HARNESS_ENVIRONMENT_SECTION] as HarnessEnvironmentConfig;

        expect(harnessEnvironment.instructions.files[0]?.targetAgents).toEqual([AGENT.CODEX]);
      });
    });

    it("rejects malformed marketplace, plugin, and skill entries", async () => {
      const entryName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const malformedSections: readonly RejectedConfigCase[] = [
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES]: [namedBootstrapEntry(AGENT.CLAUDE_CODE, entryName)],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.SOURCE,
          ),
        },
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS]: [{ [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENT]: AGENT.CODEX }],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME,
          ),
        },
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS]: [{ [HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME]: entryName }],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENT,
          ),
        },
      ];

      await expectRejectedCases(malformedSections);
    });

    it("rejects duplicate marketplace names for the same agent", async () => {
      const marketplaceName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const source = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
      const entry = namedBootstrapEntry(AGENT.CLAUDE_CODE, marketplaceName, {
        [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SOURCE]: source,
      });

      await expectRejectedConfig(
        bootstrapConfig({ [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES]: [entry, entry] }),
        harnessEnvironmentPath(
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES,
          "1",
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME,
        ),
      );
    });

    it("rejects duplicate plugin and skill names for the same agent", async () => {
      const pluginName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const skillName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const duplicateSections: readonly RejectedConfigCase[] = [
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS]: [
              namedBootstrapEntry(AGENT.CODEX, pluginName),
              namedBootstrapEntry(AGENT.CODEX, pluginName),
            ],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS,
            "1",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME,
          ),
        },
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS]: [
              namedBootstrapEntry(AGENT.CLAUDE_CODE, skillName),
              namedBootstrapEntry(AGENT.CLAUDE_CODE, skillName),
            ],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS,
            "1",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME,
          ),
        },
      ];

      await expectRejectedCases(duplicateSections);
    });

    it("rejects duplicate bootstrap names across marketplaces, plugins, and skills for the same agent", async () => {
      const duplicateName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const source = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
      const codexMarketplace = namedBootstrapEntry(AGENT.CODEX, duplicateName, {
        [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SOURCE]: source,
      });
      const duplicateSections: readonly RejectedConfigCase[] = [
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES]: [codexMarketplace],
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS]: [namedBootstrapEntry(AGENT.CODEX, duplicateName)],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME,
          ),
        },
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS]: [namedBootstrapEntry(AGENT.CLAUDE_CODE, duplicateName)],
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS]: [namedBootstrapEntry(AGENT.CLAUDE_CODE, duplicateName)],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME,
          ),
        },
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES]: [codexMarketplace],
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS]: [namedBootstrapEntry(AGENT.CODEX, duplicateName)],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS,
            "0",
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME,
          ),
        },
      ];

      await expectRejectedCases(duplicateSections);
    });

    it("rejects plugin marketplace references that are not configured for the same agent", async () => {
      const marketplaceName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const pluginName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const source = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
      const expectedErrorPath = harnessEnvironmentPath(
        HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
        HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS,
        "0",
        HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACE,
      );
      const malformedSections: readonly RejectedConfigCase[] = [
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS]: [
              namedBootstrapEntry(AGENT.CLAUDE_CODE, pluginName, {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACE]: marketplaceName,
              }),
            ],
          }),
          expectedErrorPath,
        },
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES]: [
              namedBootstrapEntry(AGENT.CLAUDE_CODE, marketplaceName, {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SOURCE]: source,
              }),
            ],
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS]: [
              namedBootstrapEntry(AGENT.CODEX, pluginName, {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACE]: marketplaceName,
              }),
            ],
          }),
          expectedErrorPath,
        },
      ];

      await expectRejectedCases(malformedSections);
    });

    it("accepts plugin marketplace references configured for the same agent", async () => {
      const marketplaceName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const pluginName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const source = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES]: [
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENT]: AGENT.CLAUDE_CODE,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME]: marketplaceName,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SOURCE]: source,
              },
            ],
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS]: [
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENT]: AGENT.CLAUDE_CODE,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME]: pluginName,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACE]: marketplaceName,
              },
            ],
          },
        },
      };

      await withInMemoryConfig(productConfig, async ({ resolveConfig }) => {
        const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);

        expect(result.ok).toBe(true);
      });
    });

    it("accepts minimal and optional bootstrap entry shapes", async () => {
      const pluginName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const pluginVersionOnlyName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const pluginVersion = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
      const skillName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const skillVersion = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS]: [
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENT]: AGENT.CODEX,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME]: pluginName,
              },
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENT]: AGENT.CLAUDE_CODE,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME]: pluginVersionOnlyName,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.VERSION]: pluginVersion,
              },
            ],
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS]: [
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENT]: AGENT.CLAUDE_CODE,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME]: skillName,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.VERSION]: skillVersion,
              },
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENT]: AGENT.CODEX,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.NAME]: skillName,
              },
            ],
          },
        },
      };

      await withInMemoryConfig(productConfig, async ({ resolveConfig }) => {
        const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);

        expect(result.ok).toBe(true);
      });
    });

    it("accepts multiple instruction files with different agent target subsets", async () => {
      const firstPath = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const secondPath = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: firstPath,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [AGENT.CODEX],
              },
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: secondPath,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [AGENT.CLAUDE_CODE],
              },
            ],
          },
        },
      };

      await withInMemoryConfig(productConfig, async ({ resolveConfig }) => {
        const result = await resolveConfig([harnessEnvironmentConfigDescriptor]);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const harnessEnvironment = result.value[HARNESS_ENVIRONMENT_SECTION] as HarnessEnvironmentConfig;

        expect(harnessEnvironment.instructions.files).toEqual([
          {
            path: firstPath,
            targetAgents: [AGENT.CODEX],
          },
          {
            path: secondPath,
            targetAgents: [AGENT.CLAUDE_CODE],
          },
        ]);
      });
    });

    it("rejects duplicate instruction file paths", async () => {
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: DEFAULT_AGENT_INSTRUCTION_FILE_PATH,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [AGENT.CODEX],
              },
              {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: DEFAULT_AGENT_INSTRUCTION_FILE_PATH,
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [AGENT.CLAUDE_CODE],
              },
            ],
          },
        },
      };

      await expectRejectedConfig(
        productConfig,
        harnessEnvironmentPath(
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS,
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES,
          "1",
          HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH,
        ),
      );
    });

    it("rejects unknown descriptor fields instead of dropping configured intent", async () => {
      const unknownField = sampleUnknownHarnessEnvironmentField();
      const productConfig: Config = {
        [HARNESS_ENVIRONMENT_SECTION]: {
          [unknownField]: sampleUnknownHarnessEnvironmentValue(),
        },
      };

      await expectRejectedConfig(productConfig, harnessEnvironmentPath(unknownField));
    });

    it("rejects unknown nested descriptor fields instead of dropping configured intent", async () => {
      const key = sampleHarnessEnvironmentKey();
      const unknownField = sampleUnknownHarnessEnvironmentField();
      const unknownValue = sampleUnknownHarnessEnvironmentValue();
      const nestedSections: readonly RejectedConfigCase[] = [
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [],
                [unknownField]: unknownValue,
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS, unknownField),
        },
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES]: [
                  {
                    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PATH]: DEFAULT_AGENT_INSTRUCTION_FILE_PATH,
                    [HARNESS_ENVIRONMENT_CONFIG_FIELDS.TARGET_AGENTS]: [AGENT.CODEX],
                    [unknownField]: unknownValue,
                  },
                ],
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.INSTRUCTIONS,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.FILES,
            "0",
            unknownField,
          ),
        },
        {
          productConfig: {
            [HARNESS_ENVIRONMENT_SECTION]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: {
                [AGENT.CODEX]: {
                  [HARNESS_ENVIRONMENT_CONFIG_FIELDS.ENABLED]: true,
                  [unknownField]: unknownValue,
                },
              },
            },
          },
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS,
            AGENT.CODEX,
            unknownField,
          ),
        },
        {
          productConfig: bootstrapConfig({ [unknownField]: unknownValue }),
          expectedErrorPath: harnessEnvironmentPath(HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP, unknownField),
        },
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES]: [
              namedBootstrapEntry(AGENT.CLAUDE_CODE, key, {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SOURCE]: unknownValue,
                [unknownField]: unknownValue,
              }),
            ],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.MARKETPLACES,
            "0",
            unknownField,
          ),
        },
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS]: [
              namedBootstrapEntry(AGENT.CLAUDE_CODE, key, { [unknownField]: unknownValue }),
            ],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGINS,
            "0",
            unknownField,
          ),
        },
        {
          productConfig: bootstrapConfig({
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS]: [
              namedBootstrapEntry(AGENT.CODEX, key, { [unknownField]: unknownValue }),
            ],
          }),
          expectedErrorPath: harnessEnvironmentPath(
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.PLUGIN_BOOTSTRAP,
            HARNESS_ENVIRONMENT_CONFIG_FIELDS.SKILLS,
            "0",
            unknownField,
          ),
        },
      ];

      await expectRejectedCases(nestedSections);
    });
  });
}

runHarnessEnvironmentDescriptorComplianceTests();
