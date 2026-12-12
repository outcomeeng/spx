import { describe, expect, it } from "vitest";

import { allCommand } from "@/commands/validation/all";
import { circularCommand } from "@/commands/validation/circular";
import { knipCommand } from "@/commands/validation/knip";
import { lintCommand } from "@/commands/validation/lint";
import { literalCommand } from "@/commands/validation/literal";
import {
  formatTypeScriptAbsentSkipMessage,
  VALIDATION_EXIT_CODES,
  VALIDATION_STAGE_DISPLAY_NAMES,
} from "@/commands/validation/messages";
import { VALIDATION_RUNTIME_ANTI_MARKERS } from "@/commands/validation/runtime-diagnostics";
import type { ValidationCommandResult } from "@/commands/validation/types";
import { typescriptCommand } from "@/commands/validation/typescript";
import { resolveConfig } from "@/config/index";
import { detectTypeScript } from "@/validation/discovery/index";
import type { ValidationStage, ValidationStageContext } from "@/validation/languages/types";
import { typescriptValidationLanguage } from "@/validation/languages/typescript";
import { withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";

function runInMemoryTypeScriptStage(
  stageName: string,
  context: ValidationStageContext,
  env: Parameters<Parameters<typeof withLiteralFixtureEnv>[1]>[0],
): Promise<ValidationCommandResult> {
  const detect = (dir: string) => detectTypeScript(dir, env.languageDetectionDeps);
  const rejectToolInvocation = async (): Promise<never> => {
    throw new Error(`Unexpected tool invocation when TypeScript is absent: ${stageName}`);
  };

  switch (stageName) {
    case VALIDATION_STAGE_DISPLAY_NAMES.CIRCULAR:
      return circularCommand(
        { cwd: context.cwd, scope: context.scope, files: context.files, quiet: context.quiet, json: context.json },
        {
          detectTypeScript: detect,
          files: env.files,
          scopeDeps: env.scopeDeps,
          validateCircularDependencies: rejectToolInvocation,
        },
      );
    case VALIDATION_STAGE_DISPLAY_NAMES.KNIP:
      return knipCommand(
        {
          cwd: context.cwd,
          scope: context.scope,
          files: context.files,
          quiet: context.quiet,
          json: context.json,
          streamedPipelineOutput: true,
          outputStreams: context.outputStreams,
        },
        {
          detectTypeScript: detect,
          discoverTool: rejectToolInvocation,
          validateKnip: rejectToolInvocation,
          files: env.files,
          scopeDeps: env.scopeDeps,
        },
      );
    case VALIDATION_STAGE_DISPLAY_NAMES.ESLINT:
      return lintCommand(
        {
          cwd: context.cwd,
          scope: context.scope,
          files: context.files,
          fix: context.fix,
          quiet: context.quiet,
          json: context.json,
          streamedPipelineOutput: true,
          outputStreams: context.outputStreams,
        },
        {
          detectTypeScript: detect,
          discoverTool: rejectToolInvocation,
          resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, env.files),
          validateESLint: rejectToolInvocation,
          scopeDeps: env.scopeDeps,
        },
      );
    case VALIDATION_STAGE_DISPLAY_NAMES.TYPESCRIPT:
      return typescriptCommand(
        {
          cwd: context.cwd,
          scope: context.scope,
          files: context.files,
          quiet: context.quiet,
          json: context.json,
          streamedPipelineOutput: true,
          outputStreams: context.outputStreams,
        },
        {
          detectTypeScript: detect,
          discoverTool: rejectToolInvocation,
          validateTypeScript: rejectToolInvocation,
          files: env.files,
          scopeDeps: env.scopeDeps,
        },
      );
    case VALIDATION_STAGE_DISPLAY_NAMES.LITERAL:
      return literalCommand(
        { cwd: context.cwd, scope: context.scope, files: context.files, quiet: context.quiet, json: context.json },
        {
          detectTypeScript: detect,
          files: env.files,
          scopeDeps: env.scopeDeps,
          validateLiteralReuse: rejectToolInvocation,
        },
      );
    default:
      throw new Error(`Unhandled TypeScript validation stage: ${stageName}`);
  }
}

describe("TypeScript validation stages when TypeScript is absent", () => {
  it("reports every registered TypeScript stage as skipped and exits zero", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw("pyproject.toml", "[project]\nname = \"sample\"\n");
      const validationStages: ValidationStage[] = typescriptValidationLanguage.stages.map((stage) => ({
        ...stage,
        run: (context) => runInMemoryTypeScriptStage(stage.name, context, env),
      }));

      const result = await allCommand({
        cwd: env.productDir,
        validationStages,
      });

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      for (const stage of typescriptValidationLanguage.stages) {
        expect(result.output).toContain(formatTypeScriptAbsentSkipMessage(stage.name));
      }
      for (const antiMarker of Object.values(VALIDATION_RUNTIME_ANTI_MARKERS)) {
        expect(result.output).not.toContain(antiMarker);
      }
    });
  });
});
