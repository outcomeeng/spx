import { describe, expect, it } from "vitest";

import { lintCommand } from "@/commands/validation/lint";
import {
  formatTypeScriptAbsentSkipMessage,
  VALIDATION_COMMAND_OUTPUT,
  VALIDATION_EXIT_CODES,
  VALIDATION_STAGE_DISPLAY_NAMES,
} from "@/commands/validation/messages";
import { VALIDATION_RUNTIME_ANTI_MARKERS } from "@/commands/validation/runtime-diagnostics";
import { resolveConfig } from "@/config/index";
import { createValidationDomain } from "@/interfaces/cli/validation";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import {
  createInMemoryCanonicalPathResolver,
  IN_MEMORY_VALIDATION_PRODUCT_DIR,
  runValidationInProcess,
} from "@testing/harnesses/validation/cli-in-memory";

const inMemoryProductContext = {
  processCwd: () => IN_MEMORY_VALIDATION_PRODUCT_DIR,
  resolveProductDir: () => ({ productDir: IN_MEMORY_VALIDATION_PRODUCT_DIR, isGitRepo: true }),
};

describe("lint validation in-memory scenarios", () => {
  it("reports an explicit skip with no npx prompt or downstream calls when TypeScript is absent", async () => {
    let discoverCalls = 0;
    let validateCalls = 0;
    const files = createInMemoryFileTree();
    files.writeDirectory(IN_MEMORY_VALIDATION_PRODUCT_DIR);

    const directResult = await lintCommand(
      { cwd: IN_MEMORY_VALIDATION_PRODUCT_DIR },
      {
        detectTypeScript: () => ({ present: false }),
        discoverTool: async () => {
          discoverCalls += 1;
          return {
            found: false,
            notFound: {
              tool: VALIDATION_STAGE_DISPLAY_NAMES.ESLINT,
              reason: VALIDATION_COMMAND_OUTPUT.ESLINT_MISSING_CONFIG,
            },
          };
        },
        resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, files),
        validateESLint: async () => {
          validateCalls += 1;
          return { success: true, output: "" };
        },
      },
    );

    expect(directResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(directResult.output).toContain(formatTypeScriptAbsentSkipMessage(VALIDATION_STAGE_DISPLAY_NAMES.ESLINT));
    expect(directResult.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
    expect(directResult.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
    expect(discoverCalls).toBe(0);
    expect(validateCalls).toBe(0);

    const domain = createValidationDomain({
      resolveCanonicalPath: createInMemoryCanonicalPathResolver({
        [IN_MEMORY_VALIDATION_PRODUCT_DIR]: IN_MEMORY_VALIDATION_PRODUCT_DIR,
      }),
      commandHandlers: {
        lint: (options) =>
          lintCommand(options, {
            detectTypeScript: () => ({ present: false }),
            discoverTool: async () => {
              discoverCalls += 1;
              return {
                found: false,
                notFound: {
                  tool: VALIDATION_STAGE_DISPLAY_NAMES.ESLINT,
                  reason: VALIDATION_COMMAND_OUTPUT.ESLINT_MISSING_CONFIG,
                },
              };
            },
            resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, files),
            validateESLint: async () => {
              validateCalls += 1;
              return { success: true, output: "" };
            },
          }),
      },
    });
    const cliResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.lint.commandName],
      { domain, ...inMemoryProductContext },
    );

    expect(cliResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(cliResult.stdout).toContain(formatTypeScriptAbsentSkipMessage(VALIDATION_STAGE_DISPLAY_NAMES.ESLINT));
    expect(`${cliResult.stdout}${cliResult.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
    expect(`${cliResult.stdout}${cliResult.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
    expect(discoverCalls).toBe(0);
    expect(validateCalls).toBe(0);
  });

  it("reports a missing config error and never invokes ESLint via npx when no flat config exists", async () => {
    let discoverCalls = 0;
    let validateCalls = 0;
    const files = createInMemoryFileTree();
    files.writeDirectory(IN_MEMORY_VALIDATION_PRODUCT_DIR);

    const directResult = await lintCommand(
      { cwd: IN_MEMORY_VALIDATION_PRODUCT_DIR },
      {
        detectTypeScript: () => ({ present: true }),
        discoverTool: async () => {
          discoverCalls += 1;
          return {
            found: false,
            notFound: {
              tool: VALIDATION_STAGE_DISPLAY_NAMES.ESLINT,
              reason: VALIDATION_COMMAND_OUTPUT.ESLINT_MISSING_CONFIG,
            },
          };
        },
        resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, files),
        validateESLint: async () => {
          validateCalls += 1;
          return { success: true, output: "" };
        },
      },
    );

    expect(directResult.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
    expect(directResult.output).toContain(VALIDATION_COMMAND_OUTPUT.ESLINT_MISSING_CONFIG);
    expect(directResult.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
    expect(directResult.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
    expect(discoverCalls).toBe(0);
    expect(validateCalls).toBe(0);

    const domain = createValidationDomain({
      resolveCanonicalPath: createInMemoryCanonicalPathResolver({
        [IN_MEMORY_VALIDATION_PRODUCT_DIR]: IN_MEMORY_VALIDATION_PRODUCT_DIR,
      }),
      commandHandlers: {
        lint: (options) =>
          lintCommand(options, {
            detectTypeScript: () => ({ present: true }),
            discoverTool: async () => {
              discoverCalls += 1;
              return {
                found: false,
                notFound: {
                  tool: VALIDATION_STAGE_DISPLAY_NAMES.ESLINT,
                  reason: VALIDATION_COMMAND_OUTPUT.ESLINT_MISSING_CONFIG,
                },
              };
            },
            resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, files),
            validateESLint: async () => {
              validateCalls += 1;
              return { success: true, output: "" };
            },
          }),
      },
    });
    const cliResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.lint.commandName],
      { domain, ...inMemoryProductContext },
    );

    expect(cliResult.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
    expect(`${cliResult.stdout}${cliResult.stderr}`).toContain(VALIDATION_COMMAND_OUTPUT.ESLINT_MISSING_CONFIG);
    expect(`${cliResult.stdout}${cliResult.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
    expect(`${cliResult.stdout}${cliResult.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
    expect(discoverCalls).toBe(0);
    expect(validateCalls).toBe(0);
  });
});
