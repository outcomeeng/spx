/**
 * The `test` type's production runner driven over a real product directory, for level-2 tests.
 *
 * @module harnesses/verification-exec/production-registry
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { resolveVerificationRunner } from "@/commands/verification-exec";
import { VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import type { JournalRunInvocation } from "@/test/languages/types";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { JOURNAL_REPORTER_TEST_GENERATOR } from "@testing/generators/testing/journal-reporter";
import { withTestingTempProductDir } from "@testing/harnesses/testing/harness";

/** What driving the `test` type's production runner over a product that declares a language but installs no runner exposes. */
export interface ProductionRegistryDriveObservation {
  /** The product root the runner was asked to run over. */
  readonly productDir: string;
  /** The invocation the production runner folded over the registry's real languages. */
  readonly invocation: JournalRunInvocation | undefined;
}

const EMPTY_TYPESCRIPT_MARKER = "{}";

/**
 * Resolves the `test` type through the production verification-type registry — no registry
 * injected — and drives it over a temp product carrying the TypeScript marker and no runner, so the
 * registry's own TypeScript language is the one that reports.
 */
export async function observeProductionRegistryDrive(): Promise<ProductionRegistryDriveObservation> {
  let observation: ProductionRegistryDriveObservation | undefined;
  await withTestingTempProductDir(async (productDir) => {
    await writeFile(join(productDir, TYPESCRIPT_MARKER), EMPTY_TYPESCRIPT_MARKER);
    const runner = resolveVerificationRunner(VERIFY_VERIFICATION_TYPE.TEST);
    const invocation = runner === undefined ? undefined : await runner.runTestsStreaming(
      { ...sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest()), productDir },
      { sink: { appendScope: () => undefined, appendFinding: () => undefined } },
    );
    observation = { productDir, invocation };
  });
  if (observation === undefined) throw new Error("executor harness produced no production registry observation");
  return observation;
}
