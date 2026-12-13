import { dirname } from "node:path";

import { describe, expect, it } from "vitest";

import {
  AGENT,
  type HarnessEnvironmentConfig,
  harnessEnvironmentConfigDescriptor,
} from "@/domains/agent-environment/config";
import {
  CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH,
  CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
  reconcileRuntimeConfig,
  RUNTIME_CONFIG_ACTION,
  RUNTIME_CONFIG_ERROR_MESSAGES,
  RUNTIME_CONFIG_STATE_FIELDS,
  RUNTIME_CONFIG_TARGET_KIND,
  runtimeConfigPath,
} from "@/domains/agent-environment/runtime-config";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  createInMemoryAgentConfigEnv,
  failingRuntimeConfig,
} from "@testing/harnesses/agent-environment/agent-config-env";
import {
  enabledHarnessEnvironment,
  readManagedRuntimeConfigState,
  readRecord,
} from "@testing/harnesses/agent-environment/runtime-config";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";

describe("agent config reconciliation scenarios", () => {
  it("reconciles existing agent files and reruns without byte changes", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const codexField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const codexValue = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const codexComment = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const claudeCodeField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const claudeCodeValue = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(CODEX_RUNTIME_CONFIG_RELATIVE_PATH, `# ${codexComment}\n${codexField} = "${codexValue}"\n`);
    await writeRaw(
      CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH,
      `${JSON.stringify({ [claudeCodeField]: claudeCodeValue })}\n`,
    );

    const first = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error(first.error);
    expect(first.value.changed).toBe(true);

    const codexRaw = await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
    const claudeCodeRaw = await readFile(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH);
    const codex = readRecord(parseToml(codexRaw));
    const claudeCode = readRecord(JSON.parse(claudeCodeRaw));

    expect(codexRaw).toContain(codexComment);
    expect(codex[codexField]).toBe(codexValue);
    expect(readManagedRuntimeConfigState(codex)).toEqual({
      [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
      [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
      [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CODEX,
      [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
    });
    expect(claudeCode[claudeCodeField]).toBe(claudeCodeValue);
    expect(readManagedRuntimeConfigState(claudeCode)).toEqual({
      [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
      [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
      [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CLAUDE_CODE,
      [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
    });
    expect(codexRaw).toContain(`${RUNTIME_CONFIG_STATE_FIELDS.AGENT} = "${AGENT.CODEX}"`);
    expect(claudeCodeRaw).toContain(`"${RUNTIME_CONFIG_STATE_FIELDS.AGENT}": "${AGENT.CLAUDE_CODE}"`);

    const second = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error(second.error);
    expect(second.value.changed).toBe(false);
    expect(await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)).toBe(codexRaw);
    expect(await readFile(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH)).toBe(claudeCodeRaw);
  });

  it("preserves Codex TOML array-of-tables entries after the managed table", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const firstTaskName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const secondTaskName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
      [
        "[spx.harnessEnvironment]",
        "enabled = false",
        `productDir = "${productDir}"`,
        `agent = "${AGENT.CODEX}"`,
        `targetKind = "${RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT}"`,
        "",
        "[[tasks]]",
        `name = "${firstTaskName}"`,
        "",
        "[[tasks]]",
        `name = "${secondTaskName}"`,
        "",
      ].join("\n"),
    );

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const codexRaw = await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
    const codex = readRecord(parseToml(codexRaw));
    const tasks = codex.tasks;

    expect(tasks).toEqual([
      { name: firstTaskName },
      { name: secondTaskName },
    ]);
    const managedState = {
      [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
      [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
      [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CODEX,
      [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
    };
    const managedTable = stringifyToml({
      [RUNTIME_CONFIG_STATE_FIELDS.SPX]: { [RUNTIME_CONFIG_STATE_FIELDS.HARNESS_ENVIRONMENT]: managedState },
    }).trimEnd();
    expect(codexRaw).toContain(`${managedTable}\n\n[[tasks]]`);
    expect(readManagedRuntimeConfigState(codex)).toEqual(managedState);
  });

  it("preserves Codex TOML comments between the managed table and the next table", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const preservedComment = `# ${sampleConfigTestValue(CONFIG_TEST_GENERATOR.key())}`;
    const taskName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
      [
        "[spx.harnessEnvironment]",
        "enabled = false",
        `productDir = "${productDir}"`,
        `agent = "${AGENT.CODEX}"`,
        `targetKind = "${RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT}"`,
        "",
        preservedComment,
        "",
        "[[tasks]]",
        `name = "${taskName}"`,
        "",
      ].join("\n"),
    );

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const codexRaw = await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
    expect(codexRaw).toContain(`\n${preservedComment}\n\n[[tasks]]`);
    expect(readRecord(parseToml(codexRaw)).tasks).toEqual([{ name: taskName }]);
  });

  it("does not split managed Codex TOML replacement at multiline array continuation values", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const taskName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const matrixField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
      [
        "[spx.harnessEnvironment]",
        "enabled = false",
        `productDir = "${productDir}"`,
        `agent = "${AGENT.CODEX}"`,
        `targetKind = "${RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT}"`,
        `${matrixField} = [`,
        "  [\"nested\"],",
        "]",
        "",
        "[[tasks]]",
        `name = "${taskName}"`,
        "",
      ].join("\n"),
    );

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const codexRaw = await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
    const codex = readRecord(parseToml(codexRaw));
    expect(codex.tasks).toEqual([{ name: taskName }]);
    const managedState = readManagedRuntimeConfigState(codex);
    expect(managedState[matrixField]).toBeUndefined();
    expect(managedState).toEqual({
      [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
      [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
      [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CODEX,
      [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
    });
  });

  it("does not split managed Codex TOML replacement at table-like text inside multiline strings", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const userField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const taskName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
      [
        "[spx.harnessEnvironment]",
        "enabled = false",
        `productDir = "${productDir}"`,
        `agent = "${AGENT.CODEX}"`,
        `targetKind = "${RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT}"`,
        `${userField} = """`,
        "[[tasks]]",
        "\"\"\"",
        "",
        "[[tasks]]",
        `name = "${taskName}"`,
        "",
      ].join("\n"),
    );

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const codex = readRecord(parseToml(await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)));
    expect(codex[userField]).toBeUndefined();
    expect(codex.tasks).toEqual([{ name: taskName }]);
  });

  it("ignores TOML comment tails after multiline strings close", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const userField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const taskName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
      [
        "[spx.harnessEnvironment]",
        "enabled = false",
        `productDir = "${productDir}"`,
        `agent = "${AGENT.CODEX}"`,
        `targetKind = "${RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT}"`,
        `${userField} = """`,
        "body",
        "\"\"\" # \"\"\"",
        "",
        "[[tasks]]",
        `name = "${taskName}"`,
        "",
      ].join("\n"),
    );

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const codex = readRecord(parseToml(await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)));
    expect(codex[userField]).toBeUndefined();
    expect(codex.tasks).toEqual([{ name: taskName }]);
  });

  it("ignores ordinary TOML strings when finding the existing managed Codex table", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const literalField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const literalValue = "\"\"\"";
    const basicField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const basicValue = "'''";
    const taskName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
      [
        `${literalField} = '${literalValue}'`,
        `${basicField} = "${basicValue}"`,
        "",
        "[spx.harnessEnvironment]",
        "enabled = false",
        `productDir = "${productDir}"`,
        `agent = "${AGENT.CODEX}"`,
        `targetKind = "${RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT}"`,
        "",
        "[[tasks]]",
        `name = "${taskName}"`,
        "",
      ].join("\n"),
    );

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const codexRaw = await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
    const codex = readRecord(parseToml(codexRaw));
    expect(codexRaw.match(/\[spx\.harnessEnvironment\]/gu)).toHaveLength(1);
    expect(codex[literalField]).toBe(literalValue);
    expect(codex[basicField]).toBe(basicValue);
    expect(codex.tasks).toEqual([{ name: taskName }]);
  });

  it("preserves user TOML tables with quoted path segments after the managed table", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const tableRoot = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const hashSegment = `${sampleConfigTestValue(CONFIG_TEST_GENERATOR.key())}#segment`;
    const bracketSegment = `${sampleConfigTestValue(CONFIG_TEST_GENERATOR.key())}]segment`;
    const hashField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const bracketField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const hashValue = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const bracketValue = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
      [
        "[spx.harnessEnvironment]",
        "enabled = false",
        `productDir = "${productDir}"`,
        `agent = "${AGENT.CODEX}"`,
        `targetKind = "${RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT}"`,
        "",
        `[${tableRoot}."${hashSegment}"]`,
        `${hashField} = "${hashValue}"`,
        "",
        `[${tableRoot}."${bracketSegment}"]`,
        `${bracketField} = "${bracketValue}"`,
        "",
      ].join("\n"),
    );

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const codex = readRecord(parseToml(await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)));
    const tableRootRecord = readRecord(codex[tableRoot]);
    const hashTable = readRecord(tableRootRecord[hashSegment]);
    const bracketTable = readRecord(tableRootRecord[bracketSegment]);
    expect(hashTable[hashField]).toBe(hashValue);
    expect(bracketTable[bracketField]).toBe(bracketValue);
  });

  it("ignores TOML comments when finding the existing managed Codex table", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const taskName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
      [
        "# \"\"\"",
        "",
        "[spx.harnessEnvironment]",
        "enabled = false",
        `productDir = "${productDir}"`,
        `agent = "${AGENT.CODEX}"`,
        `targetKind = "${RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT}"`,
        "",
        "[[tasks]]",
        `name = "${taskName}"`,
        "",
      ].join("\n"),
    );

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const codexRaw = await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
    const codex = readRecord(parseToml(codexRaw));
    const managedTableOccurrences = codexRaw.match(/\[spx\.harnessEnvironment\]/gu);
    expect(managedTableOccurrences).toHaveLength(1);
    expect(codex.tasks).toEqual([{ name: taskName }]);
    expect(readManagedRuntimeConfigState(codex)).toEqual({
      [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
      [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
      [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CODEX,
      [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
    });
  });

  it("normalizes an inline Codex managed TOML assignment to the managed table", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const userField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const userValue = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CODEX_RUNTIME_CONFIG_RELATIVE_PATH,
      [
        `${RUNTIME_CONFIG_STATE_FIELDS.SPX}.${RUNTIME_CONFIG_STATE_FIELDS.HARNESS_ENVIRONMENT} = { ${RUNTIME_CONFIG_STATE_FIELDS.ENABLED} = false, ${RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR} = "${productDir}", ${RUNTIME_CONFIG_STATE_FIELDS.AGENT} = "${AGENT.CODEX}", ${RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND} = "${RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT}" }`,
        `${userField} = "${userValue}"`,
        "",
      ].join("\n"),
    );

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const codex = readRecord(parseToml(await readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)));
    expect(codex[userField]).toBe(userValue);
    expect(readManagedRuntimeConfigState(codex)).toEqual({
      [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
      [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
      [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CODEX,
      [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
    });
  });

  it("keeps Claude Code JSON unchanged when managed state is already the first key", async () => {
    const userField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const userValue = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const harnessEnvironment: HarnessEnvironmentConfig = {
      ...harnessEnvironmentConfigDescriptor.defaults,
      agents: {
        [AGENT.CODEX]: {
          ...harnessEnvironmentConfigDescriptor.defaults.agents[AGENT.CODEX],
          enabled: false,
        },
        [AGENT.CLAUDE_CODE]: {
          ...harnessEnvironmentConfigDescriptor.defaults.agents[AGENT.CLAUDE_CODE],
          enabled: true,
        },
      },
    };

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    const existing = `${
      JSON.stringify(
        {
          [RUNTIME_CONFIG_STATE_FIELDS.SPX]: {
            [RUNTIME_CONFIG_STATE_FIELDS.HARNESS_ENVIRONMENT]: {
              [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
              [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
              [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CLAUDE_CODE,
              [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
            },
          },
          [userField]: userValue,
        },
        null,
        2,
      )
    }\n`;
    await writeRaw(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH, existing);

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.changed).toBe(false);
    expect(result.value.files.map((file) => file.action)).toEqual([
      RUNTIME_CONFIG_ACTION.SKIP_DISABLED,
      RUNTIME_CONFIG_ACTION.UNCHANGED,
    ]);
    expect(await readFile(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH)).toBe(existing);
  });

  it("normalizes Claude Code managed state key order once and reruns unchanged", async () => {
    const userField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const userValue = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const spxUserField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const spxUserValue = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const harnessEnvironment: HarnessEnvironmentConfig = {
      ...harnessEnvironmentConfigDescriptor.defaults,
      agents: {
        [AGENT.CODEX]: {
          ...harnessEnvironmentConfigDescriptor.defaults.agents[AGENT.CODEX],
          enabled: false,
        },
        [AGENT.CLAUDE_CODE]: {
          ...harnessEnvironmentConfigDescriptor.defaults.agents[AGENT.CLAUDE_CODE],
          enabled: true,
        },
      },
    };

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    await writeRaw(
      CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH,
      `${
        JSON.stringify(
          {
            [userField]: userValue,
            [RUNTIME_CONFIG_STATE_FIELDS.SPX]: {
              [spxUserField]: spxUserValue,
              [RUNTIME_CONFIG_STATE_FIELDS.HARNESS_ENVIRONMENT]: {
                [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CLAUDE_CODE,
                [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
                [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
                [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
              },
            },
          },
          null,
          2,
        )
      }\n`,
    );

    const first = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error(first.error);
    expect(first.value.changed).toBe(true);
    expect(first.value.files.map((file) => file.action)).toEqual([
      RUNTIME_CONFIG_ACTION.SKIP_DISABLED,
      RUNTIME_CONFIG_ACTION.UPDATE,
    ]);

    const normalized = await readFile(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH);
    const normalizedConfig = readRecord(JSON.parse(normalized));
    const spxConfig = readRecord(normalizedConfig[RUNTIME_CONFIG_STATE_FIELDS.SPX]);

    expect(normalizedConfig[userField]).toBe(userValue);
    expect(spxConfig[spxUserField]).toBe(spxUserValue);
    expect(readManagedRuntimeConfigState(normalizedConfig)).toEqual({
      [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
      [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
      [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CLAUDE_CODE,
      [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
    });

    const second = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error(second.error);
    expect(second.value.changed).toBe(false);
    expect(second.value.files.map((file) => file.action)).toEqual([
      RUNTIME_CONFIG_ACTION.SKIP_DISABLED,
      RUNTIME_CONFIG_ACTION.UNCHANGED,
    ]);
    expect(await readFile(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH)).toBe(normalized);
  });

  it("reports invalid existing agent config before writing", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const malformedAgentConfig = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    const { productDir, deps, writeRaw } = createInMemoryAgentConfigEnv();

    await writeRaw(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH, malformedAgentConfig);

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH);
      expect(result.error).toContain(RUNTIME_CONFIG_ERROR_MESSAGES.INVALID_JSON);
    }
  });

  it("reports invalid existing Codex TOML before writing", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const malformedAgentConfig = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    const { productDir, deps, writeRaw } = createInMemoryAgentConfigEnv();

    await writeRaw(CODEX_RUNTIME_CONFIG_RELATIVE_PATH, malformedAgentConfig);

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
      expect(result.error).toContain(RUNTIME_CONFIG_ERROR_MESSAGES.INVALID_TOML);
    }
  });

  it("reports non-file-not-found read failures before writing", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const readFailureMessage = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const readError = new Error(readFailureMessage);

    const { productDir, deps } = createInMemoryAgentConfigEnv();

    const result = await reconcileRuntimeConfig({
      productDir,
      harnessEnvironment,
      deps: failingRuntimeConfig(deps, { readError }),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
      expect(result.error).toContain(readFailureMessage);
    }
  });

  it("reports parent-directory setup failures as reconciliation diagnostics", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const setupFailureMessage = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());

    const { productDir, deps } = createInMemoryAgentConfigEnv();

    const codexPath = runtimeConfigPath(productDir, AGENT.CODEX);
    const result = await reconcileRuntimeConfig({
      productDir,
      harnessEnvironment,
      deps: failingRuntimeConfig(deps, {
        failMkdirMessage: setupFailureMessage,
        failMkdirPath: dirname(codexPath),
      }),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(RUNTIME_CONFIG_ERROR_MESSAGES.PREPARE_DIRECTORY_FAILED);
      expect(result.error).toContain(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
      expect(result.error).toContain(setupFailureMessage);
      expect(result.error).not.toContain(RUNTIME_CONFIG_ERROR_MESSAGES.WRITE_FILE_FAILED);
    }
  });

  it("reports file write failures as reconciliation diagnostics", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const writeFailureMessage = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());

    const { productDir, deps } = createInMemoryAgentConfigEnv();

    const codexPath = runtimeConfigPath(productDir, AGENT.CODEX);
    const result = await reconcileRuntimeConfig({
      productDir,
      harnessEnvironment,
      deps: failingRuntimeConfig(deps, {
        failWriteMessage: writeFailureMessage,
        failWritePath: codexPath,
      }),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(RUNTIME_CONFIG_ERROR_MESSAGES.WRITE_FILE_FAILED);
      expect(result.error).toContain(CODEX_RUNTIME_CONFIG_RELATIVE_PATH);
      expect(result.error).toContain(writeFailureMessage);
      expect(result.error).not.toContain(RUNTIME_CONFIG_ERROR_MESSAGES.PREPARE_DIRECTORY_FAILED);
    }
  });

  it("rolls back earlier agent writes when a later agent write fails", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const writeFailureMessage = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());

    const { productDir, deps, readFile } = createInMemoryAgentConfigEnv();

    const claudeCodePath = runtimeConfigPath(productDir, AGENT.CLAUDE_CODE);
    const failing = failingRuntimeConfig(deps, {
      failWriteMessage: writeFailureMessage,
      failWritePath: claudeCodePath,
    });

    const result = await reconcileRuntimeConfig({
      productDir,
      harnessEnvironment,
      deps: failing,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH);
      expect(result.error).toContain(writeFailureMessage);
    }
    await expect(readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)).rejects.toThrow();
  });

  it("reports write and rollback diagnostics when rollback fails", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const writeFailureMessage = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const rollbackFailureMessage = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());

    const { productDir, deps, readFile } = createInMemoryAgentConfigEnv();

    const codexPath = runtimeConfigPath(productDir, AGENT.CODEX);
    const claudeCodePath = runtimeConfigPath(productDir, AGENT.CLAUDE_CODE);
    const failing = failingRuntimeConfig(deps, {
      failRemoveMessage: rollbackFailureMessage,
      failRemovePath: codexPath,
      failWriteMessage: writeFailureMessage,
      failWritePath: claudeCodePath,
    });

    const result = await reconcileRuntimeConfig({
      productDir,
      harnessEnvironment,
      deps: failing,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH);
      expect(result.error).toContain(writeFailureMessage);
      expect(result.error).toContain(RUNTIME_CONFIG_ERROR_MESSAGES.ROLLBACK_FAILED);
      expect(result.error).toContain(rollbackFailureMessage);
    }
    await expect(readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)).resolves.toContain(productDir);
  });

  it("continues rolling back remaining agent files after one rollback step fails", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const writeFailureMessage = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const rollbackFailureMessage = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());

    const { productDir, deps, readFile } = createInMemoryAgentConfigEnv();

    const claudeCodePath = runtimeConfigPath(productDir, AGENT.CLAUDE_CODE);
    const failing = failingRuntimeConfig(deps, {
      failRemoveMessage: rollbackFailureMessage,
      failRemovePath: claudeCodePath,
      failWriteMessage: writeFailureMessage,
      failWritePath: claudeCodePath,
    });

    const result = await reconcileRuntimeConfig({
      productDir,
      harnessEnvironment,
      deps: failing,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH);
      expect(result.error).toContain(writeFailureMessage);
      expect(result.error).toContain(RUNTIME_CONFIG_ERROR_MESSAGES.ROLLBACK_FAILED);
      expect(result.error).toContain(rollbackFailureMessage);
    }
    await expect(readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)).rejects.toThrow();
  });

  it("continues restoring previous agent file content after one restore step fails", async () => {
    const harnessEnvironment = enabledHarnessEnvironment();
    const originalCodex = stringifyToml({
      [sampleConfigTestValue(CONFIG_TEST_GENERATOR.key())]: sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar()),
    });
    const originalClaudeCode = `${
      JSON.stringify({
        [sampleConfigTestValue(CONFIG_TEST_GENERATOR.key())]: sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar()),
      })
    }\n`;
    const writeFailureMessage = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());

    const { productDir, deps, writeRaw, readFile } = createInMemoryAgentConfigEnv();

    const claudeCodePath = runtimeConfigPath(productDir, AGENT.CLAUDE_CODE);
    const failing = failingRuntimeConfig(deps, {
      failWriteMessage: writeFailureMessage,
      failWritePath: claudeCodePath,
    });
    await writeRaw(CODEX_RUNTIME_CONFIG_RELATIVE_PATH, originalCodex);
    await writeRaw(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH, originalClaudeCode);

    const result = await reconcileRuntimeConfig({
      productDir,
      harnessEnvironment,
      deps: failing,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH);
      expect(result.error).toContain(writeFailureMessage);
    }
    await expect(readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)).resolves.toBe(originalCodex);
  });

  it("skips disabled agents without deleting or writing their agent files", async () => {
    const harnessEnvironment: HarnessEnvironmentConfig = {
      ...harnessEnvironmentConfigDescriptor.defaults,
      agents: {
        [AGENT.CODEX]: {
          ...harnessEnvironmentConfigDescriptor.defaults.agents[AGENT.CODEX],
          enabled: false,
        },
        [AGENT.CLAUDE_CODE]: {
          ...harnessEnvironmentConfigDescriptor.defaults.agents[AGENT.CLAUDE_CODE],
          enabled: true,
        },
      },
    };

    const { productDir, deps, readFile } = createInMemoryAgentConfigEnv();

    const result = await reconcileRuntimeConfig({ productDir, harnessEnvironment, deps });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.files.map((file) => file.action)).toEqual([
      RUNTIME_CONFIG_ACTION.SKIP_DISABLED,
      RUNTIME_CONFIG_ACTION.CREATE,
    ]);
    await expect(readFile(CODEX_RUNTIME_CONFIG_RELATIVE_PATH)).rejects.toThrow();
    expect(readManagedRuntimeConfigState(JSON.parse(await readFile(CLAUDE_CODE_RUNTIME_CONFIG_RELATIVE_PATH))))
      .toEqual({
        [RUNTIME_CONFIG_STATE_FIELDS.ENABLED]: true,
        [RUNTIME_CONFIG_STATE_FIELDS.PRODUCT_DIR]: productDir,
        [RUNTIME_CONFIG_STATE_FIELDS.AGENT]: AGENT.CLAUDE_CODE,
        [RUNTIME_CONFIG_STATE_FIELDS.TARGET_KIND]: RUNTIME_CONFIG_TARGET_KIND.INVOKING_AGENT,
      });
  });
});
