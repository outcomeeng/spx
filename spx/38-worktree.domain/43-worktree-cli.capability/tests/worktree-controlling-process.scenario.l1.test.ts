import { describe, expect, it } from "vitest";

import { unreadableStartedAt } from "@/domains/worktree/occupancy-store";
import {
  withAgentAncestorEvidence,
  withControllingPidOverrideEvidence,
  withImmediateParentControllingProcessEvidence,
  withIncidentalPiTextEvidence,
  withInterpretedAgentAncestorEvidence,
  withInvalidParentPidEvidence,
  withPiControllingProcessEvidence,
  withUnreadableControllingPidOverrideEvidence,
} from "@testing/harnesses/worktree/harness";

interface ResolvedControllingProcessEvidence {
  readonly processPid: number;
  readonly startedAt?: string;
  readonly host: string;
  readonly result:
    | { readonly ok: true; readonly value: { readonly pid: number; readonly startedAt: string; readonly host: string } }
    | { readonly ok: false; readonly error: string };
}

function assertResolvedProcess(
  evidence: ResolvedControllingProcessEvidence,
  expectedStartedAt: string | undefined = evidence.startedAt,
): void {
  expect(evidence.result.ok).toBe(true);
  if (!evidence.result.ok) throw new Error(evidence.result.error);
  expect(evidence.result.value).toEqual({
    pid: evidence.processPid,
    startedAt: expectedStartedAt,
    host: evidence.host,
  });
}

describe("worktree controlling-process resolution", () => {
  it("records the SPX_WORKTREE_CONTROLLING_PID override when it names a live process", () => {
    withControllingPidOverrideEvidence((evidence) => {
      assertResolvedProcess(evidence);
    });
  });

  it("records an unreadable start token when the override names a live process whose start time cannot be read", () => {
    withUnreadableControllingPidOverrideEvidence((evidence) => {
      assertResolvedProcess(evidence, unreadableStartedAt(evidence.processPid));
    });
  });

  it("walks past the transient hook to the ancestor whose command names an agent runtime", () => {
    withAgentAncestorEvidence((evidence) => {
      assertResolvedProcess(evidence);
    });
  });

  it("detects an agent invoked through an interpreter rather than falling back to the hook", () => {
    withInterpretedAgentAncestorEvidence((evidence) => {
      assertResolvedProcess(evidence);
    });
  });

  it("recognizes a Pi agent ancestor invoked through an interpreter", () => {
    withPiControllingProcessEvidence((evidence) => {
      assertResolvedProcess(evidence);
    });
  });

  it("falls back to the immediate parent when no ancestor names an agent runtime", () => {
    withImmediateParentControllingProcessEvidence((evidence) => {
      assertResolvedProcess(evidence);
    });
  });

  it("does not treat incidental Pi path or argument text as an agent command", () => {
    withIncidentalPiTextEvidence((evidence) => {
      assertResolvedProcess(evidence);
    });
  });

  it("rejects pid zero before applying the unreadable-start fallback", () => {
    withInvalidParentPidEvidence((evidence) => {
      expect(evidence.result.ok).toBe(false);
    });
  });
});
