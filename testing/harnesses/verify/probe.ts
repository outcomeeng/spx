import {
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  verifyFinishCommand,
  verifyRenderCommand,
  type VerifyRenderReport,
  verifyStatusCommand,
  type VerifyStatusReport,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  headCommitOf,
  PROBE_PAYLOAD_FIELD,
  PROBE_UNIT_KIND,
  runJudgedPathsOf,
  VERIFY_APPEND_EVENT_FIELD,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_DRIVE_MODE,
  VERIFY_SCOPE_PAYLOAD_FIELD,
  VERIFY_VERIFICATION_TYPE,
  type VerifyDriveMode,
} from "@/domains/verify/verify";
import type { JournalEvent } from "@/lib/agent-run-journal";
import { PROBE_TEST_GENERATOR } from "@testing/generators/verify/probe";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import {
  createVerifyAppendScenario,
  createVerifyRunContextScenario,
  eventDataRecord,
  parseStatusReport,
  readVerifyRunEvents,
  startedRunToken,
  verifyAppendOptions,
  type VerifyAppendScenarioEnv,
  verifyFinishOptions,
  verifyStatusOptions,
  withFileScope,
  withVerificationType,
} from "@testing/harnesses/verify/harness";
import { sampleIdempotencyKey, type StagingPayloadRunLifecycle } from "@testing/harnesses/verify/payload-run";

/** A started `probe` run over a file scope, on its own in-memory state store. */
export interface ProbeRunEnv extends VerifyAppendScenarioEnv {
  readonly runToken: string;
  readonly headCommit: string | undefined;
}

export interface StartProbeRunOptions {
  readonly driveMode?: VerifyDriveMode;
  readonly probeTrustedPublicKey?: string;
  readonly readCheckFile?: (path: string) => Promise<Uint8Array>;
}

/** A lifecycle command's exit code and output, as the command returned them. */
export interface ProbeCommandResult {
  readonly exitCode: number;
  readonly output: string;
}

let appendCount = 0;

/**
 * A key no earlier append of this harness used, so each append records a new event; the drawn key
 * stays the prefix, and a counter keeps repeated appends distinct.
 */
function nextIdempotencyKey(): string {
  appendCount += 1;
  return `${sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey())}-${appendCount}`;
}

/** Start a `probe` run whose file scope is `scopePath`. */
export async function startProbeRun(
  scopePath: string,
  options: StartProbeRunOptions = {},
): Promise<ProbeRunEnv> {
  const baseEnv = createVerifyAppendScenario(
    withFileScope(withVerificationType(createVerifyRunContextScenario(), VERIFY_VERIFICATION_TYPE.PROBE), scopePath),
  );
  const env: VerifyAppendScenarioEnv = {
    ...baseEnv,
    deps: {
      ...baseEnv.deps,
      ...(options.driveMode === undefined ? {} : { driveMode: options.driveMode }),
      ...(options.probeTrustedPublicKey === undefined ? {} : { probeTrustedPublicKey: options.probeTrustedPublicKey }),
      ...(options.readCheckFile === undefined ? {} : { readCheckFile: options.readCheckFile }),
    },
  };
  const runToken = await startedRunToken(env.scenario, env.deps);
  const events = await readVerifyRunEvents(env.scenario, runToken, env.fs);
  return { ...env, runToken, headCommit: headCommitOf(events) };
}

/** Start a `driveMode: spx` probe run whose file scope is `scopePath`. */
export function startSpxProbeRun(
  scopePath: string,
  options: Omit<StartProbeRunOptions, "driveMode"> = {},
): Promise<ProbeRunEnv> {
  return startProbeRun(scopePath, { ...options, driveMode: VERIFY_DRIVE_MODE.SPX });
}

/** Start a `probe` run over a changeset scope, which no probe protocol can root. */
export async function startProbeChangesetRun(): Promise<ProbeRunEnv> {
  const env = createVerifyAppendScenario(
    withVerificationType(createVerifyRunContextScenario(), VERIFY_VERIFICATION_TYPE.PROBE),
  );
  const runToken = await startedRunToken(env.scenario, env.deps);
  const events = await readVerifyRunEvents(env.scenario, runToken, env.fs);
  return { ...env, runToken, headCommit: headCommitOf(events) };
}

/** Record one payload as `probe` scope evidence through `scope add`. */
export function addProbeScope(env: ProbeRunEnv, payload: unknown): Promise<ProbeCommandResult> {
  return verifyAppendScopeCommand(
    verifyAppendOptions(env.scenario, {
      run: env.runToken,
      payload: JSON.stringify(payload),
      idempotencyKey: nextIdempotencyKey(),
    }),
    env.deps,
  );
}

/** Record one payload as a `probe` finding through `finding add`. */
export function addProbeFinding(env: ProbeRunEnv, payload: unknown): Promise<ProbeCommandResult> {
  return verifyAppendFindingCommand(
    verifyAppendOptions(env.scenario, {
      run: env.runToken,
      payload: JSON.stringify(payload),
      idempotencyKey: nextIdempotencyKey(),
    }),
    env.deps,
  );
}

/** Finish the run with a terminal status and, when given, terminal metadata. */
export function finishProbeRun(
  env: ProbeRunEnv,
  terminalStatus: string,
  terminalMetadata?: unknown,
): Promise<ProbeCommandResult> {
  return verifyFinishCommand(
    {
      ...verifyFinishOptions(env.scenario, { run: env.runToken, terminalStatus }),
      ...(terminalMetadata === undefined ? {} : { terminalMetadata: JSON.stringify(terminalMetadata) }),
    },
    env.deps,
  );
}

/** The run's projected status, read through `status`. */
export async function probeRunStatus(env: ProbeRunEnv): Promise<VerifyStatusReport> {
  const result = await verifyStatusCommand(verifyStatusOptions(env.scenario, env.runToken), env.deps);
  return parseStatusReport(result.output);
}

/** Every event the run's journal holds. */
export function probeRunEvents(env: ProbeRunEnv): Promise<readonly JournalEvent[]> {
  return readVerifyRunEvents(env.scenario, env.runToken, env.fs);
}

const PROTOCOL_PLACEHOLDER = "<protocol>";
const PROTOCOL_DIRECTORY_PLACEHOLDER = "<protocol-directory>";
const RUN_TOKEN_PLACEHOLDER = "<run-token>";

/** The drawn names one attested probe run records in both repositories of a boundary comparison. */
export interface AttestedProbeEvidence {
  readonly artifactName: string;
  readonly slug: string;
}

/** Draw the artifact name and Assertion slug of one attested probe run. */
export function sampleAttestedProbeEvidence(): AttestedProbeEvidence {
  return {
    artifactName: sampleVerifyTestValue(PROBE_TEST_GENERATOR.artifactName()),
    slug: sampleVerifyTestValue(PROBE_TEST_GENERATOR.slug()),
  };
}

/**
 * How an attested probe run sealed: each append's exit code, the `finish` and `status` reports, the
 * scope units it recorded, and the files it judged, with its protocol path, the protocol's directory
 * and its run token named by placeholder.
 */
export interface AttestedProbeReading {
  readonly appended: readonly ProbeCommandResult[];
  readonly finished: ProbeCommandResult;
  readonly status: ProbeCommandResult;
  readonly scopeUnits: readonly unknown[];
  readonly judgedPaths: readonly string[];
}

/**
 * Start a `probe` run on the lifecycle's protocol file, stage its protocol unit (judging the protocol
 * file), an artifact unit and an assertion unit as payload files in the run's payload directory, record
 * each through `scope add --run-payload`, finish it `passed`, and read it back.
 */
export async function sealAttestedProbeRun(
  lifecycle: StagingPayloadRunLifecycle,
  evidence: AttestedProbeEvidence,
): Promise<AttestedProbeReading> {
  const run = await lifecycle.startRun({ verificationType: VERIFY_VERIFICATION_TYPE.PROBE });
  const protocol = run.selectors.scope;
  const directory = PROBE_TEST_GENERATOR.protocolDirectory(protocol);
  const units = [
    {
      [PROBE_PAYLOAD_FIELD.UNIT_KIND]: PROBE_UNIT_KIND.PROTOCOL,
      [PROBE_PAYLOAD_FIELD.SUBJECT]: protocol,
      [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS]: [protocol],
    },
    {
      [PROBE_PAYLOAD_FIELD.UNIT_KIND]: PROBE_UNIT_KIND.ARTIFACT,
      [PROBE_PAYLOAD_FIELD.SUBJECT]: `${directory}/${evidence.artifactName}`,
    },
    {
      [PROBE_PAYLOAD_FIELD.UNIT_KIND]: PROBE_UNIT_KIND.ASSERTION,
      [PROBE_PAYLOAD_FIELD.SUBJECT]: protocol,
      [PROBE_PAYLOAD_FIELD.SLUG]: evidence.slug,
    },
  ];
  const appended: ProbeCommandResult[] = [];
  for (const unit of units) {
    const runPayload = await lifecycle.stageRunPayload(run, JSON.stringify(unit));
    const result = await verifyAppendScopeCommand(
      { ...run.selectors, runPayload, idempotencyKey: sampleIdempotencyKey() },
      lifecycle.deps(),
    );
    appended.push(result);
  }
  const finished = await verifyFinishCommand(
    { ...run.selectors, terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED },
    lifecycle.deps(),
  );
  const status = await lifecycle.status(run);
  const rendered = JSON.parse(
    (await verifyRenderCommand(run.selectors, lifecycle.deps())).output,
  ) as VerifyRenderReport;
  const placeholders = (text: string): string =>
    text
      .split(run.selectors.run).join(RUN_TOKEN_PLACEHOLDER)
      .split(protocol).join(PROTOCOL_PLACEHOLDER)
      .split(directory).join(PROTOCOL_DIRECTORY_PLACEHOLDER);
  const scopeUnits = rendered.events
    .filter((event) => event.type === VERIFY_APPEND_EVENT_TYPE.SCOPE)
    .map((event) => eventDataRecord(event)[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
  const withPlaceholders = (result: ProbeCommandResult): ProbeCommandResult => ({
    exitCode: result.exitCode,
    output: placeholders(result.output),
  });
  return {
    appended: appended.map(withPlaceholders),
    finished: withPlaceholders(finished),
    status: withPlaceholders(status),
    scopeUnits: JSON.parse(placeholders(JSON.stringify(scopeUnits))) as readonly unknown[],
    judgedPaths: runJudgedPathsOf(rendered.events).map(placeholders),
  };
}
