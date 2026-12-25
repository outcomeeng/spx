import { chmod, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { TYPESCRIPT_TOOL_DISCOVERY } from "@/commands/validation/typescript";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { EPIPE_EXIT_CODE, SIGTERM_NAME } from "@/lib/process-lifecycle";
import {
  TYPESCRIPT_VALIDATION_CONCERN,
  TYPESCRIPT_VALIDATION_STAGE_BY_CONCERN,
} from "@/validation/languages/typescript";
import { validationPipelineStages } from "@/validation/registry";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { CLI_PATH } from "@testing/harnesses/constants";
import { SPAWN_FIXTURE_STREAM_EVENTS } from "@testing/harnesses/process-lifecycle/spawn-fixture";

const CONTROLLED_TSC_EXECUTABLE_MODE = 0o755;
const CONTROLLED_TSC_WRITE_INTERVAL_MS = 1;
const CONTROLLED_TSC_SAFETY_TIMEOUT_MS = 2_000;
const CONTROLLED_TSC_EXIT_POLL_INTERVAL_MS = 10;
const CONTROLLED_TSC_EXIT_POLL_TIMEOUT_MS = CONTROLLED_TSC_SAFETY_TIMEOUT_MS + 1_000;
const CONTROLLED_TSC_SHEBANG = "#!/usr/bin/env node";
const CONTROLLED_TSC_FILESYSTEM_MODULE = "node:fs";
const CONTROLLED_TSC_STATE_FIELDS = {
  EXIT_OBSERVED: "exitObserved",
  STARTED_PID: "startedPid",
  TERMINATION_SIGNAL: "terminationSignal",
} as const;

export interface ControlledTscState {
  readonly exitObserved: boolean;
  readonly startedPid: number;
  readonly terminationSignal: NodeJS.Signals | null;
}

export function validationTypeScriptCommandArgs(): string[] {
  return [
    CLI_PATH,
    validationCliDefinition.domain.commandName,
    validationCliDefinition.subcommands.typescript.commandName,
  ];
}

export function validationTypeScriptOnlyPipelineArgs(): string[] {
  const typeScriptStageName = TYPESCRIPT_VALIDATION_STAGE_BY_CONCERN[TYPESCRIPT_VALIDATION_CONCERN.TYPE_CHECK];
  const unrelatedStageOverrides = validationPipelineStages
    .filter((stage) => stage.name !== typeScriptStageName)
    .map((stage) => stage.participation.override.flag);
  return [
    CLI_PATH,
    validationCliDefinition.domain.commandName,
    validationCliDefinition.subcommands.all.commandName,
    ...unrelatedStageOverrides,
  ];
}

export async function installControlledTsc(productDir: string, statePath: string, marker: string): Promise<void> {
  const toolPath = join(productDir, ...TYPESCRIPT_TOOL_DISCOVERY.PRODUCT_EXECUTABLE_SEGMENTS);
  await unlink(dirname(dirname(toolPath)));
  await mkdir(dirname(toolPath), { recursive: true });
  await mkdir(dirname(statePath), { recursive: true });
  await writeFile(
    toolPath,
    createControlledTscScript(statePath, marker),
    VALIDATION_PIPELINE_DATA.fixtureTextEncoding,
  );
  await chmod(toolPath, CONTROLLED_TSC_EXECUTABLE_MODE);
}

function createControlledTscScript(statePath: string, marker: string): string {
  const statePathLiteral = JSON.stringify(statePath);
  const markerLiteral = JSON.stringify(marker);
  const filesystemModuleLiteral = JSON.stringify(CONTROLLED_TSC_FILESYSTEM_MODULE);
  const stdoutErrorEventLiteral = JSON.stringify(SPAWN_FIXTURE_STREAM_EVENTS.ERROR);
  const processExitEventLiteral = JSON.stringify(SPAWN_FIXTURE_STREAM_EVENTS.EXIT);
  const terminationSignalLiteral = JSON.stringify(SIGTERM_NAME);
  const startedPidFieldLiteral = JSON.stringify(CONTROLLED_TSC_STATE_FIELDS.STARTED_PID);
  const terminationSignalFieldLiteral = JSON.stringify(CONTROLLED_TSC_STATE_FIELDS.TERMINATION_SIGNAL);
  const exitObservedFieldLiteral = JSON.stringify(CONTROLLED_TSC_STATE_FIELDS.EXIT_OBSERVED);

  return [
    CONTROLLED_TSC_SHEBANG,
    `const { writeFileSync } = require(${filesystemModuleLiteral});`,
    `const statePath = ${statePathLiteral};`,
    "let terminationSignal = null;",
    `const persist = (exitObserved) => writeFileSync(statePath, JSON.stringify({ [${startedPidFieldLiteral}]: process.pid, [${terminationSignalFieldLiteral}]: terminationSignal, [${exitObservedFieldLiteral}]: exitObserved }));`,
    "persist(false);",
    `process.stdout.on(${stdoutErrorEventLiteral}, () => {});`,
    `process.on(${processExitEventLiteral}, () => persist(true));`,
    `process.on(${terminationSignalLiteral}, () => { terminationSignal = ${terminationSignalLiteral}; process.exit(${EPIPE_EXIT_CODE}); });`,
    `const writer = setInterval(() => process.stdout.write(${markerLiteral}), ${CONTROLLED_TSC_WRITE_INTERVAL_MS});`,
    `setTimeout(() => { clearInterval(writer); process.exit(${EPIPE_EXIT_CODE}); }, ${CONTROLLED_TSC_SAFETY_TIMEOUT_MS});`,
    `process.stdout.write(${markerLiteral});`,
  ].join("\n");
}

export async function waitForControlledTscExit(statePath: string): Promise<ControlledTscState> {
  const deadline = Date.now() + CONTROLLED_TSC_EXIT_POLL_TIMEOUT_MS;
  let state = await readControlledTscState(statePath);
  while (!state.exitObserved && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, CONTROLLED_TSC_EXIT_POLL_INTERVAL_MS));
    state = await readControlledTscState(statePath);
  }
  if (!state.exitObserved) {
    throw new Error(`Controlled tsc did not exit before its safety deadline: ${statePath}`);
  }
  return state;
}

async function readControlledTscState(statePath: string): Promise<ControlledTscState> {
  const parsed: unknown = JSON.parse(
    await readFile(statePath, VALIDATION_PIPELINE_DATA.fixtureTextEncoding),
  );
  if (!isControlledTscState(parsed)) {
    throw new Error(`Controlled tsc wrote invalid lifecycle state: ${statePath}`);
  }
  return parsed;
}

function isControlledTscState(value: unknown): value is ControlledTscState {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const startedPidField = CONTROLLED_TSC_STATE_FIELDS.STARTED_PID;
  const terminationSignalField = CONTROLLED_TSC_STATE_FIELDS.TERMINATION_SIGNAL;
  const exitObservedField = CONTROLLED_TSC_STATE_FIELDS.EXIT_OBSERVED;
  return startedPidField in value
    && typeof value[startedPidField] === "number"
    && terminationSignalField in value
    && (value[terminationSignalField] === null || value[terminationSignalField] === SIGTERM_NAME)
    && exitObservedField in value
    && typeof value[exitObservedField] === "boolean";
}
