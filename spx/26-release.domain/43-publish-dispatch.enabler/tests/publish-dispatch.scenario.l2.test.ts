import { beforeAll, describe, expect, it } from "vitest";

import { ReleasePublicationError } from "@/domains/release/publication";
import { releasePublicationWorkflowViolations } from "@/domains/release/publication-workflow";
import { RELEASE_PUBLISH_INVOCATION } from "@/interfaces/cli/release";
import {
  arbitraryPublicationCheckoutDriftScenario,
  arbitraryPublicationCommandExitCode,
  arbitraryPublicationCommittedReadScenario,
} from "@testing/generators/release/publication";
import { sampleReleaseTestValue } from "@testing/generators/release/release";
import {
  observePublishedRepository,
  type PublishedRepositoryObservation,
  type PublishedRepositoryScenario,
  runAbsentPublicationExecutable,
  runExitingPublicationCommand,
  runSignalTerminatedPublicationCommand,
} from "@testing/harnesses/release/publication-boundary";
import { observeReleasePublicationWorkflow } from "@testing/harnesses/release/publication-workflow";

describe("publish dispatch real boundaries", () => {
  let scenario: PublishedRepositoryScenario;
  let observed: PublishedRepositoryObservation;

  beforeAll(async () => {
    scenario = {
      drift: sampleReleaseTestValue(arbitraryPublicationCheckoutDriftScenario()),
      reads: sampleReleaseTestValue(arbitraryPublicationCommittedReadScenario()),
    };
    observed = await observePublishedRepository(scenario);
  });

  it("reads release artifacts committed at the tag past checkout drift and rejects absent tags and directory changelogs", () => {
    const { name, version } = scenario.drift.packagePublication;
    expect(observed.packageIdentity).toEqual({ name, version });
    expect(observed.taggedCommit).toBe(observed.tagCommit);
    expect(observed.headCommit).not.toBe(observed.tagCommit);
    expect(observed.checkoutCommit).toBe(observed.headCommit);
    expect(observed.checkoutChangelog).toBe(scenario.drift.checkoutChangelog);
    expect(observed.checkoutChangelog).not.toBe(scenario.drift.changelog);
    expect(observed.changelog).toBe(scenario.drift.changelog);
    expect(observed.changelogThroughSymlinkedCheckout).toBe(scenario.drift.changelog);

    expect(observed.committedReads.taggedCommit).toBe(observed.tagCommit);
    expect(observed.committedReads.changelog).toBe(scenario.reads.changelog);
    expect(observed.committedReads.absentTagFailure).toBeInstanceOf(ReleasePublicationError);
    expect(observed.committedReads.optionShapedTagFailure).toBeInstanceOf(ReleasePublicationError);
    expect(observed.committedReads.directoryChangelogFailure).toBeInstanceOf(ReleasePublicationError);
  });

  it("enforces subprocess spawn/signal/exit semantics and verifies the product publication workflow", async () => {
    const exitCode = sampleReleaseTestValue(arbitraryPublicationCommandExitCode());

    const [absentRun, signalRun, exitRun, workflow] = await Promise.all([
      runAbsentPublicationExecutable().then(
        () => undefined,
        (error: unknown) => error,
      ),
      runSignalTerminatedPublicationCommand().then(
        () => undefined,
        (error: unknown) => error,
      ),
      runExitingPublicationCommand(exitCode),
      observeReleasePublicationWorkflow(),
    ]);

    expect(absentRun).toBeInstanceOf(ReleasePublicationError);
    expect(signalRun).toBeInstanceOf(ReleasePublicationError);
    expect(exitRun.exitCode).toBe(exitCode);
    expect(releasePublicationWorkflowViolations(workflow, RELEASE_PUBLISH_INVOCATION)).toEqual([]);
  });
});
