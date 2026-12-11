/**
 * Diagnose CLI test harness — builds one shared temporary workspace holding the
 * manifests and config directories the L2 CLI scenarios read, and invokes the
 * built `spx diagnose` CLI subprocess against them.
 *
 * @module testing/harnesses/diagnose/cli
 */

import fc from "fast-check";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { execa } from "execa";

import { DEFAULT_CONFIG_FILENAME } from "@/config/index";
import { DEFAULT_METHODOLOGY_SOURCE, METHODOLOGY_CONFIG_FIELDS, METHODOLOGY_SECTION } from "@/config/methodology";
import { DIAGNOSE_CONFIG_FIELDS, DIAGNOSE_SECTION } from "@/domains/diagnose/config";
import { CHECK_NAME } from "@/domains/diagnose/manifest";
import { DIAGNOSE_CLI } from "@/interfaces/cli/diagnose";
import { MAX_CLI_ARGUMENT_DISPLAY_LENGTH } from "@/lib/sanitize-cli-argument";
import { arbitraryManifestFacts, arbitrarySpxFloor, manifestJson } from "@testing/generators/diagnose/manifest";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CLI_PATH, NODE_EXECUTABLE } from "@testing/harnesses/constants";
import { METHODOLOGY_FIXTURE_VERSION } from "@testing/harnesses/spec/context";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";

export interface DiagnoseCliRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export interface SharedDiagnoseWorkspace {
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
  readonly noColorEnv: NodeJS.ProcessEnv;
  dispose(): Promise<void>;
}

const DIAGNOSE_TEMP_PREFIX = "diagnose-cli-";
const CONFIGURED_FLOOR = "0.0.0";
const INVALID_METHODOLOGY_SOURCE = "../not-a-methodology-source";
const BELL_CONTROL_CODE_POINT = 7;

export async function runDiagnoseCli(
  args: readonly string[],
  options?: { readonly env?: NodeJS.ProcessEnv; readonly cwd?: string },
): Promise<DiagnoseCliRun> {
  const result = await execa(NODE_EXECUTABLE, [CLI_PATH, DIAGNOSE_CLI.COMMAND, ...args], {
    reject: false,
    extendEnv: options?.env === undefined,
    env: options?.env,
    cwd: options?.cwd,
  });
  return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode ?? 1 };
}

export function isolatedDiagnoseEnvironment(home: string): NodeJS.ProcessEnv {
  return {
    HOME: home,
    PATH: process.env.PATH,
  };
}

/** Builds one shared temporary workspace containing every manifest and config fixture needed by the diagnose L2 suite. */
export async function createSharedDiagnoseWorkspace(): Promise<SharedDiagnoseWorkspace> {
  const root = await createTempDir(DIAGNOSE_TEMP_PREFIX);
  try {
    const [spxFloor] = fc.sample(arbitrarySpxFloor(), { numRuns: 1, seed: 7 });
    const [facts] = fc.sample(arbitraryManifestFacts(), { numRuns: 1, seed: 7 });
    const controlByte = String.fromCodePoint(BELL_CONTROL_CODE_POINT);
    const longInfix = sampleGeneratedValue(arbitraryDomainLiteral()).repeat(MAX_CLI_ARGUMENT_DISPLAY_LENGTH);

    const spxReachabilityManifest = join(root, "spx-reachability.json");
    const allChecksManifest = join(root, "all-checks.json");
    const controlByteCheckManifest = join(root, "control-byte-check.json");
    const absentControlBytePath = join(root, `manifest${controlByte}.json`);
    const absentLongPath = join(root, `manifest${longInfix}.json`);

    const configuredDir = join(root, "configured");
    const methodologyUnusedDir = join(root, "methodology-unused");
    const methodologyInvalidDir = join(root, "methodology-invalid");
    const malformedPrecedenceDir = join(root, "malformed-precedence");
    const bareDir = join(root, "bare");

    await Promise.all([
      mkdir(configuredDir, { recursive: true }),
      mkdir(methodologyUnusedDir, { recursive: true }),
      mkdir(methodologyInvalidDir, { recursive: true }),
      mkdir(malformedPrecedenceDir, { recursive: true }),
      mkdir(bareDir, { recursive: true }),
    ]);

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
      writeFile(
        spxReachabilityManifest,
        JSON.stringify({ checks: [CHECK_NAME.SPX_REACHABILITY], spx_floor: spxFloor }),
      ),
      writeFile(
        allChecksManifest,
        manifestJson({
          ...facts,
          checks: Object.values(CHECK_NAME),
          methodologySource: DEFAULT_METHODOLOGY_SOURCE,
          methodologyVersion: METHODOLOGY_FIXTURE_VERSION,
        }),
      ),
      writeFile(
        controlByteCheckManifest,
        JSON.stringify({ checks: [`${CHECK_NAME.SPX_REACHABILITY}${controlByte}`] }),
      ),
      writeFile(join(configuredDir, DEFAULT_CONFIG_FILENAME), `${configuredConfig}\n`),
      writeFile(join(methodologyUnusedDir, DEFAULT_CONFIG_FILENAME), `${methodologyUnusedConfig}\n`),
      writeFile(join(methodologyInvalidDir, DEFAULT_CONFIG_FILENAME), `${methodologyInvalidConfig}\n`),
      writeFile(join(malformedPrecedenceDir, DEFAULT_CONFIG_FILENAME), `${malformedDiagnoseConfig}\n`),
    ]);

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
      noColorEnv: { ...process.env, NO_COLOR: "1" },
      dispose: () => removeTempDir(root),
    };
  } catch (error) {
    await removeTempDir(root);
    throw error;
  }
}
