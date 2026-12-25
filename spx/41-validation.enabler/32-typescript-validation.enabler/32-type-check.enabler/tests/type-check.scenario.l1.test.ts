import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { VALIDATION_RUNTIME_ANTI_MARKERS } from "@/commands/validation/runtime-diagnostics";
import {
  TYPESCRIPT_TOOL_DISCOVERY,
  TYPESCRIPT_VALIDATION_MESSAGES,
  typescriptCommand,
} from "@/commands/validation/typescript";
import { TSCONFIG_FILES } from "@/validation/config/scope";
import { TOOL_DISCOVERY } from "@/validation/discovery/constants";
import { detectTypeScript } from "@/validation/discovery/index";
import { validateTypeScript } from "@/validation/steps/typescript";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";
import {
  createGatedTypeScriptCommandDeps,
  createInMemoryTypeScriptStepDeps,
} from "@testing/harnesses/validation/type-check";

describe("spx validation typescript — in-memory gating and directory-operand scope scenarios", () => {
  it("skips cleanly without invoking tsc or npx on a bare product", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const result = await typescriptCommand({ cwd: env.productDir }, createGatedTypeScriptCommandDeps(env));

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.output).toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);
      expect(result.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
      expect(result.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
    });
  });

  it("skips cleanly without invoking tsc or npx on a Python-only product", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw("pyproject.toml", "[project]\nname = \"py-only\"\n");
      const result = await typescriptCommand({ cwd: env.productDir }, createGatedTypeScriptCommandDeps(env));

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.output).toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);
      expect(result.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
      expect(result.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
    });
  });

  it("skips cleanly without invoking tsc when TypeScript files exist without tsconfig.json", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "export const untypedProject = 1;\n",
      );
      const result = await typescriptCommand({ cwd: env.productDir }, createGatedTypeScriptCommandDeps(env));

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.output).toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);
      expect(result.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
      expect(result.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
    });
  });

  it("scopes a directory operand under default TypeScript includes and reports type-check failures", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const apiDirectory = join(
        VALIDATION_PIPELINE_DATA.sourceDirectoryName,
        VALIDATION_PIPELINE_DATA.narrowSourceDirectoryName,
      );
      const targetSourcePath = `${apiDirectory}/${VALIDATION_PIPELINE_DATA.cleanSourceFileName}`;
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({ compilerOptions: { strict: true } }),
      );
      await env.writeRaw(targetSourcePath, VALIDATION_PIPELINE_DATA.secondaryTypeErrorSourceContent);

      const inMemoryTscDeps = createInMemoryTypeScriptStepDeps(env);
      const toolPath = join(env.productDir, ...TYPESCRIPT_TOOL_DISCOVERY.PRODUCT_EXECUTABLE_SEGMENTS);
      const diagnosticMessage = `${targetSourcePath}(1,1): error TS2322`;
      const runner = new RecordingSpawnOptionsRunner({
        script: {
          closeCode: VALIDATION_EXIT_CODES.FAILURE,
          stderr: diagnosticMessage,
        },
      });

      const result = await typescriptCommand(
        { cwd: env.productDir, files: [apiDirectory] },
        {
          detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
          discoverTool: async () => ({
            found: true,
            location: {
              tool: TYPESCRIPT_TOOL_DISCOVERY.TOOL,
              path: toolPath,
              source: TOOL_DISCOVERY.SOURCES.PROJECT,
            },
          }),
          validateTypeScript: (context, options) =>
            validateTypeScript(context, { ...options, runner, deps: inMemoryTscDeps }),
          files: env.files,
          scopeDeps: env.scopeDeps,
        },
      );

      expect(result.exitCode).not.toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(runner.commands).toEqual([toolPath]);
      expect(result.output).toContain(targetSourcePath);
      expect(result.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
    });
  });
});
