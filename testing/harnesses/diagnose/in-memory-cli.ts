/**
 * In-memory diagnose CLI test harness — builds one in-memory workspace holding the
 * manifests and config directories the L1 CLI scenarios read, and invokes the real
 * `spx diagnose` Commander descriptor and `diagnoseCommand` pipeline over injected
 * in-memory probes and file trees with no subprocesses and no filesystem I/O.
 *
 * @module testing/harnesses/diagnose/in-memory-cli
 */

import fc from "fast-check";
import { join } from "node:path";

import { type Command, CommanderError } from "commander";

import {
  createMethodologyContextProbe,
  createWorktreePoolSnapshotProvider,
  sessionEnvironmentProbeFromSnapshotProvider,
  sessionStoreProbeFromSnapshotProvider,
  worktreePoolProbeFromSnapshotProvider,
} from "@/commands/diagnose/probes";
import { DEFAULT_CONFIG_FILENAME } from "@/config/index";
import { DEFAULT_METHODOLOGY_SOURCE, METHODOLOGY_CONFIG_FIELDS, METHODOLOGY_SECTION } from "@/config/methodology";
import { marketplaceInstallRunner } from "@/domains/diagnose/checks/marketplace-install";
import { methodologyContextRunner } from "@/domains/diagnose/checks/methodology-context";
import { sessionEnvironmentRunner } from "@/domains/diagnose/checks/session-environment";
import { sessionStoreRunner } from "@/domains/diagnose/checks/session-store";
import { spxReachabilityRunner } from "@/domains/diagnose/checks/spx-reachability";
import { worktreePoolRunner } from "@/domains/diagnose/checks/worktree-pool";
import { DIAGNOSE_CONFIG_FIELDS, DIAGNOSE_SECTION } from "@/domains/diagnose/config";
import type { CheckRegistry } from "@/domains/diagnose/engine";
import { CHECK_NAME } from "@/domains/diagnose/manifest";
import { createDiagnoseDomain, DIAGNOSE_CLI } from "@/interfaces/cli/diagnose";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { MAX_CLI_ARGUMENT_DISPLAY_LENGTH } from "@/lib/sanitize-cli-argument";
import { arbitraryManifestFacts, arbitrarySpxFloor, manifestJson } from "@testing/generators/diagnose/manifest";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import { METHODOLOGY_FIXTURE_VERSION } from "@testing/harnesses/spec/context";
import { createInMemoryFileTree, type InMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { createProcessTable } from "@testing/harnesses/worktree/process-table";

export interface InMemoryDiagnoseCliRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export interface InMemoryDiagnoseRunOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly isStdoutTty?: boolean;
}

export interface InMemoryDiagnoseWorkspace {
  readonly spxReachabilityManifest: string;
  readonly spxFloor: string;
  readonly allChecksManifest: string;
  readonly controlByte: string;
  readonly absentControlBytePath: string;
  readonly absentLongPath: string;
  readonly controlByteCheckManifest: string;
  readonly configuredDir: string;
  readonly configuredFloor: string;
  readonly methodologyUnusedDir: string;
  readonly methodologyInvalidDir: string;
  readonly malformedPrecedenceDir: string;
  readonly bareDir: string;
  readonly noColorEnv: Readonly<Record<string, string | undefined>>;
  run(args: readonly string[], options?: InMemoryDiagnoseRunOptions): Promise<InMemoryDiagnoseCliRun>;
}

const IN_MEMORY_ROOT = "/in-memory-diagnose-cli";
const CONFIGURED_FLOOR = "0.0.0";
const INVALID_METHODOLOGY_SOURCE = "../not-a-methodology-source";
const BELL_CONTROL_CODE_POINT = 7;

class DiagnoseDescriptorExit extends Error {
  constructor(readonly exitCode: number) {
    super(`The diagnose descriptor exited with ${exitCode}`);
  }
}

function applyExitOverride(
  command: Command,
  writeOut: (output: string) => void,
  writeErr: (output: string) => void,
): void {
  command.exitOverride().configureOutput({ writeOut, writeErr });
  for (const subcommand of command.commands) {
    applyExitOverride(subcommand, writeOut, writeErr);
  }
}

function createInMemoryDiagnoseRegistry(
  files: InMemoryFileTree,
  installedSpxVersion: string,
  env: Readonly<Record<string, string | undefined>>,
): (productDir: string, methodologyTreeRoot: string | undefined) => CheckRegistry {
  return (productDir, methodologyTreeRoot) => {
    const worktreePoolSnapshot = createWorktreePoolSnapshotProvider({
      env,
      gatherGitFacts: () => Promise.resolve(null),
      fs: createInMemoryHookFileSystem().claims,
      processTable: createProcessTable({ host: "", processes: new Map() }),
    });
    return {
      [CHECK_NAME.SPX_REACHABILITY]: spxReachabilityRunner({
        probe: () =>
          Promise.resolve({
            errored: false,
            resolvedPath: "/in-memory/bin/spx",
            version: installedSpxVersion,
          }),
      }),
      [CHECK_NAME.SESSION_ENVIRONMENT]: sessionEnvironmentRunner(
        sessionEnvironmentProbeFromSnapshotProvider(worktreePoolSnapshot, env),
      ),
      [CHECK_NAME.WORKTREE_POOL]: worktreePoolRunner(worktreePoolProbeFromSnapshotProvider(worktreePoolSnapshot)),
      [CHECK_NAME.SESSION_STORE]: sessionStoreRunner(
        sessionStoreProbeFromSnapshotProvider(worktreePoolSnapshot, {
          resolveSpx: () => null,
        }),
      ),
      [CHECK_NAME.MARKETPLACE_INSTALL]: marketplaceInstallRunner({
        probe: () =>
          Promise.resolve({
            errored: false,
            surfacePresent: false,
            unregistered: false,
            drifted: false,
          }),
      }),
      [CHECK_NAME.METHODOLOGY_CONTEXT]: methodologyContextRunner(
        createMethodologyContextProbe({
          treeRoot: methodologyTreeRoot,
          productDir,
          configFiles: files,
          fs: {
            realPath: (path) => Promise.resolve(path),
            readFile: (path) => files.readText(path),
            readDirectoryNames: (path) =>
              files.readDirectory(path).then((entries) =>
                entries.filter((entry) => entry.isDirectory).map((entry) => entry.name)
              ),
          },
        }),
      ),
    };
  };
}

/** Builds one in-memory workspace holding every manifest and config fixture needed by the diagnose L1 suite. */
export async function createInMemoryDiagnoseWorkspace(): Promise<InMemoryDiagnoseWorkspace> {
  const files = createInMemoryFileTree();
  const [spxFloor, installedSpxVersion] = fc.sample(arbitrarySpxFloor(), { numRuns: 2, seed: 7 });
  const [facts] = fc.sample(arbitraryManifestFacts(), { numRuns: 1, seed: 7 });
  const controlByte = String.fromCodePoint(BELL_CONTROL_CODE_POINT);
  const longInfix = sampleGeneratedValue(arbitraryDomainLiteral()).repeat(MAX_CLI_ARGUMENT_DISPLAY_LENGTH);

  const spxReachabilityManifest = join(IN_MEMORY_ROOT, "spx-reachability.json");
  const allChecksManifest = join(IN_MEMORY_ROOT, "all-checks.json");
  const controlByteCheckManifest = join(IN_MEMORY_ROOT, "control-byte-check.json");
  const absentControlBytePath = join(IN_MEMORY_ROOT, `manifest${controlByte}.json`);
  const absentLongPath = join(IN_MEMORY_ROOT, `manifest${longInfix}.json`);

  const configuredDir = join(IN_MEMORY_ROOT, "configured");
  const methodologyUnusedDir = join(IN_MEMORY_ROOT, "methodology-unused");
  const methodologyInvalidDir = join(IN_MEMORY_ROOT, "methodology-invalid");
  const malformedPrecedenceDir = join(IN_MEMORY_ROOT, "malformed-precedence");
  const bareDir = join(IN_MEMORY_ROOT, "bare");

  for (
    const dir of [
      IN_MEMORY_ROOT,
      configuredDir,
      methodologyUnusedDir,
      methodologyInvalidDir,
      malformedPrecedenceDir,
      bareDir,
    ]
  ) {
    files.writeDirectory(dir);
  }

  const configuredConfig = [
    `${DIAGNOSE_SECTION}:`,
    `  ${DIAGNOSE_CONFIG_FIELDS.SPX_FLOOR}: "${CONFIGURED_FLOOR}"`,
    `  ${DIAGNOSE_CONFIG_FIELDS.CHECKS}: ["${CHECK_NAME.SPX_REACHABILITY}"]`,
  ].join("\n");

  const methodologyUnusedConfig = [
    `${DIAGNOSE_SECTION}:`,
    `  ${DIAGNOSE_CONFIG_FIELDS.SPX_FLOOR}: "${CONFIGURED_FLOOR}"`,
    `  ${DIAGNOSE_CONFIG_FIELDS.CHECKS}: ["${CHECK_NAME.SPX_REACHABILITY}"]`,
    `${METHODOLOGY_SECTION}:`,
    `  ${METHODOLOGY_CONFIG_FIELDS.SOURCE}: "${INVALID_METHODOLOGY_SOURCE}"`,
    `  ${METHODOLOGY_CONFIG_FIELDS.VERSION}: "${METHODOLOGY_FIXTURE_VERSION}"`,
  ].join("\n");

  const methodologyInvalidConfig = [
    `${METHODOLOGY_SECTION}:`,
    `  ${METHODOLOGY_CONFIG_FIELDS.SOURCE}: "${INVALID_METHODOLOGY_SOURCE}"`,
    `  ${METHODOLOGY_CONFIG_FIELDS.VERSION}: "${METHODOLOGY_FIXTURE_VERSION}"`,
  ].join("\n");

  const malformedDiagnoseConfig = [
    `${DIAGNOSE_SECTION}:`,
    `  ${DIAGNOSE_CONFIG_FIELDS.CHECKS}: [42]`,
  ].join("\n");

  await Promise.all([
    files.writeText(
      spxReachabilityManifest,
      JSON.stringify({ checks: [CHECK_NAME.SPX_REACHABILITY], spx_floor: spxFloor }),
    ),
    files.writeText(
      allChecksManifest,
      manifestJson({
        ...facts,
        checks: Object.values(CHECK_NAME),
        methodologySource: DEFAULT_METHODOLOGY_SOURCE,
        methodologyVersion: METHODOLOGY_FIXTURE_VERSION,
      }),
    ),
    files.writeText(
      controlByteCheckManifest,
      JSON.stringify({ checks: [`${CHECK_NAME.SPX_REACHABILITY}${controlByte}`] }),
    ),
    files.writeText(join(configuredDir, DEFAULT_CONFIG_FILENAME), `${configuredConfig}\n`),
    files.writeText(join(methodologyUnusedDir, DEFAULT_CONFIG_FILENAME), `${methodologyUnusedConfig}\n`),
    files.writeText(join(methodologyInvalidDir, DEFAULT_CONFIG_FILENAME), `${methodologyInvalidConfig}\n`),
    files.writeText(join(malformedPrecedenceDir, DEFAULT_CONFIG_FILENAME), `${malformedDiagnoseConfig}\n`),
  ]);

  const run = async (
    args: readonly string[],
    options?: InMemoryDiagnoseRunOptions,
  ): Promise<InMemoryDiagnoseCliRun> => {
    let stdout = "";
    let stderr = "";
    let exitCode = 0;
    const cwd = options?.cwd ?? bareDir;
    const env = options?.env ?? {};
    const writeStdout = (output: string): void => {
      stdout += output;
    };
    const writeStderr = (output: string): void => {
      stderr += output;
    };
    const domain = createDiagnoseDomain({
      registry: createInMemoryDiagnoseRegistry(files, installedSpxVersion, env),
      fs: { readFile: (path) => files.readText(path) },
      configFiles: files,
      env,
      isStdoutTty: () => options?.isStdoutTty ?? false,
    });
    const program = createCliProgram({
      domains: [domain],
      processCwd: () => cwd,
      resolveProductDir: (dir) => ({ productDir: dir }),
      writeStdout,
      writeStderr,
      setExitCode: (code) => {
        exitCode = code;
      },
      exit: (code): never => {
        throw new DiagnoseDescriptorExit(code);
      },
    });
    applyExitOverride(program, writeStdout, writeStderr);
    try {
      await program.parseAsync([DIAGNOSE_CLI.COMMAND, ...args], { from: SPX_COMMANDER_PARSE_SOURCE });
    } catch (error: unknown) {
      if (error instanceof DiagnoseDescriptorExit) exitCode = error.exitCode;
      else if (error instanceof CommanderError) exitCode = error.exitCode;
      else throw error;
    }
    return { stdout, stderr, exitCode };
  };

  return {
    spxReachabilityManifest,
    spxFloor,
    allChecksManifest,
    controlByte,
    absentControlBytePath,
    absentLongPath,
    controlByteCheckManifest,
    configuredDir,
    configuredFloor: CONFIGURED_FLOOR,
    methodologyUnusedDir,
    methodologyInvalidDir,
    malformedPrecedenceDir,
    bareDir,
    noColorEnv: { NO_COLOR: "1" },
    run,
  };
}
