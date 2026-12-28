/**
 * Operations the command tests of the listing of runs that name no Change take beside the in-memory
 * `spx verification` CLI: a file system that counts what a command reads, and a store holding a given number of such runs.
 *
 * @module harnesses/verify/runs-without-change-cli
 */

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_INPUT_SOURCE, VERIFY_SCOPE_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { VERIFY_CLI } from "@/interfaces/cli/verify";
import type { StateStoreFileSystem } from "@/lib/state-store";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createDelegatingStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import {
  cliFlagOf,
  createInMemoryChangeRunsCliFixture,
  type InMemoryChangeRunsCliFixture,
} from "@testing/harnesses/verify/in-memory-cli";

/** A file system that answers as `fs` does and counts the directory listings and file reads it answered. */
export interface ReadCountingFileSystem {
  readonly fs: StateStoreFileSystem;
  readCount(): number;
}

/** Wrap `fs` so every directory listing and file read is counted, leaving all other operations intact. */
export function createReadCountingFileSystem(fs: StateStoreFileSystem): ReadCountingFileSystem {
  let reads = 0;
  return {
    fs: createDelegatingStateStoreFileSystem(fs, {
      readdir: async (path, options) => {
        reads += 1;
        return fs.readdir(path, options);
      },
      readFile: async (path, encoding) => {
        reads += 1;
        return fs.readFile(path, encoding);
      },
    }),
    readCount: () => reads,
  };
}

/** Start one more review run without a Change in the fixture's repository. */
async function startChangelessReviewRun(fixture: InMemoryChangeRunsCliFixture): Promise<void> {
  const start = await fixture.cli.runVerify(
    [VERIFY_CLI.startCommandName],
    [
      cliFlagOf(VERIFY_CLI.verificationTypeOption),
      VERIFY_VERIFICATION_TYPE.REVIEW,
      cliFlagOf(VERIFY_CLI.scopeTypeOption),
      VERIFY_SCOPE_TYPE.FILE,
      cliFlagOf(VERIFY_CLI.scopeOption),
      fixture.scenario.filePath,
      cliFlagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
    ],
    { input: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())) },
  );
  if (start.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`runs-without-change-cli harness: start failed: ${start.stderr}`);
  }
}

/** The change-runs CLI fixture whose store holds `population` runs that name no Change beside those that name one. */
export async function createChangelessRunsCliFixture(population: number): Promise<InMemoryChangeRunsCliFixture> {
  const fixture = await createInMemoryChangeRunsCliFixture();
  // The fixture holds one run that names no Change already.
  for (let count = 1; count < population; count += 1) await startChangelessReviewRun(fixture);
  return fixture;
}
