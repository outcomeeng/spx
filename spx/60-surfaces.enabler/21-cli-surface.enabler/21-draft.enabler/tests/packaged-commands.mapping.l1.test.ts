import { describe, expect, it } from "vitest";

import { DRAFT_COMMAND } from "@/commands/draft/contract";
import { changeDraftDeletionSchema, changeDraftDescriptorSchema } from "@/lib/change-drafts/contract";
import { arbitraryDraftKind } from "@testing/generators/change-drafts";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { withInMemoryChangeDraftCliEnv } from "@testing/harnesses/change-drafts-cli-in-memory";

const { name, operations, kindOption } = DRAFT_COMMAND;

describe("draft-command-paths: each draft operation is one spx draft command path", () => {
  it.each(Object.values(operations))("executes %s through the CLI program", async (operation) => {
    await withInMemoryChangeDraftCliEnv(async (env) => {
      const kind = sampleGeneratedValue(arbitraryDraftKind());
      switch (operation) {
        case operations.create: {
          const result = await env.runCli([name, operation, kindOption, kind]);
          expect(result.status, result.stderr).toBe(0);
          const draft = changeDraftDescriptorSchema.parse(JSON.parse(result.stdout));
          expect(draft.kind).toBe(kind);
          expect(await env.read(draft)).toHaveLength(0);
          break;
        }
        case operations.list: {
          const draft = await env.store.create(kind);
          const result = await env.runCli([name, operation]);
          expect(result.status, result.stderr).toBe(0);
          expect(changeDraftDescriptorSchema.array().parse(JSON.parse(result.stdout))).toEqual([draft]);
          break;
        }
        case operations.delete: {
          const draft = await env.store.create(kind);
          const result = await env.runCli([name, operation, kindOption, kind, draft.draftId]);
          expect(result.status, result.stderr).toBe(0);
          expect(changeDraftDeletionSchema.parse(JSON.parse(result.stdout))).toEqual({
            kind,
            draftId: draft.draftId,
            removed: true,
          });
          await expect(env.inspect(draft.path)).rejects.toThrow();
          break;
        }
        default:
          expect.unreachable(operation);
      }
    });
  });
});
