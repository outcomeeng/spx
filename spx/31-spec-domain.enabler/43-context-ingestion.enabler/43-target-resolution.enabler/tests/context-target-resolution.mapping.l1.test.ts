import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { formatSpecContextTargetFailure } from "@/interfaces/cli/spec";
import { SPEC_CONTEXT_TARGET_DIAGNOSTIC_PREFIX } from "@/interfaces/cli/spec-context-contract";
import { SPEC_CONTEXT_TARGET_FAILURE_KIND } from "@/lib/spec-tree";
import {
  SPEC_CONTEXT_CASE_TITLE,
  specContextAcceptedTargetCases,
  specContextAcceptedTargetOperand,
  specContextRejectedTargetCases,
  specContextRejectedTargetOperand,
  specContextTargetDiagnosticSafetyCases,
} from "@testing/generators/spec-tree/context-target";
import { contextListFailure, contextListManifest, methodologyDeclaredConfig } from "@testing/harnesses/spec/context";
import { withInMemoryContextEnv } from "@testing/harnesses/spec/in-memory-context";

describe("spec context target resolution mapping", () => {
  it.each(specContextAcceptedTargetCases())(SPEC_CONTEXT_CASE_TITLE, async (mappingCase) => {
    await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const resolved = specContextAcceptedTargetOperand(env.fixture, env.productDir, mappingCase);
      for (const artifact of resolved.artifacts) await env.writeRaw(artifact.path, artifact.content);
      await env.trackSpecTree();
      const cwd = join(env.productDir, resolved.invocationDir);
      env.makeDirectory(cwd);
      const manifest = await contextListManifest({ ...env.collaborators, targets: [resolved.operand], cwd });
      expect(new Set(manifest.entries.flatMap((entry) => entry.selections.map(({ target }) => target)))).toEqual(
        new Set([resolved.expectedTarget]),
      );
      // The operand selects its container's projection: the manifest equals the
      // one the container's canonical path produces when named directly.
      expect(manifest).toEqual(
        await contextListManifest({ ...env.collaborators, targets: [resolved.expectedTarget], cwd: env.productDir }),
      );
    });
  });

  it.each(specContextRejectedTargetCases())(SPEC_CONTEXT_CASE_TITLE, async (mappingCase) => {
    await withInMemoryContextEnv(methodologyDeclaredConfig(), async (env) => {
      await env.materialize();
      const rejected = specContextRejectedTargetOperand(env.fixture, env.productDir, env.outsideDir, mappingCase);
      for (const artifact of rejected.artifacts) await env.writeRaw(artifact.path, artifact.content);
      for (const directory of rejected.directories) {
        env.makeDirectory(directory);
      }
      await env.trackSpecTree();
      const cwd = join(env.productDir, rejected.invocationDir);
      const failure = await contextListFailure({ ...env.collaborators, targets: [rejected.operand], cwd });
      expect(failure).toContain(SPEC_CONTEXT_TARGET_DIAGNOSTIC_PREFIX[rejected.expectedKind]);
      expect(failure).toContain(rejected.operand);
      for (const candidate of rejected.expectedCandidates) {
        expect(failure).toContain(candidate);
      }
    });
  });

  it.each(specContextTargetDiagnosticSafetyCases())(SPEC_CONTEXT_CASE_TITLE, (safetyCase) => {
    const message = String(formatSpecContextTargetFailure(safetyCase.failure));
    expect(message).toContain(SPEC_CONTEXT_TARGET_DIAGNOSTIC_PREFIX[safetyCase.failure.kind]);
    expect(message).toContain(safetyCase.expectedEscapedValue);
    expect(message).not.toContain(safetyCase.unsafeValue);
    if (safetyCase.failure.kind === SPEC_CONTEXT_TARGET_FAILURE_KIND.AMBIGUOUS) {
      expect(message.indexOf(safetyCase.expectedEscapedValue)).toBeLessThan(
        message.lastIndexOf(safetyCase.expectedEscapedValue),
      );
    }
  });
});
