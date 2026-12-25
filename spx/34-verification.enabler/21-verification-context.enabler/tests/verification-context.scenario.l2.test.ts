import { describe, expect, it } from "vitest";

import { VERIFICATION_CONTEXT_CLI_EXIT_CODE } from "@/commands/verification-context/cli";
import { VERIFICATION_CONTEXT_SUBJECT_KIND } from "@/domains/verification-context/context";
import { createVerificationContextChangesetScenario } from "@testing/generators/verification-context";
import { createInMemoryVerificationContextTwice } from "@testing/harnesses/verification-context/harness";
import { withRealVerificationContextTwice } from "@testing/harnesses/verification-context/real-repository";

describe("Scenario: verification context at the real boundary", () => {
  it("reports one path and digest for a changeset request made twice, and records the same request, in memory and in a real repository", async () => {
    const scenario = createVerificationContextChangesetScenario();

    const inMemory = await createInMemoryVerificationContextTwice(scenario);

    await withRealVerificationContextTwice(scenario, (real) => {
      for (const observed of [inMemory, real]) {
        expect(observed.firstCommand.exitCode).toBe(VERIFICATION_CONTEXT_CLI_EXIT_CODE.OK);
        expect(observed.secondCommand.exitCode).toBe(VERIFICATION_CONTEXT_CLI_EXIT_CODE.OK);
        expect(observed.second.contextPath).toBe(observed.first.contextPath);
        expect(observed.second.digest).toBe(observed.first.digest);
        expect(observed.document.digest).toBe(observed.first.digest);
        expect(observed.document.context.subject).toEqual({
          kind: VERIFICATION_CONTEXT_SUBJECT_KIND.CHANGESET,
          base: scenario.request.base,
          head: scenario.request.head,
        });
        expect(observed.document.context.predicate).toBe(scenario.request.predicate);
      }
      expect(real.document.context.subject).toEqual(inMemory.document.context.subject);
      expect(real.document.context.predicate).toBe(inMemory.document.context.predicate);
    });
  });
});
