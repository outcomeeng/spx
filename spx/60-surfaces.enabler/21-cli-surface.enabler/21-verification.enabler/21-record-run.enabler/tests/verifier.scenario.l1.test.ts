import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_RUN_CONTEXT_EVENT_FIELD } from "@/domains/verify/verify";
import { VERIFIER_KIND_RULE } from "@testing/fixtures/verify/record-run/verifier-kinds";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { observeVerificationRunStartVerifier } from "@testing/harnesses/verify/harness";

describe("record-run start Verifier", () => {
  it.each(VERIFIER_KIND_RULE.accepted)(
    "records the %s Verifier named by --verifier on the started run",
    async (kind) => {
      const verifier = { ...sampleVerifyTestValue(VERIFY_TEST_GENERATOR.verifier()), kind };
      await observeVerificationRunStartVerifier(verifier).then((observation) => {
        expect(observation.rejectedByCommander).toBe(false);
        expect(observation.startResults.map((result) => result.exitCode)).toStrictEqual([VERIFY_CLI_EXIT_CODE.OK]);
        expect(observation.runContextData[VERIFY_RUN_CONTEXT_EVENT_FIELD.VERIFIER_KIND]).toBe(verifier.kind);
        expect(observation.runContextData[VERIFY_RUN_CONTEXT_EVENT_FIELD.VERIFIER_ID]).toBe(verifier.id);
      });
    },
  );
});
