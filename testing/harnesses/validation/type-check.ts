import { EventEmitter } from "node:events";
import { join } from "node:path";

import * as fc from "fast-check";
import { expect, it } from "vitest";

import { VALIDATION_RUNTIME_ANTI_MARKERS } from "@/commands/validation/runtime-diagnostics";
import {
  TYPESCRIPT_TOOL_DISCOVERY,
  TYPESCRIPT_VALIDATION_MESSAGES,
  typescriptCommand,
  type TypeScriptCommandDeps,
} from "@/commands/validation/typescript";
import { TSCONFIG_FILES } from "@/validation/config/scope";
import { detectTypeScript, discoverTool, type ToolDiscoveryDeps } from "@/validation/discovery";
import {
  forwardValidationSubprocessOutput,
  VALIDATION_SUBPROCESS_EVENTS,
  type ValidationWritableStream,
} from "@/validation/steps/subprocess-output";
import { type TypeScriptDeps, validateTypeScript } from "@/validation/steps/typescript";
import { VALIDATION_SCOPES } from "@/validation/types";
import {
  arbitraryDomainLiteral,
  LITERAL_TEST_GENERATOR,
  sampleLiteralTestValue,
} from "@testing/generators/literal/literal";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { type LiteralFixtureEnv, withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import {
  RecordingValidationChild,
  RejectingUnexpectedValidationSpawnRunner,
} from "@testing/harnesses/validation/subprocess";

const EXPECTED_PIPED_STDIO = "pipe";

class RecordingWritable implements ValidationWritableStream {
  readonly chunks: string[] = [];

  write(chunk: string | Uint8Array): boolean {
    this.chunks.push(Buffer.from(chunk).toString());
    return true;
  }
}

class BackpressuredWritable extends EventEmitter implements ValidationWritableStream {
  readonly chunks: string[] = [];

  write(chunk: string | Uint8Array): boolean {
    this.chunks.push(Buffer.from(chunk).toString());
    return false;
  }
}

export function registerTypeCheckComplianceTests(): void {
  it("gates TypeScript discovery and execution when the product has no tsconfig", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const detectionCalls: string[] = [];
      const deps: TypeScriptCommandDeps = {
        detectTypeScript: (productDir) => {
          detectionCalls.push(productDir);
          return detectTypeScript(productDir, env.languageDetectionDeps);
        },
        discoverTool: async () => {
          throw new Error("TypeScript discovery ran for an absent language");
        },
        validateTypeScript: async () => {
          throw new Error("TypeScript validation ran for an absent language");
        },
        files: env.files,
        scopeDeps: env.scopeDeps,
      };

      const result = await typescriptCommand({ cwd: env.productDir }, deps);

      expect(result.exitCode).toBe(0);
      expect(detectionCalls).toEqual([env.productDir]);
      expect(result.output).toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);
      expect(result.output).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
    });
  });

  it("gates TypeScript discovery and execution when TypeScript files exist without a tsconfig", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "export const value = 1;\n",
      );
      const detectionCalls: string[] = [];
      const deps: TypeScriptCommandDeps = {
        detectTypeScript: (productDir) => {
          detectionCalls.push(productDir);
          return detectTypeScript(productDir, env.languageDetectionDeps);
        },
        discoverTool: async () => {
          throw new Error("TypeScript discovery ran without a tsconfig");
        },
        validateTypeScript: async () => {
          throw new Error("TypeScript validation ran without a tsconfig");
        },
        files: env.files,
        scopeDeps: env.scopeDeps,
      };

      const result = await typescriptCommand({ cwd: env.productDir }, deps);

      expect(result.exitCode).toBe(0);
      expect(detectionCalls).toEqual([env.productDir]);
      expect(result.output).toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);
    });
  });

  it("spawns tsc with piped stdio so lifecycle handlers can observe parent output closure", async () => {
    const toolPath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
    const runner = new RejectingUnexpectedValidationSpawnRunner({
      command: toolPath,
      stdio: EXPECTED_PIPED_STDIO,
    });
    const result = await validateTypeScript(
      { scope: VALIDATION_SCOPES.FULL, productDir: "/in-memory-tsc-stdio" },
      { runner, toolPath },
    );

    expect(result.success).toBe(true);
    expect(runner.commands).toEqual([toolPath]);
    expect(runner.spawnOptions?.stdio).toEqual(EXPECTED_PIPED_STDIO);
  });

  it("spawns the product-first executable returned by TypeScript command discovery", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({ include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern] }),
      );
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "export const clean = true;\n",
      );
      const toolPath = join(env.productDir, ...TYPESCRIPT_TOOL_DISCOVERY.PRODUCT_EXECUTABLE_SEGMENTS);
      const bundledToolPath = join(env.productDir, TYPESCRIPT_TOOL_DISCOVERY.BUNDLED_EXECUTABLE);
      const discoveryDeps: ToolDiscoveryDeps = {
        resolveModule: (specifier) =>
          specifier === TYPESCRIPT_TOOL_DISCOVERY.BUNDLED_EXECUTABLE
            ? bundledToolPath
            : null,
        resolveImport: () => null,
        existsSync: (candidate) => candidate === toolPath,
        whichSync: () => null,
      };
      const runner = new RejectingUnexpectedValidationSpawnRunner({
        command: toolPath,
        stdio: EXPECTED_PIPED_STDIO,
      });
      const deps: TypeScriptCommandDeps = {
        detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
        discoverTool: (tool, options) => discoverTool(tool, { ...options, deps: discoveryDeps }),
        validateTypeScript: (context, options) => validateTypeScript(context, { ...options, runner }),
        files: env.files,
        scopeDeps: env.scopeDeps,
      };

      const result = await typescriptCommand({ cwd: env.productDir, quiet: true }, deps);

      expect(result.exitCode).toBe(0);
      expect(runner.commands).toEqual([toolPath]);
    });
  });

  it("forwards child stdout and stderr chunks through injected parent streams", () => {
    assertProperty(
      fc.tuple(arbitraryDomainLiteral(), arbitraryDomainLiteral()),
      ([stdoutChunk, stderrChunk]) => {
        const child = new RecordingValidationChild();
        const stdout = new RecordingWritable();
        const stderr = new RecordingWritable();

        forwardValidationSubprocessOutput(child, { stdout, stderr });
        child.stdout.write(stdoutChunk);
        child.stderr.write(stderrChunk);

        expect(stdout.chunks).toEqual([stdoutChunk]);
        expect(stderr.chunks).toEqual([stderrChunk]);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("pauses child output until the parent stream drains", () => {
    assertProperty(
      arbitraryDomainLiteral(),
      (stdoutChunk) => {
        const child = new RecordingValidationChild();
        const stdout = new BackpressuredWritable();
        const stderr = new RecordingWritable();

        forwardValidationSubprocessOutput(child, { stdout, stderr });
        child.stdout.write(stdoutChunk);
        expect(child.stdout.isPaused()).toBe(true);

        stdout.emit(VALIDATION_SUBPROCESS_EVENTS.DRAIN);
        expect(child.stdout.isPaused()).toBe(false);
        expect(stdout.chunks).toEqual([stdoutChunk]);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
}

export function createGatedTypeScriptCommandDeps(env: LiteralFixtureEnv): TypeScriptCommandDeps {
  return {
    detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
    discoverTool: async () => {
      throw new Error("TypeScript discovery ran without a tsconfig");
    },
    validateTypeScript: async () => {
      throw new Error("TypeScript validation ran without a tsconfig");
    },
    files: env.files,
    scopeDeps: env.scopeDeps,
  };
}

export function createInMemoryTypeScriptStepDeps(env: LiteralFixtureEnv): TypeScriptDeps {
  const writtenConfigs = new Map<string, string>();
  const mkdtempImpl = async (prefix: string): Promise<string> => `${prefix}in-memory`;
  const mkdirSyncImpl = (): undefined => undefined;
  const writeFileSyncImpl = (target: Parameters<TypeScriptDeps["writeFileSync"]>[0], data: unknown): void => {
    writtenConfigs.set(String(target), String(data));
  };
  const rmSyncImpl = (target: Parameters<TypeScriptDeps["rmSync"]>[0]): void => {
    writtenConfigs.delete(String(target));
  };
  return {
    existsSync: (candidate) => env.scopeDeps.existsSync(String(candidate)) || writtenConfigs.has(String(candidate)),
    mkdirSync: mkdirSyncImpl,
    mkdtemp: mkdtempImpl as TypeScriptDeps["mkdtemp"],
    writeFileSync: writeFileSyncImpl,
    rmSync: rmSyncImpl,
  };
}
