import { describe, expect, it } from "vitest";

import { SPEC_CONTEXT_COMMAND_PATH } from "@/interfaces/cli/spec";
import { runSpecDescriptor } from "@testing/harnesses/spec/context";
import { withInMemoryRichContextEnv } from "@testing/harnesses/spec/in-memory-context";

describe("spx spec context exit status", () => {
  it("maps a valid list or show projection to exit status zero with output", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const context = { productDir: env.productDir, collaborators: env.collaborators };
      for (const command of [SPEC_CONTEXT_COMMAND_PATH.LIST, SPEC_CONTEXT_COMMAND_PATH.SHOW]) {
        const run = await runSpecDescriptor(context, ...command, paths.targetId);
        expect(run.exitCode, `${command.join(" ")}: ${run.stderr}`).toBeUndefined();
        expect(run.stdout.length, command.join(" ")).toBeGreaterThan(0);
      }
    });
  });
});
