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

describe("publish dispatch over a real product repository", () => {
  let scenario: PublishedRepositoryScenario;
  let observed: PublishedRepositoryObservation;

  beforeAll(async () => {
    scenario = {
      drift: sampleReleaseTestValue(arbitraryPublicationCheckoutDriftScenario()),
      reads: sampleReleaseTestValue(arbitraryPublicationCommittedReadScenario()),
    };
    observed = await observePublishedRepository(scenario);
  });

  it("reads the release artifacts committed at the tag after the checkout moves past it", () => {
    const { name, version } = scenario.drift.packagePublication;
    expect(observed.packageIdentity).toEqual({ name, version });
    expect(observed.taggedCommit).toBe(observed.tagCommit);
    expect(observed.headCommit).not.toBe(observed.tagCommit);
    expect(observed.checkoutCommit).toBe(observed.headCommit);
    expect(observed.checkoutChangelog).toBe(scenario.drift.checkoutChangelog);
    expect(observed.checkoutChangelog).not.toBe(scenario.drift.changelog);
    expect(observed.changelog).toBe(scenario.drift.changelog);
    expect(observed.changelogThroughSymlinkedCheckout).toBe(scenario.drift.changelog);
  });

  it("rejects a tag that names no commit and a changelog path that names a committed directory", () => {
    expect(observed.committedReads.taggedCommit).toBe(observed.tagCommit);
    expect(observed.committedReads.changelog).toBe(scenario.reads.changelog);
    expect(observed.committedReads.absentTagFailure).toBeInstanceOf(ReleasePublicationError);
    expect(observed.committedReads.optionShapedTagFailure).toBeInstanceOf(ReleasePublicationError);
    expect(observed.committedReads.directoryChangelogFailure).toBeInstanceOf(ReleasePublicationError);
  });
});

describe("publish dispatch over real subprocesses", () => {
  it("fails a command that cannot be spawned or is terminated by a signal, and reports a completed command's exit code", async () => {
    const exitCode = sampleReleaseTestValue(arbitraryPublicationCommandExitCode());

    await expect(runAbsentPublicationExecutable()).rejects.toBeInstanceOf(ReleasePublicationError);
    await expect(runSignalTerminatedPublicationCommand()).rejects.toBeInstanceOf(ReleasePublicationError);
    expect((await runExitingPublicationCommand(exitCode)).exitCode).toBe(exitCode);
  });
});

describe("the product's publication workflow", () => {
  it("breaks no authority or ordering rule", async () => {
    const workflow = await observeReleasePublicationWorkflow();

    expect(releasePublicationWorkflowViolations(workflow, RELEASE_PUBLISH_INVOCATION)).toEqual([]);
  });
});
