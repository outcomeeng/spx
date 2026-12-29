import { basename } from "node:path";

import { describe, expect, it } from "vitest";

import { runFileName } from "@/lib/state-store";
import { VERIFICATION_SURFACE_RULE } from "@testing/fixtures/verify/verification-surface";
import { createInMemoryChangeRunsCliFixture } from "@testing/harnesses/verify/in-memory-cli";
import {
  createHeadlessRunComparisonCliFixture,
  createVerificationStoreReadCounter,
  inspectCliVerificationSurface,
} from "@testing/harnesses/verify/verification-cli";

describe("verification command family compliance", () => {
  it("no-top-level-verb: exposes verification runs only under the single spx verification root command", () => {
    const surface = inspectCliVerificationSurface();
    expect(surface.verifyDomainRootTokens).toEqual([VERIFICATION_SURFACE_RULE.rootCommandName]);
    expect(surface.rootProgramOptions).toEqual(VERIFICATION_SURFACE_RULE.allowedRootProgramOptions);
    expect(surface.rootProgramHasAction).toBe(false);
    expect(surface.allRootCommandTokens).toEqual(VERIFICATION_SURFACE_RULE.allowedRootCommandTokens);

    const verificationRoots = surface.allRootCommands.filter(
      (command) => command.name === VERIFICATION_SURFACE_RULE.rootCommandName,
    );
    expect(verificationRoots).toHaveLength(1);

    const otherRoots = surface.allRootCommands.filter(
      (command) => command.name !== VERIFICATION_SURFACE_RULE.rootCommandName,
    );

    for (const otherRoot of otherRoots) {
      for (const forbiddenVerb of VERIFICATION_SURFACE_RULE.forbiddenTopLevelVerbs) {
        expect(otherRoot.tokens).not.toContain(forbiddenVerb);
      }
      for (const optionSet of otherRoot.subcommandOptionSets) {
        expect(optionSet).not.toContain(VERIFICATION_SURFACE_RULE.verificationTypeFlag);
        expect(
          optionSet.includes(VERIFICATION_SURFACE_RULE.changeFlag)
            && optionSet.includes(VERIFICATION_SURFACE_RULE.runFlag),
        ).toBe(false);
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
    expect(verificationRoot?.subtreeCommandArguments).toEqual(VERIFICATION_SURFACE_RULE.allowedCommandArguments);
    for (const optionSet of verificationRoot?.subcommandOptionSets ?? []) {
      for (const flag of optionSet) {
        const lowerFlag = flag.toLowerCase();
        for (const forbiddenSubstring of VERIFICATION_SURFACE_RULE.forbiddenJournalOptionSubstrings) {
          expect(lowerFlag).not.toContain(forbiddenSubstring);
        }
        for (const forbiddenName of VERIFICATION_SURFACE_RULE.forbiddenJournalOptionNames) {
          expect(lowerFlag).not.toBe(forbiddenName);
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
    const list = await fixture.cli.run(
      [
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.listCommandName,
      ],
      { fs: reads.fs },
    );
    expect(list.exitCode).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
    expect(list.stdout).toHaveLength(0);
    expect(list.stderr).toContain(VERIFICATION_SURFACE_RULE.changeFlag);
    expect(list.stderr).not.toContain(fixture.firstRun.runToken);
    expect(list.stderr).not.toContain(fixture.otherChangeRun.runToken);
    expect(reads.readCount()).toBe(0);
    expect(reads.writeCount()).toBe(0);
    expect(reads.removalCount()).toBe(0);
    expect(fixture.cli.repository.received.length).toBe(gitCallsBefore);
  });

  it("list-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a listing", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const list = await fixture.cli.run([
      VERIFICATION_SURFACE_RULE.rootCommandName,
      VERIFICATION_SURFACE_RULE.runCommandName,
      VERIFICATION_SURFACE_RULE.listCommandName,
      VERIFICATION_SURFACE_RULE.changeFlag,
      fixture.scenario.change,
    ]);
    expect(list.exitCode, list.stderr).toBe(VERIFICATION_SURFACE_RULE.okExitCode);
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toContain(
      runFileName(fixture.firstRun.runToken),
    );
    expect(await fixture.cli.snapshotBranchScopes()).toEqual(fixture.storeBefore);
  });

  it("compare-same-change: rejects runs outside the named Change or without a head commit, and accepts two runs of the Change", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const runCompare = (first: string, second: string) =>
      fixture.cli.run([
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.compareCommandName,
        VERIFICATION_SURFACE_RULE.changeFlag,
        fixture.scenario.change,
        VERIFICATION_SURFACE_RULE.runFlag,
        first,
        VERIFICATION_SURFACE_RULE.runFlag,
        second,
      ]);

    const rejectedPairs: readonly [string, string, string][] = [
      [fixture.firstRun.runToken, fixture.otherChangeRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.firstRun.runToken, fixture.prefixSharingChangeRun.runToken, fixture.prefixSharingChangeRun.runToken],
      [fixture.firstRun.runToken, fixture.changelessRun.runToken, fixture.changelessRun.runToken],
      [fixture.otherChangeRun.runToken, fixture.secondRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.prefixSharingChangeRun.runToken, fixture.secondRun.runToken, fixture.prefixSharingChangeRun.runToken],
      [fixture.changelessRun.runToken, fixture.secondRun.runToken, fixture.changelessRun.runToken],
      [fixture.otherChangeRun.runToken, fixture.otherChangeRun.runToken, fixture.otherChangeRun.runToken],
      [
        fixture.prefixSharingChangeRun.runToken,
        fixture.prefixSharingChangeRun.runToken,
        fixture.prefixSharingChangeRun.runToken,
      ],
      [fixture.changelessRun.runToken, fixture.changelessRun.runToken, fixture.changelessRun.runToken],
    ];
    for (const [first, second, rejectedToken] of rejectedPairs) {
      const result = await runCompare(first, second);
      expect(result.exitCode).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFICATION_SURFACE_RULE.comparisonErrors.runNotInChange);
      expect(result.stderr).toContain(rejectedToken);
    }
    expect(await fixture.cli.snapshotBranchScopes()).toEqual(fixture.storeBefore);

    const headlessFixture = await createHeadlessRunComparisonCliFixture();
    const headlessPairs: readonly [string, string][] = [
      [headlessFixture.headedRun.runToken, headlessFixture.headlessRun.runToken],
      [headlessFixture.headlessRun.runToken, headlessFixture.headedRun.runToken],
      [headlessFixture.headlessRun.runToken, headlessFixture.headlessRun.runToken],
      [headlessFixture.headedFileRun.runToken, headlessFixture.headlessRun.runToken],
    ];
    for (const [first, second] of headlessPairs) {
      const headlessCompare = await headlessFixture.cli.run([
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.compareCommandName,
        VERIFICATION_SURFACE_RULE.changeFlag,
        headlessFixture.change,
        VERIFICATION_SURFACE_RULE.runFlag,
        first,
        VERIFICATION_SURFACE_RULE.runFlag,
        second,
      ]);
      expect(headlessCompare.exitCode).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
      expect(headlessCompare.stdout).toHaveLength(0);
      expect(headlessCompare.stderr).toContain(VERIFICATION_SURFACE_RULE.comparisonErrors.headCommitAbsent);
      expect(headlessCompare.stderr).toContain(headlessFixture.headlessRun.runToken);
    }
    const headedFilePairs: readonly [string, string][] = [
      [headlessFixture.headedFileRun.runToken, headlessFixture.headedRun.runToken],
      [headlessFixture.headedRun.runToken, headlessFixture.headedFileRun.runToken],
    ];
    for (const [first, second] of headedFilePairs) {
      const headedFileCompare = await headlessFixture.cli.run([
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.compareCommandName,
        VERIFICATION_SURFACE_RULE.changeFlag,
        headlessFixture.change,
        VERIFICATION_SURFACE_RULE.runFlag,
        first,
        VERIFICATION_SURFACE_RULE.runFlag,
        second,
      ]);
      expect(headedFileCompare.exitCode, headedFileCompare.stderr).toBe(VERIFICATION_SURFACE_RULE.okExitCode);
    }
    expect(Object.keys(headlessFixture.storeBefore).map((path) => basename(path))).toEqual(
      expect.arrayContaining([
        runFileName(headlessFixture.headedRun.runToken),
        runFileName(headlessFixture.headedFileRun.runToken),
        runFileName(headlessFixture.headlessRun.runToken),
      ]),
    );
    expect(await headlessFixture.cli.snapshotBranchScopes()).toEqual(headlessFixture.storeBefore);

    const sameChange = await runCompare(fixture.firstRun.runToken, fixture.secondRun.runToken);
    expect(sameChange.exitCode, sameChange.stderr).toBe(VERIFICATION_SURFACE_RULE.okExitCode);
  });

  it("compare-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a comparison", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const compare = await fixture.cli.run([
      VERIFICATION_SURFACE_RULE.rootCommandName,
      VERIFICATION_SURFACE_RULE.runCommandName,
      VERIFICATION_SURFACE_RULE.compareCommandName,
      VERIFICATION_SURFACE_RULE.changeFlag,
      fixture.scenario.change,
      VERIFICATION_SURFACE_RULE.runFlag,
      fixture.firstRun.runToken,
      VERIFICATION_SURFACE_RULE.runFlag,
      fixture.secondRun.runToken,
    ]);
    expect(compare.exitCode, compare.stderr).toBe(VERIFICATION_SURFACE_RULE.okExitCode);
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toEqual(
      expect.arrayContaining([runFileName(fixture.firstRun.runToken), runFileName(fixture.secondRun.runToken)]),
    );
    expect(await fixture.cli.snapshotBranchScopes()).toEqual(fixture.storeBefore);
  });
});
