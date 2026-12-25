import {
  createPublishReleaseCommandDependencies,
  publishReleaseCommand,
  type PublishReleaseCommandDependencies,
  type PublishReleaseCommandOptions,
  type PublishReleasePublishers,
} from "@/commands/release/publish";
import {
  type HostedRelease,
  type HostedReleasePublisher,
  type PackagePublication,
  type PackagePublisher,
  type PublicationDelay,
  publishRelease,
  type PublishReleaseInput,
} from "@/domains/release/publication";
import { RELEASE_CLI } from "@/interfaces/cli/release";
import { GIT_RELEASE_SUBCOMMAND } from "@/lib/git/release";
import { GIT_COMMIT_PEEL_SUFFIX, GIT_ROOT_COMMAND } from "@/lib/git/root";
import type {
  PublicationCommittedReadScenario,
  PublicationConfirmationFailureScenario,
  PublicationScenario,
} from "@testing/generators/release/publication";
import {
  observeReleaseCliFailure,
  parseReleaseCli,
  releaseCliFailureDrives,
  type ReleaseCliFailureObservation,
} from "@testing/harnesses/release/cli";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

const GIT_FAILURE_EXIT_CODE = 128;
const GIT_BLOB = "blob";

export interface RecordedPublicationRequest<T> {
  readonly sequence: number;
  readonly value: T;
}

export interface PublicationObservation {
  readonly scenario: PublicationScenario;
  readonly packageInspectRequests: readonly RecordedPublicationRequest<PackagePublication>[];
  readonly packagePublishRequests: readonly RecordedPublicationRequest<PackagePublication>[];
  readonly hostedReleaseRequests: readonly RecordedPublicationRequest<HostedRelease>[];
  readonly packageState: PackagePublication | null;
  readonly hostedReleaseState: HostedRelease | null;
}

export interface PublicationHarness {
  publish(): Promise<void>;
  observe(): PublicationObservation;
}

export interface PublishReleaseCommandObservation extends PublicationObservation {
  /** The tag the command returned; undefined when publication rejected before returning. */
  readonly tag: string | undefined;
  readonly packageIdentityProductDirs: readonly string[];
  /** Every ref the command asked to resolve to a commit, in request order. */
  readonly commitRequests: readonly CommitRequest[];
  readonly releaseDataRequests: readonly ReleaseDataRequest[];
  readonly releaseNotesRequests: readonly ReleaseNotesRequest[];
  readonly packagePublisherProductDirs: readonly string[];
  readonly hostedReleasePublisherProductDirs: readonly string[];
}

export interface CommitRequest {
  readonly productDir: string;
  readonly ref: string;
}

export interface ReleaseDataRequest {
  readonly productDir: string;
  readonly version: string;
  readonly tag: string;
}

export interface ReleaseNotesRequest {
  readonly productDir: string;
  readonly tag: string;
  readonly changelogPath: string;
}

export interface PublishReleaseCliObservation {
  readonly scenario: PublicationScenario;
  readonly requests: readonly PublishReleaseCommandOptions[];
  /** The publisher ports the descriptor was configured with. */
  readonly wiredPublishers: PublishReleasePublishers;
  /** The publisher ports the command received on each invocation. */
  readonly receivedPublishers: readonly PublishReleasePublishers[];
  readonly stdout: string;
}

export async function observePublication(scenario: PublicationScenario): Promise<PublicationObservation> {
  const harness = createPublicationHarness(scenario);
  await harness.publish();
  return harness.observe();
}

export function createPublicationHarness(
  scenario: PublicationScenario | PublicationConfirmationFailureScenario,
): PublicationHarness {
  const sequence = new PublicationRequestSequence();
  const packagePublisher = new RecordingPackagePublisher(
    scenario.existingPackage,
    sequence,
    "confirmedPackage" in scenario ? () => scenario.confirmedPackage : (publication) => publication,
  );
  const hostedReleasePublisher = new RecordingHostedReleasePublisher(
    scenario.existingHostedRelease,
    sequence,
  );
  return {
    publish: () => publishRelease(publicationInput(scenario, packagePublisher, hostedReleasePublisher)),
    observe: () => publicationObservation(scenario, packagePublisher, hostedReleasePublisher),
  };
}

/** The message a rejected publication carried, for evidence that reads the failure text. */
export function publicationFailureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface ConfirmationRetryObservation extends PublicationObservation {
  /** The error the publication rejected with; undefined when it confirmed. */
  readonly error: unknown;
  /** The waits the confirmation asked for, in order. */
  readonly waits: readonly number[];
}

/**
 * Drives a publication whose registry serves one record per confirmation attempt,
 * so the confirmation's reads, waits, and hosted-release request are observable
 * over a schedule no test spends.
 */
export async function observeConfirmationRetry(
  scenario: PublicationScenario & { readonly postPublishStates: readonly (PackagePublication | null)[] },
): Promise<ConfirmationRetryObservation> {
  const sequence = new PublicationRequestSequence();
  const packagePublisher = new RecordingPackagePublisher(
    scenario.existingPackage,
    sequence,
    (publication) => publication,
    scenario.postPublishStates,
  );
  const hostedReleasePublisher = new RecordingHostedReleasePublisher(scenario.existingHostedRelease, sequence);
  const recorded = recordingDelay();
  const error = await rejectionOf(
    publishRelease(publicationInput(scenario, packagePublisher, hostedReleasePublisher, recorded.delay)),
  );
  return {
    ...publicationObservation(scenario, packagePublisher, hostedReleasePublisher),
    error,
    waits: recorded.waits,
  };
}

/** What publish dependencies read for a tagged release, and for inputs no release satisfies. */
export interface CommittedReleaseReads {
  /** The commit the dependencies resolved for the tag. */
  readonly taggedCommit: string;
  /** The changelog the dependencies read at the tag from the nested configured path. */
  readonly changelog: string;
  /** The error resolving a tag no commit carries rejected with; undefined when it resolved. */
  readonly absentTagFailure: unknown;
  /** The error resolving a tag operand git would parse as a long option rejected with; undefined when it resolved. */
  readonly optionShapedTagFailure: unknown;
  /** The error reading the changelog's committed directory in place of the file rejected with; undefined when it read. */
  readonly directoryChangelogFailure: unknown;
}

/** Reads the scenario's tagged release, and each input it cannot satisfy, through the dependencies. */
export async function readCommittedRelease(
  dependencies: PublishReleaseCommandDependencies,
  productDir: string,
  scenario: PublicationCommittedReadScenario,
): Promise<CommittedReleaseReads> {
  const { tag, changelogPath, changelogDirectory, absentTag, optionShapedTag } = scenario;
  return {
    taggedCommit: await dependencies.resolveCommit(productDir, tag),
    changelog: await dependencies.readReleaseNotes(productDir, tag, changelogPath),
    absentTagFailure: await rejectionOf(dependencies.resolveCommit(productDir, absentTag)),
    optionShapedTagFailure: await rejectionOf(dependencies.resolveCommit(productDir, optionShapedTag)),
    directoryChangelogFailure: await rejectionOf(
      dependencies.readReleaseNotes(productDir, tag, changelogDirectory),
    ),
  };
}

/** Reads the scenario's tagged release through the production dependencies over scripted git answers. */
export function observeCommittedReleaseReads(
  scenario: PublicationCommittedReadScenario,
): Promise<CommittedReleaseReads> {
  const { tag, taggedCommit, changelog, changelogPath, changelogDirectory, absentTag, optionShapedTag } = scenario;
  const revision = (ref: string) => [
    GIT_ROOT_COMMAND.REV_PARSE,
    GIT_ROOT_COMMAND.VERIFY,
    GIT_ROOT_COMMAND.END_OF_OPTIONS,
    `${ref}${GIT_COMMIT_PEEL_SUFFIX}`,
  ];
  const committedFile = (path: string) => [GIT_RELEASE_SUBCOMMAND.CAT_FILE, GIT_BLOB, `${tag}:./${path}`];
  const answered = (args: readonly string[], stdout: string) => ({ args, exitCode: 0, stdout, stderr: "" });
  const refused = (args: readonly string[]) => ({ args, exitCode: GIT_FAILURE_EXIT_CODE, stdout: "", stderr: "" });
  const git = createRecordingGitRunner({
    commands: [
      answered(revision(tag), taggedCommit),
      answered(committedFile(changelogPath), changelog),
      refused(revision(absentTag)),
      refused(revision(optionShapedTag)),
      refused(committedFile(changelogDirectory)),
    ],
  });
  return readCommittedRelease(createPublishReleaseCommandDependencies(git), scenario.productDir, scenario);
}

/** The error an operation rejected with, or undefined when it fulfilled — an observation the linked test interprets. */
async function rejectionOf(operation: Promise<unknown>): Promise<unknown> {
  try {
    await operation;
    return undefined;
  } catch (error: unknown) {
    return error;
  }
}

export interface PublishReleaseCommandHarness {
  publish(): Promise<string>;
  observe(): PublishReleaseCommandObservation;
}

export async function observePublishReleaseCommand(
  scenario: PublicationScenario,
): Promise<PublishReleaseCommandObservation> {
  const harness = createPublishReleaseCommandHarness(scenario);
  await harness.publish();
  return harness.observe();
}

export function createPublishReleaseCommandHarness(scenario: PublicationScenario): PublishReleaseCommandHarness {
  const sequence = new PublicationRequestSequence();
  const packagePublisher = new RecordingPackagePublisher(
    scenario.existingPackage,
    sequence,
    (publication) => publication,
  );
  const hostedReleasePublisher = new RecordingHostedReleasePublisher(
    scenario.existingHostedRelease,
    sequence,
  );
  const packageIdentityProductDirs: string[] = [];
  const commitRequests: CommitRequest[] = [];
  const releaseDataRequests: ReleaseDataRequest[] = [];
  const releaseNotesRequests: ReleaseNotesRequest[] = [];
  const packagePublisherProductDirs: string[] = [];
  const hostedReleasePublisherProductDirs: string[] = [];

  let publishedTag: string | undefined;
  const publish = async (): Promise<string> => {
    publishedTag = await publishReleaseCommand(
      { productDir: scenario.productDir, tag: scenario.tag },
      {
        createPackagePublisher: (productDir) => {
          packagePublisherProductDirs.push(productDir);
          return packagePublisher;
        },
        createHostedReleasePublisher: (productDir) => {
          hostedReleasePublisherProductDirs.push(productDir);
          return hostedReleasePublisher;
        },
      },
      {
        delay: recordingDelay().delay,
        readPackageIdentity: (productDir) => {
          packageIdentityProductDirs.push(productDir);
          return Promise.resolve({
            name: scenario.packagePublication.name,
            version: scenario.packagePublication.version,
          });
        },
        resolveCommit: (productDir, ref) => {
          commitRequests.push({ productDir, ref });
          if (ref === scenario.tag) return Promise.resolve(scenario.taggedCommit);
          if (ref === GIT_ROOT_COMMAND.HEAD) return Promise.resolve(scenario.checkoutCommit);
          return Promise.reject(new Error(`Publication scenario resolves no commit for ref ${ref}`));
        },
        resolveReleaseData: (productDir, version, requestedTag) => {
          releaseDataRequests.push({ productDir, version, tag: requestedTag });
          return Promise.resolve(scenario.releaseData);
        },
        readReleaseNotes: (productDir, requestedTag, changelogPath) => {
          releaseNotesRequests.push({ productDir, tag: requestedTag, changelogPath });
          return Promise.resolve(scenario.changelog);
        },
      },
    );
    return publishedTag;
  };

  return {
    publish,
    observe: () => ({
      ...publicationObservation(scenario, packagePublisher, hostedReleasePublisher),
      tag: publishedTag,
      packageIdentityProductDirs,
      commitRequests,
      releaseDataRequests,
      releaseNotesRequests,
      packagePublisherProductDirs,
      hostedReleasePublisherProductDirs,
    }),
  };
}

export async function observePublishReleaseCli(
  scenario: PublicationScenario,
): Promise<PublishReleaseCliObservation> {
  const requests: PublishReleaseCommandOptions[] = [];
  const receivedPublishers: PublishReleasePublishers[] = [];
  const stdout: string[] = [];
  const sequence = new PublicationRequestSequence();
  const packagePublisher = new RecordingPackagePublisher(
    scenario.existingPackage,
    sequence,
    (publication) => publication,
  );
  const hostedReleasePublisher = new RecordingHostedReleasePublisher(
    scenario.existingHostedRelease,
    sequence,
  );
  const wiredPublishers: PublishReleasePublishers = {
    createPackagePublisher: () => packagePublisher,
    createHostedReleasePublisher: () => hostedReleasePublisher,
  };
  await parseReleaseCli({
    productDir: scenario.productDir,
    argv: [RELEASE_CLI.COMMAND, RELEASE_CLI.PUBLISH_COMMAND, RELEASE_CLI.TAG_FLAG, scenario.tag],
    overrides: {
      publishReleaseCommand: (options, publishers) => {
        requests.push(options);
        receivedPublishers.push(publishers);
        return Promise.resolve(scenario.tag);
      },
      publishReleasePublishers: wiredPublishers,
    },
    io: {
      writeStdout: (output) => stdout.push(output),
      writeStderr: () => undefined,
      exit: (exitCode) => {
        throw new Error(String(exitCode));
      },
    },
  });
  return { scenario, requests, wiredPublishers, receivedPublishers, stdout: stdout.join("") };
}

/** What the `release publish` verb wrote and how it exited when the command it dispatched rejected. */
export interface PublishReleaseCliFailureObservation extends ReleaseCliFailureObservation {
  readonly scenario: PublicationScenario;
}

/** Drives the `release publish` verb for `scenario` against a command that rejects with `failure`. */
export async function observePublishReleaseCliFailure(
  scenario: PublicationScenario,
  failure: Error,
): Promise<PublishReleaseCliFailureObservation> {
  const publishDrive = releaseCliFailureDrives(scenario.tag).find((drive) =>
    drive.verb === RELEASE_CLI.PUBLISH_COMMAND
  );
  if (publishDrive === undefined) {
    throw new Error("Release CLI failure drives name no publish verb");
  }
  return { scenario, ...(await observeReleaseCliFailure(scenario.productDir, publishDrive, failure)) };
}

class PublicationRequestSequence {
  private nextSequence = 0;

  record<T>(value: T): RecordedPublicationRequest<T> {
    const request = { sequence: this.nextSequence, value };
    this.nextSequence += 1;
    return request;
  }
}

class RecordingPackagePublisher implements PackagePublisher {
  readonly inspectRequests: RecordedPublicationRequest<PackagePublication>[] = [];
  readonly publishRequests: RecordedPublicationRequest<PackagePublication>[] = [];

  constructor(
    private current: PackagePublication | null,
    private readonly sequence: PublicationRequestSequence,
    private readonly registryStateAfterPublish: (publication: PackagePublication) => PackagePublication | null,
    private readonly postPublishStates: readonly (PackagePublication | null)[] = [],
  ) {}

  inspect(publication: PackagePublication): Promise<PackagePublication | null> {
    this.inspectRequests.push(this.sequence.record(publication));
    // The first read is the dispatch's own pre-check and sees the registry as it
    // stands. Every read after it is a confirmation attempt, served one state at a
    // time so a scenario can stage propagation whether or not this dispatch
    // published; the last state repeats once the sequence is exhausted.
    if (this.postPublishStates.length === 0 || this.inspectRequests.length === 1) {
      return Promise.resolve(this.current);
    }
    const index = Math.min(this.inspectRequests.length - 2, this.postPublishStates.length - 1);
    return Promise.resolve(this.postPublishStates[index]);
  }

  publish(publication: PackagePublication): Promise<void> {
    this.publishRequests.push(this.sequence.record(publication));
    this.current = this.registryStateAfterPublish(publication);
    return Promise.resolve();
  }

  state(): PackagePublication | null {
    return this.current;
  }
}

class RecordingHostedReleasePublisher implements HostedReleasePublisher {
  readonly reconcileRequests: RecordedPublicationRequest<HostedRelease>[] = [];

  constructor(
    private current: HostedRelease | null,
    private readonly sequence: PublicationRequestSequence,
  ) {}

  reconcile(release: HostedRelease): Promise<void> {
    this.reconcileRequests.push(this.sequence.record(release));
    this.current = release;
    return Promise.resolve();
  }

  state(): HostedRelease | null {
    return this.current;
  }
}

function publicationInput(
  scenario: PublicationScenario,
  packagePublisher: PackagePublisher,
  hostedReleasePublisher: HostedReleasePublisher,
  delay: PublicationDelay = recordingDelay().delay,
): PublishReleaseInput {
  return {
    releaseData: scenario.releaseData,
    tag: scenario.tag,
    taggedCommit: scenario.taggedCommit,
    checkoutCommit: scenario.checkoutCommit,
    releaseNotesSection: scenario.expectedHostedRelease.body,
    packageName: scenario.packagePublication.name,
    packagePublisher,
    hostedReleasePublisher,
    delay,
  };
}

export interface RecordingDelay {
  /** The waits the confirmation asked for, in the order it asked for them. */
  readonly waits: number[];
  readonly delay: PublicationDelay;
}

/**
 * The confirmation's wait boundary, recorded rather than spent. Evidence observes
 * the backoff schedule and the attempt count without holding a test for the ten
 * minutes the production schedule spans.
 */
export function recordingDelay(): RecordingDelay {
  const waits: number[] = [];
  return {
    waits,
    delay: (milliseconds) => {
      waits.push(milliseconds);
      return Promise.resolve();
    },
  };
}

function publicationObservation(
  scenario: PublicationScenario,
  packagePublisher: RecordingPackagePublisher,
  hostedReleasePublisher: RecordingHostedReleasePublisher,
): PublicationObservation {
  return {
    scenario,
    packageInspectRequests: packagePublisher.inspectRequests,
    packagePublishRequests: packagePublisher.publishRequests,
    hostedReleaseRequests: hostedReleasePublisher.reconcileRequests,
    packageState: packagePublisher.state(),
    hostedReleaseState: hostedReleasePublisher.state(),
  };
}
