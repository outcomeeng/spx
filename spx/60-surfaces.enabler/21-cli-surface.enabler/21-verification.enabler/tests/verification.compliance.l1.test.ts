import { basename } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFY_RUN_COMPARISON_ERROR } from "@/commands/verify/change-runs";
import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_CLI } from "@/interfaces/cli/verify";
import { runFileName } from "@/lib/state-store";
import { VERIFICATION_SURFACE_RULE } from "@testing/fixtures/verify/verification-surface";
import { cliFlagOf, createInMemoryChangeRunsCliFixture } from "@testing/harnesses/verify/in-memory-cli";
import {
  createHeadlessRunComparisonCliFixture,
  createVerificationStoreReadCounter,
  inspectCliVerificationSurface,
} from "@testing/harnesses/verify/verification-cli";

describe("verification command family compliance", () => {
  it("no-top-level-verb: exposes verification runs only under the single spx verification root command", () => {
    const surface = inspectCliVerificationSurface();
    expect(surface.verifyDomainRootTokens).toEqual([VERIFICATION_SURFACE_RULE.rootCommandName]);

    const verificationRoots = surface.allRootCommands.filter(
      (command) => command.name === VERIFICATION_SURFACE_RULE.rootCommandName,
    );
    expect(verificationRoots).toHaveLength(1);

    const otherRoots = surface.allRootCommands.filter(
      (command) => command.name !== VERIFICATION_SURFACE_RULE.rootCommandName,
    );
    const verificationTypeFlag = cliFlagOf(VERIFY_CLI.verificationTypeOption);
    const changeFlag = cliFlagOf(VERIFY_CLI.changeOption);
    const runFlag = cliFlagOf(VERIFY_CLI.runOption);

    for (const otherRoot of otherRoots) {
      for (const forbiddenVerb of VERIFICATION_SURFACE_RULE.forbiddenTopLevelVerbs) {
        expect(otherRoot.tokens).not.toContain(forbiddenVerb);
      }
      for (const optionSet of otherRoot.subcommandOptionSets) {
        expect(optionSet).not.toContain(verificationTypeFlag);
        expect(optionSet.includes(changeFlag) && optionSet.includes(runFlag)).toBe(false);
      }
    }
  });

  it("no-journal-mechanics: omits journal mechanics from commands, aliases, arguments, and options under spx verification", () => {
    const surface = inspectCliVerificationSurface();
    const verificationRoot = surface.allRootCommands.find(
      (command) => command.name === VERIFICATION_SURFACE_RULE.rootCommandName,
    );
    expect(verificationRoot).toBeDefined();

    for (const forbiddenCommandName of VERIFICATION_SURFACE_RULE.forbiddenJournalMechanicsCommands) {
      expect(verificationRoot?.subtreeCommandTokens).not.toContain(forbiddenCommandName);
    }
    expect(verificationRoot?.subtreeLeafPaths).toEqual(VERIFICATION_SURFACE_RULE.allowedCommandPaths);
    expect(verificationRoot?.subtreeAliases).toEqual([]);
    expect(verificationRoot?.nonLeafArgumentCounts.every((count) => count === 0)).toBe(true);
    for (const optionSet of verificationRoot?.subcommandOptionSets ?? []) {
      for (const flag of optionSet) {
        const lowerFlag = flag.toLowerCase();
        for (const forbiddenSubstring of VERIFICATION_SURFACE_RULE.forbiddenJournalOptionSubstrings) {
          expect(lowerFlag).not.toContain(forbiddenSubstring);
        }
        for (const forbiddenPrefix of VERIFICATION_SURFACE_RULE.forbiddenJournalOptionPrefixes) {
          expect(lowerFlag.startsWith(forbiddenPrefix)).toBe(false);
        }
      }
    }
  });

  it("list-requires-change: rejects an invocation without --change, naming the option and listing nothing, while the store holds runs", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toContain(
      runFileName(fixture.firstRun.runToken),
    );
    const reads = createVerificationStoreReadCounter(fixture.cli.fs);
    const gitCallsBefore = fixture.cli.repository.received.length;
    const list = await fixture.cli.runVerify([VERIFY_CLI.listCommandName], [], { fs: reads.fs });
    expect(list.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(list.stdout).toHaveLength(0);
    expect(list.stderr).toContain(VERIFY_CLI.changeOption);
    expect(list.stderr).not.toContain(fixture.firstRun.runToken);
    expect(list.stderr).not.toContain(fixture.otherChangeRun.runToken);
    expect(reads.readCount()).toBe(0);
    expect(fixture.cli.repository.received.length).toBe(gitCallsBefore);
  });

  it("list-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a listing", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const list = await fixture.cli.runVerify([VERIFY_CLI.listCommandName], [
      cliFlagOf(VERIFY_CLI.changeOption),
      fixture.scenario.change,
    ]);
    expect(list.exitCode, list.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toContain(
      runFileName(fixture.firstRun.runToken),
    );
    expect(await fixture.cli.snapshotBranchScopes()).toEqual(fixture.storeBefore);
  });

  it("compare-same-change: rejects runs outside the named Change or without a head commit, and accepts two runs of the Change", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const runCompare = (first: string, second: string) =>
      fixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
        cliFlagOf(VERIFY_CLI.changeOption),
        fixture.scenario.change,
        cliFlagOf(VERIFY_CLI.runOption),
        first,
        cliFlagOf(VERIFY_CLI.runOption),
        second,
      ]);

    const rejectedPairs: readonly [string, string, string][] = [
      [fixture.firstRun.runToken, fixture.otherChangeRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.firstRun.runToken, fixture.changelessRun.runToken, fixture.changelessRun.runToken],
      [fixture.otherChangeRun.runToken, fixture.secondRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.changelessRun.runToken, fixture.secondRun.runToken, fixture.changelessRun.runToken],
      [fixture.otherChangeRun.runToken, fixture.otherChangeRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.changelessRun.runToken, fixture.changelessRun.runToken, fixture.changelessRun.runToken],
    ];
    for (const [first, second, rejectedToken] of rejectedPairs) {
      const result = await runCompare(first, second);
      expect(result.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(result.stderr).toContain(rejectedToken);
    }

    const headlessFixture = await createHeadlessRunComparisonCliFixture();
    const headlessPairs: readonly [string, string][] = [
      [headlessFixture.headedRun.runToken, headlessFixture.headlessRun.runToken],
      [headlessFixture.headlessRun.runToken, headlessFixture.headedRun.runToken],
      [headlessFixture.headlessRun.runToken, headlessFixture.headlessRun.runToken],
    ];
    for (const [first, second] of headlessPairs) {
      const headlessCompare = await headlessFixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
        cliFlagOf(VERIFY_CLI.changeOption),
        headlessFixture.change,
        cliFlagOf(VERIFY_CLI.runOption),
        first,
        cliFlagOf(VERIFY_CLI.runOption),
        second,
      ]);
      expect(headlessCompare.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(headlessCompare.stdout).toHaveLength(0);
      expect(headlessCompare.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.HEAD_COMMIT_ABSENT);
      expect(headlessCompare.stderr).toContain(headlessFixture.headlessRun.runToken);
    }
    expect(Object.keys(headlessFixture.storeBefore).map((path) => basename(path))).toEqual(
      expect.arrayContaining([
        runFileName(headlessFixture.headedRun.runToken),
        runFileName(headlessFixture.headlessRun.runToken),
      ]),
    );
    expect(await headlessFixture.cli.snapshotBranchScopes()).toEqual(headlessFixture.storeBefore);

    const sameChange = await runCompare(fixture.firstRun.runToken, fixture.secondRun.runToken);
    expect(sameChange.exitCode, sameChange.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  });

  it("compare-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a comparison", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const compare = await fixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
      cliFlagOf(VERIFY_CLI.changeOption),
      fixture.scenario.change,
      cliFlagOf(VERIFY_CLI.runOption),
      fixture.firstRun.runToken,
      cliFlagOf(VERIFY_CLI.runOption),
      fixture.secondRun.runToken,
    ]);
    expect(compare.exitCode, compare.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toEqual(
      expect.arrayContaining([runFileName(fixture.firstRun.runToken), runFileName(fixture.secondRun.runToken)]),
    );
    expect(await fixture.cli.snapshotBranchScopes()).toEqual(fixture.storeBefore);
  });
});
