import { describe, expect, it } from "vitest";

import { HOOK_SESSION_START_SOURCE } from "@/domains/hooks/session-start";
import { arbitraryCompactDirectiveText } from "@testing/generators/hooks/session-start";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  createRecordingCompactDirectiveResolver,
  runCompactOutputHookCase,
} from "@testing/harnesses/hooks/compact-recovery";

type CompactComplianceSource = (typeof HOOK_SESSION_START_SOURCE)[keyof typeof HOOK_SESSION_START_SOURCE];

async function runSilentCompactComplianceCase(compactStdout: boolean, source: CompactComplianceSource) {
  const recording = createRecordingCompactDirectiveResolver(sampleGeneratedValue(arbitraryCompactDirectiveText()));
  const result = await runCompactOutputHookCase({
    compactStdout,
    source,
    resolveCompactDirective: recording.resolver,
  });
  return { recording, result };
}

describe("hook session-start compact stdout boundary", () => {
  it("emits no hook stdout for the compact lifecycle source when the policy is false", async () => {
    const { result } = await runSilentCompactComplianceCase(false, HOOK_SESSION_START_SOURCE.COMPACT);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.stdout).toHaveLength(0);
  });

  it("never invokes directive resolution for a compact invocation whose policy is false", async () => {
    const { recording } = await runSilentCompactComplianceCase(false, HOOK_SESSION_START_SOURCE.COMPACT);

    expect(recording.invocations).toHaveLength(0);
  });

  it("never invokes directive resolution for a non-compact lifecycle source whose policy is true", async () => {
    const { recording, result } = await runSilentCompactComplianceCase(true, HOOK_SESSION_START_SOURCE.STARTUP);

    expect(recording.invocations).toHaveLength(0);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.stdout).toHaveLength(0);
  });
});
